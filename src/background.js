// background.js - Modified for devtools-style panel
let isCapturing = false;
let requests = [];
const MAX_REQUESTS = 1000;
let llmConfig = {
  endpoint: 'http://localhost:11434/api/generate',
  model: 'llama3.2',
  apiKey: ''
};

// Load saved state
chrome.storage.local.get(['isCapturing', 'llmConfig', 'requests'], (result) => {
  if (result.isCapturing !== undefined) isCapturing = result.isCapturing;
  if (result.llmConfig) llmConfig = result.llmConfig;
  if (result.requests) requests = result.requests;
  console.log('Background loaded. Capturing:', isCapturing, 'Model:', llmConfig.model);
});

// Request interception
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (!isCapturing) return;
    if (details.url.includes('localhost:11434') || 
        details.url.includes('chrome-extension://') ||
        details.url.includes('devtools')) return;

    const requestData = {
      id: details.requestId,
      timestamp: new Date().toISOString(),
      method: details.method,
      url: details.url,
      type: details.type,
      initiator: details.initiator,
      analyzed: false,
      vulnerabilities: []
    };

    if (details.requestBody) {
      if (details.requestBody.raw) {
        try {
          const decoder = new TextDecoder();
          const bytes = details.requestBody.raw[0]?.bytes;
          requestData.body = bytes ? decoder.decode(bytes) : null;
        } catch (e) {
          requestData.body = '[Binary Data]';
        }
      } else if (details.requestBody.formData) {
        requestData.body = JSON.stringify(details.requestBody.formData);
      }
    }

    requests.unshift(requestData);
    if (requests.length > MAX_REQUESTS) requests.pop();

    // Broadcast to all open dashboard panels
    chrome.runtime.sendMessage({
      type: 'NEW_REQUEST',
      request: requestData
    }).catch(() => {});

    chrome.storage.local.set({ requests: requests.slice(0, 100) });
  },
  { urls: ["<all_urls>"] },
  ["requestBody"]
);

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    const req = requests.find(r => r.id === details.requestId);
    if (req) {
      req.headers = details.requestHeaders.reduce((acc, h) => {
        acc[h.name] = h.value;
        return acc;
      }, {});
    }
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders"]
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('Received:', message.type);
  
  const handleAsync = async () => {
    switch (message.type) {
      case 'GET_REQUESTS':
        return { requests: requests };
      
      case 'CLEAR_REQUESTS':
        requests = [];
        chrome.storage.local.set({ requests: [] });
        return { success: true };
      
      case 'TOGGLE_CAPTURE':
        isCapturing = message.enabled;
        chrome.storage.local.set({ isCapturing: isCapturing });
        return { capturing: isCapturing };
      
      case 'GET_STATE':
        return { capturing: isCapturing };
      
      case 'GET_CONFIG':
        return llmConfig;
      
      case 'SAVE_CONFIG':
        llmConfig = message.config;
        chrome.storage.local.set({ llmConfig: llmConfig });
        return { success: true };
      
      case 'TEST_CONNECTION':
        return await testOllamaConnection(message.endpoint, message.model);
      
      case 'ANALYZE_REQUEST':
        try {
          const vulns = await analyzeWithLLM(message.request);
          const req = requests.find(r => r.id === message.request.id);
          if (req) {
            req.analyzed = true;
            req.vulnerabilities = vulns;
          }
          return { vulnerabilities: vulns };
        } catch (err) {
          console.error('Analysis error:', err);
          return { vulnerabilities: [], error: err.message };
        }
      
      default:
        return { error: 'Unknown message type' };
    }
  };

  handleAsync().then(response => {
    sendResponse(response);
  }).catch(error => {
    console.error('Handler error:', error);
    sendResponse({ error: error.message, vulnerabilities: [] });
  });
  
  return true;
});

async function testOllamaConnection(endpoint, model) {
  try {
    const tagsUrl = endpoint.replace('/generate', '/tags');
    const tagsResponse = await fetch(tagsUrl);
    
    if (!tagsResponse.ok) {
      return { 
        success: false, 
        message: `Cannot connect to Ollama at ${tagsUrl}. Is Ollama running? (Error: ${tagsResponse.status})` 
      };
    }
    
    const data = await tagsResponse.json();
    const models = data.models || [];
    const hasModel = models.some(m => {
      const name = m.name || m.model || '';
      return name.includes(model);
    });
    
    if (!hasModel) {
      return { 
        success: false, 
        message: `Model "${model}" not found. Available: ${models.map(m => m.name || m.model).join(', ') || 'none'}. Run: ollama pull ${model}` 
      };
    }
    
    const testResponse = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model,
        prompt: 'Say "OK"',
        stream: false
      })
    });
    
    if (!testResponse.ok) {
      const errorText = await testResponse.text();
      return { 
        success: false, 
        message: `Model test failed (HTTP ${testResponse.status}): ${errorText}` 
      };
    }
    
    return { success: true, message: `Connected! Model "${model}" is ready` };
    
  } catch (error) {
    return { 
      success: false, 
      message: `Connection failed: ${error.message}. Make sure Ollama is running on localhost:11434` 
    };
  }
}

async function analyzeWithLLM(request) {
  console.log('Analyzing with model:', llmConfig.model, 'at', llmConfig.endpoint);
  
  const prompt = `Analyze this HTTP request for security vulnerabilities. Look for:
1. Hardcoded credentials (API keys, passwords, tokens)
2. Missing security headers
3. Injection vulnerabilities
4. Information disclosure
5. Insecure configurations

Request:
${request.method} ${request.url}
Headers: ${JSON.stringify(request.headers || {}, null, 2)}
Body: ${request.body || 'None'}

Respond with JSON only:
{
  "vulnerabilities": [
    {
      "severity": "critical|high|medium|low",
      "type": "Name",
      "description": "Explanation",
      "evidence": "Evidence",
      "remediation": "Fix"
    }
  ]
}`;

  try {
    const response = await fetch(llmConfig.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        model: llmConfig.model,
        prompt: prompt,
        stream: false,
        format: 'json',
        options: {
          temperature: 0.1
        }
      })
    });

    console.log('Ollama response status:', response.status);
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }
    
    const data = await response.json();
    console.log('Ollama response:', data);
    
    if (!data.response) {
      throw new Error('Empty response from LLM');
    }
    
    let parsed;
    try {
      parsed = JSON.parse(data.response);
    } catch (e) {
      const jsonMatch = data.response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('Could not parse JSON response');
      }
    }
    
    return parsed.vulnerabilities || [];
    
  } catch (error) {
    console.error('LLM Analysis failed:', error);
    return [{
      severity: 'medium',
      type: 'Analysis Error',
      description: 'Could not analyze: ' + error.message,
      evidence: error.message,
      remediation: 'Check Ollama is running with: ollama run ' + llmConfig.model
    }];
  }
}
