// dashboard.js - Fixed analyzeAll to prevent infinite loops
let requests = [];
let vulnerabilities = [];
let selectedRequest = null;
let isCapturing = false;
let isExtension = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;
let isAnalyzing = false;
let stopAnalysis = false; // Flag to stop analysis

function log(...args) {
  console.log('[Dashboard]', ...args);
}

document.addEventListener('DOMContentLoaded', () => {
  log('DOM Content Loaded');
  hideAnalysisOverlay();
  setupEventListeners();
  
  if (isExtension) {
    loadRequestsFromExtension();
    setupExtensionListeners();
    loadCaptureState();
  }
});

function hideAnalysisOverlay() {
  const overlay = document.getElementById('analysis-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.style.display = 'none';
    stopAnalysis = false; // Reset stop flag
  }
}

function showAnalysisOverlay(statusText) {
  const overlay = document.getElementById('analysis-overlay');
  const status = document.getElementById('analysis-status');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.style.display = 'flex';
    if (status && statusText) status.textContent = statusText;
    log('Overlay:', statusText);
  }
}

function setupEventListeners() {
  log('Setting up listeners');
  
  const captureBtn = document.getElementById('capture-btn');
  const clearBtn = document.getElementById('clear-btn');
  const exportBtn = document.getElementById('export-btn');
  const analyzeAllBtn = document.getElementById('analyze-all-btn');
  const analyzeBtn = document.getElementById('analyze-btn');
  
  if (captureBtn) captureBtn.onclick = () => { log('Capture clicked'); toggleCapture(); };
  if (clearBtn) clearBtn.onclick = () => { log('Clear clicked'); clearRequests(); };
  if (exportBtn) exportBtn.onclick = () => { log('Export clicked'); exportData(); };
  if (analyzeAllBtn) analyzeAllBtn.onclick = () => { 
    log('Analyze All clicked'); 
    if (isAnalyzing) {
      // If already analyzing, treat as stop button
      stopAnalysis = true;
      log('Stop requested');
    } else {
      analyzeAll(); 
    }
  };
  if (analyzeBtn) {
    analyzeBtn.onclick = () => { 
      log('!!! ANALYZE CLICKED !!!'); 
      analyzeCurrent(); 
    };
    log('Analyze button attached');
  }

  const filterInput = document.getElementById('filter-input');
  const methodFilter = document.getElementById('method-filter');
  if (filterInput) filterInput.addEventListener('input', updateRequestList);
  if (methodFilter) methodFilter.addEventListener('change', updateRequestList);
  
  // Add escape key to stop analysis
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isAnalyzing) {
      log('Escape pressed - stopping analysis');
      stopAnalysis = true;
    }
  });
}

function setupExtensionListeners() {
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'NEW_REQUEST') {
      requests.unshift(message.request);
      updateRequestList();
      updateStats();
    }
  });
}

async function loadCaptureState() {
  try {
    const state = await sendMessage({ type: 'GET_STATE' });
    isCapturing = state && state.capturing === true;
    updateCaptureUI();
  } catch (e) {
    updateCaptureUI();
  }
}

async function loadRequestsFromExtension() {
  try {
    const response = await sendMessage({ type: 'GET_REQUESTS' });
    requests = (response && response.requests) || [];
    log('Loaded', requests.length, 'requests');
    updateRequestList();
    updateStats();
  } catch (e) {
    log('Failed to load:', e);
  }
}

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    if (!isExtension) {
      reject(new Error('Not in extension'));
      return;
    }
    
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function selectRequest(id) {
  log('Selecting request:', id);
  selectedRequest = requests.find(r => r.id == id);
  
  const analyzeBtn = document.getElementById('analyze-btn');
  if (analyzeBtn) {
    analyzeBtn.disabled = !selectedRequest;
  }
  
  updateRequestList();
  displayRequestDetails();
}

function displayRequestDetails() {
  if (!selectedRequest) return;
  
  const details = document.getElementById('request-details');
  if (!details) return;
  
  let headersHtml = '';
  for (const [k, v] of Object.entries(selectedRequest.headers || {})) {
    headersHtml += `<div class="flex justify-between py-1 border-b border-slate-800/50 text-xs"><span class="text-slate-400 mono">${k}:</span><span class="text-slate-200 mono truncate max-w-[200px]" title="${v}">${v}</span></div>`;
  }
  
  let bodyHtml = selectedRequest.body ? `
    <div class="code-block rounded p-3 mt-4">
      <div class="flex items-center gap-2 mb-2 text-xs text-slate-500 uppercase tracking-wider"><span class="w-2 h-2 rounded-full bg-green-500"></span>Body</div>
      <pre class="text-xs mono text-slate-300 overflow-x-auto">${selectedRequest.body}</pre>
    </div>
  ` : '';
  
  details.innerHTML = `
    <div class="space-y-4">
      <div class="code-block rounded p-3">
        <div class="flex items-center gap-2 mb-2 text-xs text-slate-500 uppercase tracking-wider"><span class="w-2 h-2 rounded-full bg-blue-500"></span>General</div>
        <div class="space-y-1 text-xs mono">
          <div class="flex justify-between"><span class="text-slate-500">Method:</span><span class="text-white font-bold">${selectedRequest.method}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">URL:</span><span class="text-blue-400 truncate max-w-[200px]" title="${selectedRequest.url}">${selectedRequest.url}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">Time:</span><span class="text-slate-300">${new Date(selectedRequest.timestamp).toLocaleString()}</span></div>
        </div>
      </div>
      <div class="code-block rounded p-3">
        <div class="flex items-center gap-2 mb-2 text-xs text-slate-500 uppercase tracking-wider"><span class="w-2 h-2 rounded-full bg-yellow-500"></span>Headers</div>
        <div class="max-h-48 overflow-y-auto">${headersHtml || '<span class="text-slate-600 text-xs">No headers</span>'}</div>
      </div>
      ${bodyHtml}
    </div>
  `;
}

async function analyzeCurrent() {
  log('analyzeCurrent called, selected:', !!selectedRequest);
  
  if (!selectedRequest) {
    alert('Please select a request first');
    return;
  }
  
  if (isAnalyzing) {
    log('Already analyzing');
    return;
  }
  
  await analyzeRequest(selectedRequest);
}

// FIXED: Properly bounded analyzeAll with stop capability
async function analyzeAll() {
  log('analyzeAll called');
  
  // Get unanalyzed requests at start
  const toAnalyze = requests.filter(r => !r.analyzed);
  log('Found', toAnalyze.length, 'unanalyzed requests');
  
  if (toAnalyze.length === 0) {
    alert('No unanalyzed requests');
    return;
  }
  
  if (!confirm(`Analyze ${toAnalyze.length} requests? Click "Analyze All" again or press ESC to stop.`)) {
    return;
  }
  
  isAnalyzing = true;
  stopAnalysis = false;
  
  // Update button to show "Stop"
  const btn = document.getElementById('analyze-all-btn');
  const originalText = btn ? btn.textContent : 'Analyze All';
  if (btn) {
    btn.textContent = 'Stop Analysis';
    btn.style.background = '#dc2626';
  }
  
  let completed = 0;
  let failed = 0;
  
  for (let i = 0; i < toAnalyze.length; i++) {
    // Check stop flag
    if (stopAnalysis) {
      log('Analysis stopped by user');
      showAnalysisOverlay('Stopped by user');
      await new Promise(r => setTimeout(r, 1000));
      break;
    }
    
    const req = toAnalyze[i];
    log(`Analyzing ${i + 1}/${toAnalyze.length}: ${req.id}`);
    
    showAnalysisOverlay(`Analyzing ${i + 1}/${toAnalyze.length}...`);
    
    try {
      await analyzeRequest(req);
      completed++;
    } catch (error) {
      log('Failed to analyze', req.id, error);
      failed++;
    }
    
    // Small delay between requests to not overwhelm Ollama
    if (i < toAnalyze.length - 1 && !stopAnalysis) {
      await new Promise(r => setTimeout(r, 500));
    }
  }
  
  // Restore button
  isAnalyzing = false;
  if (btn) {
    btn.textContent = originalText;
    btn.style.background = '';
  }
  
  hideAnalysisOverlay();
  
  // Summary
  const msg = `Analysis complete!\n${completed} successful, ${failed} failed`;
  log(msg);
  setTimeout(() => alert(msg), 100);
}

async function analyzeRequest(request) {
  if (isAnalyzing && !stopAnalysis) {
    // Just wait if another analysis is running
    while (isAnalyzing && !stopAnalysis) {
      await new Promise(r => setTimeout(r, 100));
    }
  }
  
  if (stopAnalysis) {
    throw new Error('Stopped');
  }
  
  isAnalyzing = true;
  showAnalysisOverlay('Starting analysis...');
  
  try {
    const cleanRequest = {
      id: request.id,
      method: request.method,
      url: request.url,
      headers: request.headers || {},
      body: request.body || null,
      timestamp: request.timestamp
    };
    
    log('Sending ANALYZE_REQUEST for id:', request.id);
    showAnalysisOverlay('Sending to background script...');
    
    const response = await sendMessage({ 
      type: 'ANALYZE_REQUEST', 
      request: cleanRequest
    });
    
    log('Got response:', response);
    
    if (response.error) {
      throw new Error(response.error);
    }
    
    const vulns = response.vulnerabilities || [];
    log('Received', vulns.length, 'vulnerabilities');
    
    // CRITICAL FIX: Mark as analyzed immediately
    request.analyzed = true;
    
    vulns.forEach(vuln => {
      vulnerabilities.push({
        ...vuln,
        requestId: request.id,
        timestamp: new Date(),
        url: request.url
      });
    });
    
    updateVulnerabilityList();
    updateStats();
    updateRequestList();
    
    showAnalysisOverlay('Complete!');
    await new Promise(r => setTimeout(r, 300));
    
  } catch (error) {
    log('Analysis error:', error);
    showAnalysisOverlay('Error: ' + error.message);
    await new Promise(r => setTimeout(r, 1000));
    throw error; // Re-throw so analyzeAll can count it
  } finally {
    isAnalyzing = false;
    if (!stopAnalysis) {
      hideAnalysisOverlay();
    }
  }
}

function updateRequestList() {
  const list = document.getElementById('request-list');
  const filter = document.getElementById('filter-input')?.value.toLowerCase() || '';
  const methodFilter = document.getElementById('method-filter')?.value || 'ALL';
  
  if (!list) return;
  
  if (requests.length === 0) {
    list.innerHTML = `<div class="p-8 text-center text-slate-600"><div class="mb-4 text-4xl opacity-20">📡</div><p class="text-sm">Waiting for network traffic...</p><p class="text-xs mt-2 opacity-60">Click "Resume Capture" to begin</p></div>`;
    return;
  }
  
  let html = '';
  for (const req of requests) {
    if (filter && !req.url.toLowerCase().includes(filter)) continue;
    if (methodFilter !== 'ALL' && req.method !== methodFilter) continue;
    
    const isSelected = selectedRequest && selectedRequest.id == req.id;
    const hasVuln = vulnerabilities.some(v => v.requestId == req.id);
    const isAnalyzed = req.analyzed;
    const timeStr = new Date(req.timestamp).toLocaleTimeString();
    
    const colors = { 'GET': 'text-blue-400', 'POST': 'text-green-400', 'PUT': 'text-yellow-400', 'DELETE': 'text-red-400' };
    
    html += `
      <div class="network-row p-3 border-b border-slate-800 ${isSelected ? 'active' : ''} ${hasVuln ? 'bg-red-950/20' : ''} ${isAnalyzed ? 'opacity-60' : ''}" data-id="${req.id}">
        <div class="flex items-center justify-between mb-1">
          <span class="mono text-xs font-bold ${colors[req.method] || 'text-slate-400'}">${req.method}</span>
          <span class="text-xs text-slate-500">${timeStr}</span>
        </div>
        <div class="text-xs text-slate-300 truncate mono">${req.url}</div>
        <div class="flex gap-2 mt-1">
          ${hasVuln ? '<span class="text-xs text-red-400">⚠️ Vulns</span>' : ''}
          ${isAnalyzed ? '<span class="text-xs text-green-400">✓ Analyzed</span>' : ''}
        </div>
      </div>
    `;
  }
  
  list.innerHTML = html || '<div class="p-4 text-center text-slate-600 text-sm">No matching requests</div>';
  
  list.querySelectorAll('.network-row').forEach(row => {
    row.onclick = function() {
      const id = this.getAttribute('data-id');
      selectRequest(id);
    };
  });
}

function updateStats() {
  const reqEl = document.getElementById('req-count');
  const vulnEl = document.getElementById('vuln-count');
  const badge = document.getElementById('vuln-badge');
  
  if (reqEl) reqEl.textContent = requests.length;
  if (vulnEl) vulnEl.textContent = vulnerabilities.length;
  
  if (badge) {
    if (vulnerabilities.length > 0) {
      badge.textContent = vulnerabilities.length;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
}

function updateVulnerabilityList() {
  const list = document.getElementById('vulnerability-list');
  if (!list) return;
  
  if (vulnerabilities.length === 0) {
    list.innerHTML = `<div class="text-center text-slate-600 text-sm mt-8"><div class="mb-4 text-3xl opacity-20">🛡️</div><p>No vulnerabilities detected yet</p><p class="text-xs mt-2 opacity-60">Select requests and analyze them</p></div>`;
    return;
  }
  
  const severityOrder = { 'critical': 0, 'high': 1, 'medium': 2, 'low': 3 };
  const sorted = [...vulnerabilities].sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
  
  let html = '';
  for (const vuln of sorted) {
    const timeStr = new Date(vuln.timestamp).toLocaleTimeString();
    const colors = { 'critical': 'text-red-500', 'high': 'text-orange-500', 'medium': 'text-yellow-500', 'low': 'text-green-500' };
    
    html += `
      <div class="vulnerability-card severity-${vuln.severity} bg-slate-900/50 rounded p-3 border border-slate-800">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-bold uppercase tracking-wider ${colors[vuln.severity] || 'text-slate-500'}">${vuln.severity}</span>
          <span class="text-xs text-slate-500 mono">${timeStr}</span>
        </div>
        <h4 class="text-sm font-bold text-white mb-1">${vuln.type}</h4>
        <p class="text-xs text-slate-400 mb-2">${vuln.description}</p>
        <div class="bg-black/30 rounded p-2 mb-2 border border-slate-800">
          <div class="text-xs text-slate-500 mb-1">Evidence:</div>
          <code class="text-xs text-red-300 mono break-all">${vuln.evidence}</code>
        </div>
        <div class="text-xs text-slate-500"><span class="text-slate-600">Fix:</span> ${vuln.remediation}</div>
        <div class="mt-2 pt-2 border-t border-slate-800 text-xs text-slate-600 mono truncate">${vuln.url}</div>
      </div>
    `;
  }
  
  list.innerHTML = html;
}

window.toggleCapture = async function() {
  isCapturing = !isCapturing;
  try {
    await sendMessage({ type: 'TOGGLE_CAPTURE', enabled: isCapturing });
  } catch (e) {
    log('Toggle failed:', e);
  }
  updateCaptureUI();
};

function updateCaptureUI() {
  const btn = document.getElementById('capture-btn');
  const indicator = document.getElementById('status-indicator');
  
  if (!btn) return;
  
  if (isCapturing) {
    btn.textContent = 'PAUSE';
    btn.classList.remove('bg-green-600');
    btn.classList.add('bg-red-600');
    if (indicator) {
      indicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-green-400"></span> INTERCEPTING';
      indicator.className = 'text-green-400 font-semibold flex items-center gap-1';
    }
  } else {
    btn.textContent = 'RESUME';
    btn.classList.remove('bg-red-600');
    btn.classList.add('bg-green-600');
    if (indicator) {
      indicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-yellow-400"></span> PAUSED';
      indicator.className = 'text-yellow-400 font-semibold flex items-center gap-1';
    }
  }
}

window.clearRequests = async function() {
  // Stop any running analysis
  stopAnalysis = true;
  
  if (!confirm('Clear all captured requests?')) return;
  
  try {
    await sendMessage({ type: 'CLEAR_REQUESTS' });
    requests = [];
    vulnerabilities = [];
    selectedRequest = null;
    
    const analyzeBtn = document.getElementById('analyze-btn');
    if (analyzeBtn) analyzeBtn.disabled = true;
    
    const details = document.getElementById('request-details');
    if (details) {
      details.innerHTML = '<div class="h-full flex items-center justify-center text-slate-600 text-sm">Select a request to view details</div>';
    }
    
    updateRequestList();
    updateStats();
    updateVulnerabilityList();
  } catch (e) {
    log('Clear failed:', e);
  }
};

window.exportData = function() {
  const data = {
    exportDate: new Date().toISOString(),
    requests: requests,
    vulnerabilities: vulnerabilities
  };
  
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `security-audit-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
};
