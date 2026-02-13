// popup.js - Fixed toggle panel functionality
document.addEventListener("DOMContentLoaded", () => {
  // Load config
  chrome.storage.local.get(["llmConfig"], (result) => {
    const config = result.llmConfig || {
      endpoint: "http://localhost:11434/api/generate",
      model: "llama3.2",
    };
    document.getElementById("ollama-url").value = config.endpoint;
    document.getElementById("model-name").value = config.model;
  });

  // Toggle panel button
  document
    .getElementById("toggle-panel")
    .addEventListener("click", async () => {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });

        if (!tab) {
          alert("No active tab found");
          return;
        }

        console.log("Active tab:", tab.id, tab.url);

        if (
          !tab.url ||
          (!tab.url.startsWith("http://") && !tab.url.startsWith("https://"))
        ) {
          alert(
            "Cannot open panel on this page. Please navigate to a regular website.",
          );
          return;
        }

        // First, try to ping the content script to see if it's already there
        let contentScriptReady = false;
        try {
          const pingResponse = await chrome.tabs.sendMessage(tab.id, {
            type: "PING",
          });
          console.log("Ping response:", pingResponse);
          contentScriptReady = true;
        } catch (e) {
          console.log("Content script not responding, will inject:", e.message);
        }

        if (!contentScriptReady) {
          // Inject content script
          try {
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ["content-script.js"],
            });
            console.log("Content script injected");

            // Wait a bit for it to initialize
            await new Promise((resolve) => setTimeout(resolve, 500));
          } catch (injectError) {
            console.error("Injection failed:", injectError);
            alert("Failed to inject: " + injectError.message);
            return;
          }
        }

        // Now try to toggle
        try {
          const response = await chrome.tabs.sendMessage(tab.id, {
            type: "TOGGLE_PANEL",
          });
          console.log("Toggle response:", response);
          if (!response || !response.success) {
            alert(
              "Panel toggle failed: " + (response?.error || "Unknown error"),
            );
          }
        } catch (msgError) {
          console.error("Message failed:", msgError);
          alert("Failed to communicate with panel: " + msgError.message);
        }
      } catch (error) {
        console.error("Toggle panel failed:", error);
        alert("Error: " + error.message);
      }
    });

  // Save config on change
  function saveConfig() {
    const config = {
      endpoint: document.getElementById("ollama-url").value,
      model: document.getElementById("model-name").value,
      apiKey: "",
    };
    chrome.runtime.sendMessage({ type: "SAVE_CONFIG", config });
  }

  document.getElementById("ollama-url").addEventListener("change", saveConfig);
  document.getElementById("model-name").addEventListener("change", saveConfig);

  // Test connection
  document
    .getElementById("test-connection")
    .addEventListener("click", async () => {
      const statusDiv = document.getElementById("connection-status");
      const url = document.getElementById("ollama-url").value;
      const model = document.getElementById("model-name").value;

      statusDiv.className = "status";
      statusDiv.style.background = "#1e293b";
      statusDiv.style.color = "#94a3b8";
      statusDiv.textContent = "Testing...";

      const result = await chrome.runtime.sendMessage({
        type: "TEST_CONNECTION",
        endpoint: url,
        model: model,
      });

      if (result.success) {
        statusDiv.className = "status status-success";
        statusDiv.textContent = "✓ " + result.message;
      } else {
        statusDiv.className = "status status-error";
        statusDiv.textContent = "✗ " + result.message;
      }
    });
});
