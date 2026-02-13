// content-script.js - Fixed resizable columns and loading spinner
(function () {
  "use strict";

  if (window.__RED_TEAM_AUDITOR__) return;
  window.__RED_TEAM_AUDITOR__ = true;

  let panel = null;
  let isOpen = false;
  let panelHeight = 400;
  let isResizing = false;
  let isResizingColumn = false;
  let resizeColumnIndex = null;
  let startX = 0;
  let startY = 0;
  let startHeight = 0;
  let columnWidths = [35, 35, 30]; // percentages

  // Set up message listener at the top level
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log("Content script received:", message.type);

    if (message.type === "PING") {
      sendResponse({ pong: true, isOpen: isOpen });
      return true;
    }

    if (message.type === "TOGGLE_PANEL") {
      try {
        togglePanel();
        sendResponse({ success: true, isOpen: isOpen });
      } catch (error) {
        console.error("Toggle error:", error);
        sendResponse({ success: false, error: error.toString() });
      }
      return true;
    }
    return false;
  });

  function togglePanel() {
    console.log("togglePanel called, current state:", isOpen);
    if (isOpen) {
      closePanel();
    } else {
      openPanel();
    }
  }

  function openPanel() {
    console.log("openPanel called");

    if (panel) {
      panel.style.display = "flex";
      document.body.style.marginBottom = panelHeight + "px";
      isOpen = true;
      console.log("Panel already exists, showing it");
      return;
    }

    panel = document.createElement("div");
    panel.id = "red-team-panel";
    panel.style.cssText = `
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      height: ${panelHeight}px;
      background: #0a0a0f;
      border-top: 2px solid #dc2626;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      font-family: 'Segoe UI', system-ui, sans-serif;
      color: #e2e8f0;
      box-shadow: 0 -4px 20px rgba(0,0,0,0.5);
    `;

    panel.innerHTML = `
      <!-- Resize Handle -->
      <div id="rt-resize-handle" style="
        position: absolute;
        top: -4px;
        left: 0;
        right: 0;
        height: 8px;
        cursor: ns-resize;
        z-index: 2147483648;
        background: transparent;
      " title="Drag to resize height"></div>
      
      <!-- Visual indicator line on handle -->
      <div style="
        position: absolute;
        top: 2px;
        left: 50%;
        transform: translateX(-50%);
        width: 40px;
        height: 3px;
        background: #475569;
        border-radius: 2px;
        pointer-events: none;
        z-index: 2147483649;
      "></div>
      
      <div id="red-team-header" style="
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 16px;
        background: rgba(220, 38, 38, 0.1);
        border-bottom: 1px solid #dc2626;
        user-select: none;
      ">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="color: #dc2626; font-weight: bold;">🔴 RED TEAM AUDITOR</span>
          <span id="rt-status" style="font-size: 12px; color: #94a3b8;">PAUSED</span>
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
          <span id="rt-stats" style="font-size: 12px; color: #94a3b8; font-family: monospace;">REQ: 0 | VULN: 0</span>
          <button id="rt-capture" style="
            background: #16a34a;
            color: white;
            border: none;
            padding: 4px 12px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 12px;
            font-weight: 600;
          ">RESUME</button>
          <button id="rt-clear" style="
            background: #334155;
            color: white;
            border: none;
            padding: 4px 12px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 12px;
          ">CLEAR</button>
          <button id="rt-close" style="
            background: transparent;
            color: #94a3b8;
            border: none;
            font-size: 18px;
            cursor: pointer;
            padding: 0 4px;
          ">×</button>
        </div>
      </div>
      
      <div id="rt-columns-container" style="display: flex; flex: 1; overflow: hidden; position: relative;">
        <!-- Column 1: Request List -->
        <div id="rt-col-1" style="width: ${columnWidths[0]}%; display: flex; flex-direction: column; min-width: 150px; position: relative;">
          <div style="padding: 8px; border-bottom: 1px solid #1e293b; display: flex; gap: 8px;">
            <input id="rt-filter" type="text" placeholder="Filter..." style="
              flex: 1;
              background: #1e293b;
              border: 1px solid #334155;
              color: white;
              padding: 4px 8px;
              border-radius: 4px;
              font-size: 12px;
            ">
            <select id="rt-method" style="
              background: #1e293b;
              border: 1px solid #334155;
              color: white;
              padding: 4px;
              border-radius: 4px;
              font-size: 12px;
              width: 70px;
            ">
              <option value="ALL">ALL</option>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="DELETE">DELETE</option>
            </select>
          </div>
          <div id="rt-request-list" style="flex: 1; overflow-y: auto; font-size: 12px;">
            <div style="padding: 40px; text-align: center; color: #64748b;">
              <div style="font-size: 32px; margin-bottom: 16px; opacity: 0.5;">📡</div>
              <p>Waiting for requests...</p>
              <p style="font-size: 11px; margin-top: 8px;">Click RESUME to start capturing</p>
            </div>
          </div>
          
          <!-- Right border that acts as resize handle -->
          <div id="rt-resize-col-1" style="
            position: absolute;
            top: 0;
            right: 0;
            bottom: 0;
            width: 6px;
            cursor: col-resize;
            background: transparent;
            z-index: 100;
          ">
            <div class="rt-resize-indicator" style="
              position: absolute;
              top: 50%;
              left: 50%;
              transform: translate(-50%, -50%);
              width: 2px;
              height: 40px;
              background: #475569;
              border-radius: 1px;
              opacity: 0;
              transition: all 0.2s;
            "></div>
          </div>
        </div>
        
        <!-- Column 2: Request Details -->
        <div id="rt-col-2" style="width: ${columnWidths[1]}%; display: flex; flex-direction: column; min-width: 150px; position: relative;">
          <div style="padding: 8px; border-bottom: 1px solid #1e293b; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 600; color: #94a3b8;">REQUEST DETAILS</span>
            <button id="rt-analyze-one" disabled style="
              background: #334155;
              color: white;
              border: none;
              padding: 4px 12px;
              border-radius: 4px;
              cursor: pointer;
              font-size: 12px;
              opacity: 0.5;
            ">ANALYZE</button>
          </div>
          <div id="rt-details" style="flex: 1; overflow-y: auto; padding: 12px; font-size: 12px; color: #94a3b8;">
            <div style="height: 100%; display: flex; align-items: center; justify-content: center;">
              Select a request to view details
            </div>
          </div>
          
          <!-- Right border that acts as resize handle -->
          <div id="rt-resize-col-2" style="
            position: absolute;
            top: 0;
            right: 0;
            bottom: 0;
            width: 6px;
            cursor: col-resize;
            background: transparent;
            z-index: 100;
          ">
            <div class="rt-resize-indicator" style="
              position: absolute;
              top: 50%;
              left: 50%;
              transform: translate(-50%, -50%);
              width: 2px;
              height: 40px;
              background: #475569;
              border-radius: 1px;
              opacity: 0;
              transition: all 0.2s;
            "></div>
          </div>
        </div>
        
        <!-- Column 3: Vulnerabilities -->
        <div id="rt-col-3" style="width: ${columnWidths[2]}%; display: flex; flex-direction: column; min-width: 150px; position: relative;">
          <div style="padding: 8px; border-bottom: 1px solid #1e293b; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 600; color: #dc2626;">⚠️ VULNERABILITIES</span>
            <button id="rt-analyze-all" style="
              background: #dc2626;
              color: white;
              border: none;
              padding: 4px 12px;
              border-radius: 4px;
              cursor: pointer;
              font-size: 12px;
              font-weight: 600;
            ">ANALYZE ALL</button>
          </div>
          <div id="rt-vulns-container" style="flex: 1; overflow-y: auto; position: relative;">
            <div id="rt-vulns" style="padding: 8px;">
              <div style="text-align: center; color: #64748b; margin-top: 40px;">
                <div style="font-size: 24px; margin-bottom: 8px; opacity: 0.5;">🛡️</div>
                <p style="font-size: 11px;">No vulnerabilities yet</p>
              </div>
            </div>
            
            <!-- Loading overlay - covers the entire vuln container -->
            <div id="rt-loading" style="
              display: none;
              position: absolute;
              top: 0;
              left: 0;
              right: 0;
              bottom: 0;
              background: rgba(10, 10, 15, 0.95);
              flex-direction: column;
              align-items: center;
              justify-content: center;
              z-index: 10;
            ">
              <div style="
                width: 40px;
                height: 40px;
                border: 3px solid #7f1d1d;
                border-top-color: #dc2626;
                border-radius: 50%;
                animation: rt-spin 1s linear infinite;
              "></div>
              <p id="rt-loading-text" style="margin-top: 16px; font-size: 12px; color: #94a3b8;">Analyzing...</p>
            </div>
          </div>
        </div>
      </div>
      
      <style>
        @keyframes rt-spin {
          to { transform: rotate(360deg); }
        }
        #red-team-panel ::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        #red-team-panel ::-webkit-scrollbar-track {
          background: #0f172a;
        }
        #red-team-panel ::-webkit-scrollbar-thumb {
          background: #334155;
          border-radius: 3px;
        }
        #red-team-panel .rt-row {
          padding: 8px;
          border-bottom: 1px solid #1e293b;
          cursor: pointer;
          transition: background 0.2s;
        }
        #red-team-panel .rt-row:hover {
          background: rgba(220, 38, 38, 0.1);
        }
        #red-team-panel .rt-row.active {
          background: rgba(220, 38, 38, 0.2);
          border-left: 2px solid #dc2626;
        }
        #red-team-panel .rt-row.analyzed {
          opacity: 0.6;
        }
        #red-team-panel .rt-vuln-card {
          background: rgba(220, 38, 38, 0.1);
          border: 1px solid #7f1d1d;
          border-left: 3px solid #dc2626;
          border-radius: 4px;
          padding: 8px;
          margin-bottom: 8px;
          font-size: 11px;
        }
        #red-team-panel .rt-vuln-card.critical {
          border-left-color: #dc2626;
        }
        #red-team-panel .rt-vuln-card.high {
          border-left-color: #ea580c;
        }
        #red-team-panel .rt-vuln-card.medium {
          border-left-color: #ca8a04;
        }
        #red-team-panel .rt-vuln-card.low {
          border-left-color: #16a34a;
        }
        #rt-resize-handle:hover {
          background: rgba(220, 38, 38, 0.3) !important;
        }
        #rt-resize-handle:active {
          background: rgba(220, 38, 38, 0.5) !important;
        }
        #rt-resize-col-1:hover .rt-resize-indicator,
        #rt-resize-col-2:hover .rt-resize-indicator {
          opacity: 1 !important;
          background: #dc2626 !important;
        }
        #rt-resize-col-1:active .rt-resize-indicator,
        #rt-resize-col-2:active .rt-resize-indicator {
          opacity: 1 !important;
          background: #dc2626 !important;
        }
      </style>
    `;

    document.body.appendChild(panel);
    document.body.style.marginBottom = panelHeight + "px";
    isOpen = true;
    console.log("Panel created and shown");

    setupResizeHandle();
    initPanelLogic();
  }

  function closePanel() {
    if (panel) {
      panel.style.display = "none";
      document.body.style.marginBottom = "0";
      isOpen = false;
      console.log("Panel closed");
    }
  }

  function setupResizeHandle() {
    const handle = panel.querySelector("#rt-resize-handle");

    handle.addEventListener("mousedown", (e) => {
      isResizing = true;
      startY = e.clientY;
      startHeight = panelHeight;
      document.body.style.cursor = "ns-resize";
      e.preventDefault();
    });

    document.addEventListener("mousemove", (e) => {
      if (!isResizing) return;

      const delta = startY - e.clientY;
      const newHeight = Math.max(
        200,
        Math.min(window.innerHeight - 100, startHeight + delta),
      );

      panelHeight = newHeight;
      panel.style.height = newHeight + "px";
      document.body.style.marginBottom = newHeight + "px";
    });

    document.addEventListener("mouseup", () => {
      if (isResizing) {
        isResizing = false;
        document.body.style.cursor = "";
      }
    });
  }

  function initPanelLogic() {
    let requests = [];
    let vulnerabilities = [];
    let selectedRequest = null;
    let isCapturing = false;
    let isAnalyzing = false;
    let isAnalyzingBatch = false;

    // Setup column resize after panel is created
    setupColumnResizing();

    const captureBtn = panel.querySelector("#rt-capture");
    const clearBtn = panel.querySelector("#rt-clear");
    const closeBtn = panel.querySelector("#rt-close");
    const analyzeOneBtn = panel.querySelector("#rt-analyze-one");
    const analyzeAllBtn = panel.querySelector("#rt-analyze-all");
    const filterInput = panel.querySelector("#rt-filter");
    const methodSelect = panel.querySelector("#rt-method");
    const requestList = panel.querySelector("#rt-request-list");
    const detailsPanel = panel.querySelector("#rt-details");
    const vulnContainer = panel.querySelector("#rt-vulns-container");
    const vulnPanel = panel.querySelector("#rt-vulns");
    const loadingOverlay = panel.querySelector("#rt-loading");
    const loadingText = panel.querySelector("#rt-loading-text");
    const statusText = panel.querySelector("#rt-status");
    const statsText = panel.querySelector("#rt-stats");

    captureBtn.addEventListener("click", toggleCapture);
    clearBtn.addEventListener("click", clearData);
    closeBtn.addEventListener("click", closePanel);
    analyzeOneBtn.addEventListener("click", analyzeCurrent);
    analyzeAllBtn.addEventListener("click", analyzeAll);
    filterInput.addEventListener("input", updateRequestList);
    methodSelect.addEventListener("change", updateRequestList);

    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === "NEW_REQUEST") {
        requests.unshift(message.request);
        updateRequestList();
        updateStats();
      }
    });

    chrome.runtime.sendMessage({ type: "GET_REQUESTS" }, (response) => {
      if (response && response.requests) {
        requests = response.requests;
        updateRequestList();
        updateStats();
      }
    });

    chrome.runtime.sendMessage({ type: "GET_STATE" }, (response) => {
      if (response) {
        isCapturing = response.capturing;
        updateCaptureUI();
      }
    });

    function setupColumnResizing() {
      console.log("Setting up column resizing");

      const handle1 = panel.querySelector("#rt-resize-col-1");
      const handle2 = panel.querySelector("#rt-resize-col-2");

      if (!handle1 || !handle2) {
        console.error("Resize handles not found!");
        return;
      }

      handle1.addEventListener("mousedown", (e) => {
        console.log("Column 1 resize start");
        isResizingColumn = true;
        resizeColumnIndex = 0;
        startX = e.clientX;
        document.body.style.cursor = "col-resize";
        e.preventDefault();
        e.stopPropagation();
      });

      handle2.addEventListener("mousedown", (e) => {
        console.log("Column 2 resize start");
        isResizingColumn = true;
        resizeColumnIndex = 1;
        startX = e.clientX;
        document.body.style.cursor = "col-resize";
        e.preventDefault();
        e.stopPropagation();
      });

      document.addEventListener("mousemove", (e) => {
        if (!isResizingColumn) return;

        const deltaX = e.clientX - startX;
        const container = panel.querySelector("#rt-columns-container");
        const containerWidth = container.offsetWidth;
        const deltaPercent = (deltaX / containerWidth) * 100;

        console.log(
          "Resizing column",
          resizeColumnIndex,
          "delta:",
          deltaPercent,
        );

        if (resizeColumnIndex === 0) {
          // Resizing between col 1 and 2
          const newWidth1 = Math.max(
            20,
            Math.min(50, columnWidths[0] + deltaPercent),
          );
          const change = newWidth1 - columnWidths[0];
          columnWidths[0] = newWidth1;
          columnWidths[1] = Math.max(
            20,
            Math.min(50, columnWidths[1] - change),
          );
        } else if (resizeColumnIndex === 1) {
          // Resizing between col 2 and 3
          const newWidth2 = Math.max(
            20,
            Math.min(50, columnWidths[1] + deltaPercent),
          );
          const change = newWidth2 - columnWidths[1];
          columnWidths[1] = newWidth2;
          columnWidths[2] = Math.max(
            20,
            Math.min(50, columnWidths[2] - change),
          );
        }

        // Apply new widths
        const col1 = panel.querySelector("#rt-col-1");
        const col2 = panel.querySelector("#rt-col-2");
        const col3 = panel.querySelector("#rt-col-3");

        if (col1) col1.style.width = columnWidths[0] + "%";
        if (col2) col2.style.width = columnWidths[1] + "%";
        if (col3) col3.style.width = columnWidths[2] + "%";

        startX = e.clientX;
      });

      document.addEventListener("mouseup", () => {
        if (isResizingColumn) {
          console.log("Column resize end");
          isResizingColumn = false;
          resizeColumnIndex = null;
          document.body.style.cursor = "";
        }
      });
    }

    function toggleCapture() {
      isCapturing = !isCapturing;
      chrome.runtime.sendMessage({
        type: "TOGGLE_CAPTURE",
        enabled: isCapturing,
      });
      updateCaptureUI();
    }

    function updateCaptureUI() {
      if (isCapturing) {
        captureBtn.textContent = "PAUSE";
        captureBtn.style.background = "#dc2626";
        statusText.textContent = "CAPTURING";
        statusText.style.color = "#4ade80";
      } else {
        captureBtn.textContent = "RESUME";
        captureBtn.style.background = "#16a34a";
        statusText.textContent = "PAUSED";
        statusText.style.color = "#94a3b8";
      }
    }

    function clearData() {
      if (!confirm("Clear all data?")) return;
      chrome.runtime.sendMessage({ type: "CLEAR_REQUESTS" });
      requests = [];
      vulnerabilities = [];
      selectedRequest = null;
      updateRequestList();
      updateVulnList();
      updateStats();
      detailsPanel.innerHTML =
        '<div style="height: 100%; display: flex; align-items: center; justify-content: center;">Select a request to view details</div>';
      analyzeOneBtn.disabled = true;
      analyzeOneBtn.style.opacity = "0.5";
    }

    function updateStats() {
      statsText.textContent = `REQ: ${requests.length} | VULN: ${vulnerabilities.length}`;
    }

    function updateRequestList() {
      const filter = filterInput.value.toLowerCase();
      const method = methodSelect.value;

      if (requests.length === 0) {
        requestList.innerHTML = `
          <div style="padding: 40px; text-align: center; color: #64748b;">
            <div style="font-size: 32px; margin-bottom: 16px; opacity: 0.5;">📡</div>
            <p>Waiting for requests...</p>
            <p style="font-size: 11px; margin-top: 8px;">Click RESUME to start capturing</p>
          </div>
        `;
        return;
      }

      let html = "";
      for (const req of requests) {
        if (filter && !req.url.toLowerCase().includes(filter)) continue;
        if (method !== "ALL" && req.method !== method) continue;

        const isSelected = selectedRequest && selectedRequest.id == req.id;
        const hasVuln = vulnerabilities.some((v) => v.requestId == req.id);
        const isAnalyzed = req.analyzed;

        const colors = {
          GET: "#60a5fa",
          POST: "#4ade80",
          PUT: "#facc15",
          DELETE: "#f87171",
        };

        html += `
          <div class="rt-row ${isSelected ? "active" : ""} ${isAnalyzed ? "analyzed" : ""}" data-id="${req.id}">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="color: ${colors[req.method] || "#94a3b8"}; font-weight: 600; font-family: monospace;">${req.method}</span>
              <span style="color: #64748b; font-size: 10px;">${new Date(req.timestamp).toLocaleTimeString()}</span>
            </div>
            <div style="color: #cbd5e1; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: monospace;">
              ${req.url}
            </div>
            ${hasVuln ? '<div style="color: #f87171; font-size: 10px; margin-top: 4px;">⚠️ Vulnerabilities found</div>' : ""}
            ${isAnalyzed && !hasVuln ? '<div style="color: #4ade80; font-size: 10px; margin-top: 4px;">✓ No issues</div>' : ""}
          </div>
        `;
      }

      requestList.innerHTML =
        html ||
        '<div style="padding: 20px; text-align: center; color: #64748b;">No matching requests</div>';

      requestList.querySelectorAll(".rt-row").forEach((row) => {
        row.addEventListener("click", () => {
          const id = row.getAttribute("data-id");
          selectRequest(id);
        });
      });
    }

    function selectRequest(id) {
      selectedRequest = requests.find((r) => r.id == id);
      if (!selectedRequest) return;

      analyzeOneBtn.disabled = isAnalyzing;
      analyzeOneBtn.style.opacity = isAnalyzing ? "0.5" : "1";

      updateRequestList();
      showRequestDetails();
    }

    function showRequestDetails() {
      if (!selectedRequest) return;

      let headersHtml = "";
      for (const [k, v] of Object.entries(selectedRequest.headers || {})) {
        headersHtml += `
          <div style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #1e293b; font-family: monospace;">
            <span style="color: #64748b;">${k}:</span>
            <span style="color: #cbd5e1; max-width: 200px; overflow: hidden; text-overflow: ellipsis;">${v}</span>
          </div>
        `;
      }

      detailsPanel.innerHTML = `
        <div style="margin-bottom: 16px;">
          <div style="color: #64748b; font-size: 10px; margin-bottom: 4px;">METHOD</div>
          <div style="color: white; font-family: monospace; font-weight: 600;">${selectedRequest.method}</div>
        </div>
        <div style="margin-bottom: 16px;">
          <div style="color: #64748b; font-size: 10px; margin-bottom: 4px;">URL</div>
          <div style="color: #60a5fa; font-family: monospace; word-break: break-all; font-size: 11px;">${selectedRequest.url}</div>
        </div>
        <div style="margin-bottom: 16px;">
          <div style="color: #64748b; font-size: 10px; margin-bottom: 4px;">TIME</div>
          <div style="color: #cbd5e1; font-size: 11px;">${new Date(selectedRequest.timestamp).toLocaleString()}</div>
        </div>
        <div style="margin-bottom: 16px;">
          <div style="color: #64748b; font-size: 10px; margin-bottom: 4px;">HEADERS</div>
          <div style="background: #020617; border: 1px solid #1e293b; border-radius: 4px; padding: 8px; max-height: 150px; overflow-y: auto;">
            ${headersHtml || '<span style="color: #475569;">No headers</span>'}
          </div>
        </div>
        ${
          selectedRequest.body
            ? `
        <div>
          <div style="color: #64748b; font-size: 10px; margin-bottom: 4px;">BODY</div>
          <div style="background: #020617; border: 1px solid #1e293b; border-radius: 4px; padding: 8px; max-height: 150px; overflow-y: auto; font-family: monospace; font-size: 11px; color: #cbd5e1; white-space: pre-wrap;">
            ${selectedRequest.body}
          </div>
        </div>
        `
            : ""
        }
      `;
    }

    async function analyzeCurrent() {
      if (!selectedRequest || isAnalyzing) return;

      vulnerabilities = vulnerabilities.filter(
        (v) => v.requestId != selectedRequest.id,
      );
      updateVulnList();

      await analyzeRequest(selectedRequest);
    }

    async function analyzeAll() {
      if (isAnalyzingBatch) return;

      const unanalyzed = requests.filter((r) => !r.analyzed);
      if (unanalyzed.length === 0) {
        alert("No unanalyzed requests");
        return;
      }

      if (!confirm(`Analyze ${unanalyzed.length} requests?`)) return;

      isAnalyzingBatch = true;
      isAnalyzing = true;
      vulnerabilities = [];
      updateVulnList();

      // Show overlay immediately - this will stay visible throughout
      loadingOverlay.style.display = "flex";
      loadingText.textContent = `Preparing to analyze ${unanalyzed.length} requests...`;

      // Disable buttons
      analyzeOneBtn.disabled = true;
      analyzeOneBtn.style.opacity = "0.5";
      analyzeAllBtn.disabled = true;
      analyzeAllBtn.style.opacity = "0.5";
      analyzeAllBtn.textContent = "ANALYZING...";

      try {
        for (let i = 0; i < unanalyzed.length; i++) {
          const req = unanalyzed[i];
          loadingText.textContent = `Analyzing ${i + 1}/${unanalyzed.length}: ${req.method} ${new URL(req.url).pathname}`;

          try {
            await analyzeSingleRequest(req);
          } catch (error) {
            console.error("Failed to analyze", req.id, error);
          }

          if (i < unanalyzed.length - 1) {
            await new Promise((r) => setTimeout(r, 500));
          }
        }
      } finally {
        // Cleanup
        isAnalyzingBatch = false;
        isAnalyzing = false;
        loadingOverlay.style.display = "none";

        analyzeOneBtn.disabled = !selectedRequest;
        analyzeOneBtn.style.opacity = selectedRequest ? "1" : "0.5";
        analyzeAllBtn.disabled = false;
        analyzeAllBtn.style.opacity = "1";
        analyzeAllBtn.textContent = "ANALYZE ALL";
      }
    }

    async function analyzeRequest(request) {
      isAnalyzing = true;

      // Show overlay
      loadingOverlay.style.display = "flex";
      loadingText.textContent = `Analyzing ${request.method} ${new URL(request.url).pathname}...`;

      // Disable buttons
      analyzeOneBtn.disabled = true;
      analyzeOneBtn.style.opacity = "0.5";
      analyzeAllBtn.disabled = true;
      analyzeAllBtn.style.opacity = "0.5";
      analyzeAllBtn.textContent = "ANALYZING...";

      try {
        await analyzeSingleRequest(request);
      } finally {
        isAnalyzing = false;
        loadingOverlay.style.display = "none";

        analyzeOneBtn.disabled = !selectedRequest;
        analyzeOneBtn.style.opacity = selectedRequest ? "1" : "0.5";
        analyzeAllBtn.disabled = false;
        analyzeAllBtn.style.opacity = "1";
        analyzeAllBtn.textContent = "ANALYZE ALL";
      }
    }

    async function analyzeSingleRequest(request) {
      const cleanRequest = {
        id: request.id,
        method: request.method,
        url: request.url,
        headers: request.headers || {},
        body: request.body || null,
        timestamp: request.timestamp,
      };

      const response = await chrome.runtime.sendMessage({
        type: "ANALYZE_REQUEST",
        request: cleanRequest,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      const vulns = response.vulnerabilities || [];

      vulns.forEach((vuln) => {
        vulnerabilities.push({
          ...vuln,
          requestId: request.id,
          timestamp: new Date(),
          url: request.url,
        });
      });

      request.analyzed = true;

      updateVulnList();
      updateStats();
      updateRequestList();
    }

    function updateVulnList() {
      if (vulnerabilities.length === 0) {
        vulnPanel.innerHTML = `
          <div style="text-align: center; color: #64748b; margin-top: 40px;">
            <div style="font-size: 24px; margin-bottom: 8px; opacity: 0.5;">🛡️</div>
            <p style="font-size: 11px;">No vulnerabilities yet</p>
            <p style="font-size: 10px; margin-top: 4px;">Click ANALYZE to scan</p>
          </div>
        `;
        return;
      }

      const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
      const sorted = [...vulnerabilities].sort(
        (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
      );

      let html = "";
      for (const vuln of sorted) {
        const colors = {
          critical: "#dc2626",
          high: "#ea580c",
          medium: "#ca8a04",
          low: "#16a34a",
        };

        html += `
          <div class="rt-vuln-card ${vuln.severity}">
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
              <span style="color: ${colors[vuln.severity] || "#94a3b8"}; font-weight: 600; text-transform: uppercase; font-size: 10px;">${vuln.severity}</span>
              <span style="color: #64748b; font-size: 9px;">${new Date(vuln.timestamp).toLocaleTimeString()}</span>
            </div>
            <div style="color: white; font-weight: 600; margin-bottom: 4px; font-size: 12px;">${vuln.type}</div>
            <div style="color: #94a3b8; margin-bottom: 8px; line-height: 1.4;">${vuln.description}</div>
            <div style="background: #020617; border-radius: 4px; padding: 8px; margin-bottom: 8px; font-family: monospace; font-size: 10px; color: #f87171; word-break: break-all;">
              ${vuln.evidence}
            </div>
            <div style="color: #64748b; font-size: 10px;">
              <span style="color: #475569;">Fix:</span> ${vuln.remediation}
            </div>
            <div style="color: #475569; font-size: 9px; margin-top: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
              ${vuln.url}
            </div>
          </div>
        `;
      }

      vulnPanel.innerHTML = html;
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === "R") {
      e.preventDefault();
      togglePanel();
    }
  });
})();
