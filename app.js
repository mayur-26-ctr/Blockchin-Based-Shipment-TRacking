// Global Blockchain Instance
const ledger = new Blockchain();

// Store active shipments in local memory for quick dropdown/table tracking
const registeredShipments = {};

// Active Mode State: Tamper vs Secure
let isTamperMode = false;

// localStorage key constants
const LS_CHAIN_KEY    = "blockroute_chain";
const LS_SHIPS_KEY    = "blockroute_shipments";

// Status Mapping for display
const STATUS_MAP = {
    0: { text: "Created",          class: "status-created" },
    1: { text: "In Transit",       class: "status-transit" },
    2: { text: "Customs Gate",     class: "status-customs" },
    3: { text: "Out for Delivery", class: "status-out-delivery" },
    4: { text: "Delivered",        class: "status-delivered" },
    5: { text: "Returned",         class: "status-returned" }
};

// Mock Carrier addresses for signing simulation
const CARRIERS = [
    "0x6Bf3dB0A1c479427F20B60641E9b83b",
    "0x1fA27dC87ae0927da8F95c641E9c6B1",
    "0x98E2c99a5bb73680A6836109e25d20f",
    "0x3Bce90Ab2bc606182cde720a4b8cd92"
];

/* ==========================================================================
   LOCAL STORAGE — SAVE / LOAD / CLEAR
   ========================================================================== */

/**
 * Serialises the blockchain chain array to localStorage.
 * We store only plain-data fields; methods are re-attached when loading.
 */
function saveToLocalStorage() {
    try {
        // Serialize chain: only keep plain data fields
        const chainData = ledger.chain.map(block => ({
            index:        block.index,
            timestamp:    block.timestamp,
            data:         block.data,
            previousHash: block.previousHash,
            nonce:        block.nonce,
            hash:         block.hash
        }));
        localStorage.setItem(LS_CHAIN_KEY, JSON.stringify(chainData));
        localStorage.setItem(LS_SHIPS_KEY, JSON.stringify(registeredShipments));
    } catch (e) {
        console.warn("localStorage save failed:", e);
    }
}

/**
 * Loads previously saved chain + shipments from localStorage.
 * Returns true if data was restored, false if starting fresh.
 */
function loadFromLocalStorage() {
    try {
        const rawChain = localStorage.getItem(LS_CHAIN_KEY);
        const rawShips = localStorage.getItem(LS_SHIPS_KEY);
        if (!rawChain || !rawShips) return false;

        const chainData = JSON.parse(rawChain);
        const shipsData = JSON.parse(rawShips);

        // Reconstruct Block instances (re-attaches prototype methods)
        ledger.chain = chainData.map(d => {
            const b = new Block(d.index, d.timestamp, d.data, d.previousHash);
            b.nonce = d.nonce;
            b.hash  = d.hash;
            return b;
        });

        // Restore shipments lookup map
        Object.assign(registeredShipments, shipsData);

        console.info(`[BlockRoute] Restored ${ledger.chain.length} blocks and ${Object.keys(shipsData).length} shipments from localStorage.`);
        return true;
    } catch (e) {
        console.warn("localStorage load failed — starting fresh:", e);
        return false;
    }
}

/** Wipes all stored data from localStorage and reloads the page fresh. */
function clearLocalStorage() {
    if (!confirm("⚠️ This will permanently delete ALL stored shipments and blockchain blocks from this browser. Are you sure?")) return;
    localStorage.removeItem(LS_CHAIN_KEY);
    localStorage.removeItem(LS_SHIPS_KEY);
    location.reload();
}

/* ==========================================================================
   FILE EXPORT / IMPORT (JSON)
   ========================================================================== */

/** Exports the full ledger snapshot as a downloadable .json file. */
function exportDataToFile() {
    const snapshot = {
        exportedAt:    new Date().toISOString(),
        appVersion:    "BlockRoute v1.0",
        chain:         ledger.chain.map(b => ({
            index:        b.index,
            timestamp:    b.timestamp,
            data:         b.data,
            previousHash: b.previousHash,
            nonce:        b.nonce,
            hash:         b.hash
        })),
        shipments:     { ...registeredShipments }
    };

    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `blockroute-ledger-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/** Exports the ledger into a CSV format readable by Excel. */
function exportToExcelCSV() {
    // Updated headers to explicitly show Transactions, Stored Data, and the Blockchain Link
    let csvContent = "Block Index,Timestamp,Transaction Type,Tracking ID,Status,Stored Data (Payload),Transaction Hash (TxID),Previous Hash (Link)\n";

    ledger.chain.forEach(block => {
        const index = block.index;
        const time = new Date(block.timestamp).toLocaleString();
        let action = "GENESIS";
        let trackingId = "N/A";
        let statusText = "N/A";
        let details = "";

        if (index === 0) {
            details = block.data.info || "Genesis Block Initiated";
        } else if (block.data) {
            action = block.data.type || "UNKNOWN";
            trackingId = block.data.shipmentId || "N/A";
            
            if (action === 'CREATE') {
                statusText = "Created";
                details = `Sender: ${block.data.sender} | Receiver: ${block.data.receiver} | Route: ${block.data.origin} -> ${block.data.destination}`;
            } else if (action === 'UPDATE') {
                statusText = STATUS_MAP[block.data.status] ? STATUS_MAP[block.data.status].text : block.data.status;
                details = `Location: ${block.data.location} | Temp: ${block.data.temp}°C | Humidity: ${block.data.humidity}% | Carrier: ${block.data.carrier}`;
            }
        }

        // Escape quotes inside details and wrap field in quotes for CSV safety
        const safeDetails = `"${details.replace(/"/g, '""')}"`;
        const row = [
            index, 
            `"${time}"`, 
            action, 
            trackingId, 
            statusText, 
            safeDetails, 
            block.hash, 
            block.previousHash
        ].join(",");
        
        csvContent += row + "\n";
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BlockRoute_Ledger_Transactions_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/** Imports a previously exported .json file and restores all state. */
function importDataFromFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const snapshot = JSON.parse(e.target.result);

            if (!snapshot.chain || !snapshot.shipments) {
                alert("Invalid file: missing 'chain' or 'shipments' fields.");
                return;
            }

            // Rebuild chain
            ledger.chain = snapshot.chain.map(d => {
                const b = new Block(d.index, d.timestamp, d.data, d.previousHash);
                b.nonce = d.nonce;
                b.hash  = d.hash;
                return b;
            });

            // Rebuild shipments
            Object.keys(registeredShipments).forEach(k => delete registeredShipments[k]);
            Object.assign(registeredShipments, snapshot.shipments);

            // Persist to localStorage immediately
            saveToLocalStorage();

            // Refresh all UI panels
            updateDashboardStats();
            renderShipmentsTable();
            populateShipmentDropdown();

            alert(`✅ Import successful! Restored ${ledger.chain.length} blocks and ${Object.keys(snapshot.shipments).length} shipments from file.`);
        } catch (err) {
            alert("Failed to parse file. Make sure it is a valid BlockRoute JSON export.");
            console.error(err);
        }
    };
    reader.readAsText(file);
}

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */
window.addEventListener("DOMContentLoaded", async () => {
    // 1. Try loading saved data from localStorage first
    const restored = loadFromLocalStorage();

    if (!restored) {
        // Fresh start — create Genesis block
        await ledger.init();
    }

    // 2. Set random carrier address in form
    setNewCarrierAddress();

    // 3. Render Dashboard stats & tables
    updateDashboardStats();
    renderShipmentsTable();
    populateShipmentDropdown();

    // 4. Set up UI Navigation Event Listeners
    setupNavigation();

    // 5. Setup Action Click Handlers
    setupActionHandlers();
});

// No-op seed function (data comes from localStorage now)
async function seedDemoLedger() {
    // Data is loaded from localStorage on init. No demo seeding needed.
}

function setNewCarrierAddress() {
    const input = document.getElementById("update-carrier");
    if (input) {
        const randomAddr = CARRIERS[Math.floor(Math.random() * CARRIERS.length)];
        input.value = randomAddr;
    }
}

/* ==========================================================================
   NAVIGATION CONTROL
   ========================================================================== */
function setupNavigation() {
    const navButtons = document.querySelectorAll(".nav-btn");
    const sections = document.querySelectorAll(".tab-view");

    navButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const targetTab = btn.getAttribute("data-tab");

            // Toggle active state in buttons across both lists
            navButtons.forEach(b => b.classList.remove("active"));
            
            // Highlight active button in visible lists
            document.querySelectorAll(`.nav-btn[data-tab="${targetTab}"]`).forEach(activeBtn => {
                activeBtn.classList.add("active");
            });

            // Show active section view
            sections.forEach(sec => {
                sec.classList.remove("active");
                if (sec.id === `tab-${targetTab}`) {
                    sec.classList.add("active");
                }
            });

            // Reload blocks if entering auditor
            if (targetTab === "auditor") {
                renderBlockLedger();
            }
        });
    });

    // Form segment selector control (Register vs Check-In)
    const segmentButtons = document.querySelectorAll(".segment-btn");
    const formPanels = document.querySelectorAll(".form-panel");

    segmentButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const targetPanelId = btn.getAttribute("data-target");

            segmentButtons.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");

            formPanels.forEach(panel => {
                panel.classList.remove("active");
                if (panel.id === targetPanelId) {
                    panel.classList.add("active");
                }
            });
        });
    });
}

/* ==========================================================================
   INTERACTIVE BUTTONS AND FORM ACTIONS
   ========================================================================== */
function setupActionHandlers() {
    // Gateway selection click triggers
    document.getElementById("gate-btn-customer").addEventListener("click", enterCustomerPortal);
    document.getElementById("gate-btn-staff").addEventListener("click", () => {
        document.getElementById("gate-passcode-card").classList.remove("hide");
    });
    document.getElementById("btn-cancel-auth").addEventListener("click", () => {
        document.getElementById("gate-passcode-card").classList.add("hide");
        document.getElementById("gate-username").value = "";
        document.getElementById("gate-password").value = "";
    });
    
    // Auth password submission
    document.getElementById("form-staff-auth").addEventListener("submit", handleStaffAuthentication);

    // Exit portal button in navbar
    document.getElementById("btn-exit-portal").addEventListener("click", exitPortal);

    // Generate Random tracking IDs in Admin Panel
    document.getElementById("btn-gen-id").addEventListener("click", () => {
        const randId = "BR-" + Math.floor(1000 + Math.random() * 9000);
        document.getElementById("reg-tracking-id").value = randId;
    });

    // Forms submission handlers
    document.getElementById("form-create-shipment").addEventListener("submit", handleCreateShipment);
    document.getElementById("form-update-status").addEventListener("submit", handleUpdateStatus);

    // Sandbox Auditor Mode toggle
    const btnSecure = document.getElementById("btn-mode-secure");
    const btnTamper = document.getElementById("btn-mode-tamper");

    btnSecure.addEventListener("click", () => {
        isTamperMode = false;
        btnSecure.classList.add("active");
        btnTamper.classList.remove("active");
        renderBlockLedger();
        handleUserSearchQuery();
    });

    btnTamper.addEventListener("click", () => {
        isTamperMode = true;
        btnTamper.classList.add("active");
        btnSecure.classList.remove("active");
        renderBlockLedger();
        handleUserSearchQuery();
    });

    // Close administrator audit modal
    document.getElementById("btn-close-shipment-modal").addEventListener("click", () => {
        document.getElementById("shipment-modal").classList.add("hide");
    });
    
    document.querySelectorAll(".modal-overlay").forEach(overlay => {
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) {
                overlay.classList.add("hide");
            }
        });
    });

    // Search Trigger handlers (Consumer User search portal)
    document.getElementById("btn-user-search").addEventListener("click", handleUserSearchQuery);
    document.getElementById("user-search-input").addEventListener("keypress", (e) => {
        if (e.key === "Enter") {
            handleUserSearchQuery();
        }
    });

    // Floating Support Chatbot bindings
    const btnChatToggle = document.getElementById("btn-chatbot-toggle");
    const btnChatClose = document.getElementById("btn-chatbot-close");
    const chatWindow = document.getElementById("chatbot-window");

    btnChatToggle.addEventListener("click", () => {
        chatWindow.classList.toggle("hide");
        // Remove notice bubble once chat is opened
        document.querySelector(".chatbot-pulse").classList.add("hide");
        scrollChatToBottom();
    });

    btnChatClose.addEventListener("click", () => {
        chatWindow.classList.add("hide");
    });

    // Form Chat input send
    document.getElementById("form-chatbot-input").addEventListener("submit", handleChatSubmit);

    // Quick replies triggers
    document.querySelectorAll(".quick-reply-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const queryType = btn.getAttribute("data-reply");
            const queryText = btn.textContent;
            handleQuickReply(queryType, queryText);
        });
    });

    // ── Data Management Buttons (Admin Console) ──────────────────────────────
    document.getElementById("btn-export-excel").addEventListener("click", exportToExcelCSV);
    
    document.getElementById("btn-export-data").addEventListener("click", exportDataToFile);

    document.getElementById("btn-clear-storage").addEventListener("click", clearLocalStorage);

    // Hidden file input for import
    document.getElementById("btn-import-data").addEventListener("click", () => {
        document.getElementById("import-file-input").click();
    });
    document.getElementById("import-file-input").addEventListener("change", (e) => {
        importDataFromFile(e.target.files[0]);
        e.target.value = ""; // reset so same file can be re-imported
    });
}

/* ==========================================================================
   ROLE SECURITY GATEWAY ACTIONS
   ========================================================================== */
function enterCustomerPortal() {
    document.getElementById("tab-gateway").classList.remove("active");
    
    // Show Customer Tracing View
    document.getElementById("tab-user").classList.add("active");
    
    // Unlock Customer Navigation tabs in navbar
    document.getElementById("guest-nav-links").classList.remove("hide");
    document.getElementById("admin-nav-links").classList.add("hide");
    
    // Reveal exit portal button & status indicators in navbar
    document.getElementById("btn-exit-portal").classList.remove("hide");
    document.getElementById("nav-ledger-status").classList.remove("hide");

    // Setup active state inside customer links
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll('.nav-btn[data-tab="user"]').forEach(b => b.classList.add("active"));

    // Clear queries
    document.getElementById("user-search-input").value = "";
    document.getElementById("user-search-output").classList.add("hide");
}

function handleStaffAuthentication(event) {
    event.preventDefault();
    const username = document.getElementById("gate-username").value.trim();
    const passcode = document.getElementById("gate-password").value;

    if (username === "admin" && passcode === "admin123") {
        document.getElementById("gate-passcode-card").classList.add("hide");
        document.getElementById("tab-gateway").classList.remove("active");
        
        // Open Admin Tab Logistics Console
        document.getElementById("tab-admin").classList.add("active");
        
        // Setup active states in nav buttons
        document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll('.nav-btn[data-tab="admin"]').forEach(b => b.classList.add("active"));

        // Unlock Admin Navigation links in navbar (hides guest links)
        document.getElementById("admin-nav-links").classList.remove("hide");
        document.getElementById("guest-nav-links").classList.add("hide");
        
        // Reveal exit portal & status indicators in navbar
        document.getElementById("btn-exit-portal").classList.remove("hide");
        document.getElementById("nav-ledger-status").classList.remove("hide");

        // Clear input fields
        document.getElementById("gate-username").value = "";
        document.getElementById("gate-password").value = "";
    } else {
        alert("Access Denied: Invalid User ID or Password. (Try User ID: admin, Password: admin123)");
        document.getElementById("gate-password").value = "";
    }
}

function exitPortal() {
    const sections = document.querySelectorAll(".tab-view");
    sections.forEach(s => s.classList.remove("active"));

    // Activate Gateway Landing
    document.getElementById("tab-gateway").classList.add("active");

    // Lock navigation links and badges in navbar
    document.getElementById("admin-nav-links").classList.add("hide");
    document.getElementById("guest-nav-links").classList.add("hide");
    document.getElementById("btn-exit-portal").classList.add("hide");
    document.getElementById("nav-ledger-status").classList.add("hide");

    // Reset forms and clear traces
    document.getElementById("form-create-shipment").reset();
    document.getElementById("form-update-status").reset();
    document.getElementById("user-search-input").value = "";
    document.getElementById("user-search-output").classList.add("hide");
    
    // Clear staff credentials inputs
    document.getElementById("gate-username").value = "";
    document.getElementById("gate-password").value = "";
    
    setNewCarrierAddress();
}

/* ==========================================================================
   FORM PROCESSORS & LIVE MINERS
   ========================================================================== */
async function handleCreateShipment(event) {
    event.preventDefault();

    const trackingId = document.getElementById("reg-tracking-id").value.trim().toUpperCase();
    const sender = document.getElementById("reg-sender").value.trim();
    const receiver = document.getElementById("reg-receiver").value.trim();
    const origin = document.getElementById("reg-origin").value.trim();
    const destination = document.getElementById("reg-destination").value.trim();

    if (registeredShipments[trackingId]) {
        alert("Consignment reference ID already mapped on this chain.");
        return;
    }

    const payload = {
        type: 'CREATE',
        shipmentId: trackingId,
        sender: sender,
        receiver: receiver,
        origin: origin,
        destination: destination,
        timestamp: Date.now(),
        status: 0
    };

    // Trigger Mining overlay visual
    showMiningModal(ledger.chain.length);

    const block = new Block(ledger.chain.length, new Date().toISOString(), payload);

    try {
        await ledger.addBlock(block, (nonce, hash) => {
            document.getElementById("mining-modal-nonce").textContent = nonce;
            document.getElementById("mining-modal-hash").textContent = hash.substring(0, 18) + "...";
        });

        // Add locally
        const formatTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        registeredShipments[trackingId] = {
            sender: sender,
            receiver: receiver,
            origin: origin,
            destination: destination,
            currentStatus: 0,
            lastUpdate: formatTime
        };

        // Reset elements
        document.getElementById("form-create-shipment").reset();
        hideMiningModal();

        // Persist to localStorage
        saveToLocalStorage();

        // Refresh UI grids
        updateDashboardStats();
        renderShipmentsTable();
        populateShipmentDropdown();

        alert(`Successfully mined Block #${block.index}! Consignment ${trackingId} is logged on-chain.`);

    } catch (e) {
        console.error("Mining error: ", e);
        hideMiningModal();
        alert("Consensus Mining Interrupted. Reverting: " + e.message);
    }
}

async function handleUpdateStatus(event) {
    event.preventDefault();

    const trackingId = document.getElementById("update-tracking-id").value;
    const status = parseInt(document.getElementById("update-status").value);
    const location = document.getElementById("update-location").value.trim();
    const temp = parseInt(document.getElementById("update-temp").value) || 20;
    const humidity = parseInt(document.getElementById("update-humidity").value) || 50;
    const carrier = document.getElementById("update-carrier").value;

    if (!registeredShipments[trackingId]) {
        alert("Consignment lookup failed.");
        return;
    }

    if (registeredShipments[trackingId].currentStatus === 4 && status !== 5) {
        alert("This cargo is already marked as Delivered. Ledger updates closed.");
        return;
    }

    const payload = {
        type: 'UPDATE',
        shipmentId: trackingId,
        status: status,
        location: location,
        temp: temp,
        humidity: humidity,
        carrier: carrier,
        timestamp: Date.now()
    };

    showMiningModal(ledger.chain.length);

    const block = new Block(ledger.chain.length, new Date().toISOString(), payload);

    try {
        await ledger.addBlock(block, (nonce, hash) => {
            document.getElementById("mining-modal-nonce").textContent = nonce;
            document.getElementById("mining-modal-hash").textContent = hash.substring(0, 18) + "...";
        });

        // Update local maps
        const formatTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        registeredShipments[trackingId].currentStatus = status;
        registeredShipments[trackingId].lastUpdate = formatTime;

        // Reset
        document.getElementById("form-update-status").reset();
        setNewCarrierAddress();
        hideMiningModal();

        // Persist to localStorage
        saveToLocalStorage();

        // Refresh UI
        updateDashboardStats();
        renderShipmentsTable();

        alert(`Successfully mined Block #${block.index}! Custody transfer checklist finalized.`);
    } catch (e) {
        console.error("Mining error: ", e);
        hideMiningModal();
        alert("Consensus Mining Failed: " + e.message);
    }
}

function showMiningModal(blockIdx) {
    document.getElementById("mining-modal-nonce").textContent = "0";
    document.getElementById("mining-modal-hash").textContent = "calculating...";
    document.getElementById("mining-modal").classList.remove("hide");
}

function hideMiningModal() {
    document.getElementById("mining-modal").classList.add("hide");
}

/* ==========================================================================
   METRIC WIDGET SYNCS
   ========================================================================== */
async function updateDashboardStats() {
    const totalBlocksVal = document.getElementById("val-total-blocks");
    const activeShipmentsVal = document.getElementById("val-active-shipments");
    const totalUpdatesVal = document.getElementById("val-total-updates");
    const ledgerStatusText = document.getElementById("val-ledger-status");
    const globalStatusBadge = document.getElementById("nav-ledger-status");
    const integrityCard = document.getElementById("card-integrity-status");

    totalBlocksVal.textContent = ledger.chain.length;

    let activeCount = 0;
    let updatesCount = 0;

    for (const key in registeredShipments) {
        const s = registeredShipments[key];
        if (s.currentStatus !== 4 && s.currentStatus !== 5) {
            activeCount++;
        }
    }
    activeShipmentsVal.textContent = activeCount;

    ledger.chain.forEach(block => {
        if (block.index > 0 && block.data && block.data.type === 'UPDATE') {
            updatesCount++;
        }
    });
    totalUpdatesVal.textContent = updatesCount;

    // Cryptographic validation checks
    const validation = await ledger.validateChain();
    if (validation.isValid) {
        ledgerStatusText.textContent = "Healthy";
        ledgerStatusText.className = "stat-value color-green";
        
        globalStatusBadge.className = "ledger-badge status-secure";
        globalStatusBadge.innerHTML = '<span class="pulse-indicator"></span><i class="fa-solid fa-lock icon-left"></i><span>Ledger Secure</span>';
        
        if (integrityCard) integrityCard.style.borderColor = "";
    } else {
        ledgerStatusText.textContent = "Compromised";
        ledgerStatusText.className = "stat-value color-red animate-pulse";
        
        globalStatusBadge.className = "ledger-badge status-compromised";
        globalStatusBadge.innerHTML = '<span class="pulse-indicator"></span><i class="fa-solid fa-triangle-exclamation icon-left"></i><span>Compromised</span>';
        
        if (integrityCard) integrityCard.style.borderColor = "var(--danger-border)";
    }
}

function populateShipmentDropdown() {
    const select = document.getElementById("update-tracking-id");
    if (!select) return;

    select.innerHTML = '<option value="" disabled selected>Select shipment tracking ID...</option>';

    for (const id in registeredShipments) {
        const item = registeredShipments[id];
        if (item.currentStatus !== 4 && item.currentStatus !== 5) {
            const opt = document.createElement("option");
            opt.value = id;
            opt.textContent = `${id} (${STATUS_MAP[item.currentStatus].text})`;
            select.appendChild(opt);
        }
    }
}

function renderShipmentsTable() {
    const tableBody = document.getElementById("shipment-record-rows");
    if (!tableBody) return;

    const keys = Object.keys(registeredShipments);

    if (keys.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="4" class="table-empty">No shipment logs found. Register one on the left to start ledger cycles.</td>
            </tr>
        `;
        return;
    }

    tableBody.innerHTML = "";
    keys.forEach(id => {
        const s = registeredShipments[id];
        const statusDetails = STATUS_MAP[s.currentStatus];
        
        const row = document.createElement("tr");
        row.innerHTML = `
            <td><strong>${id}</strong></td>
            <td>
                <div style="font-weight: 500; font-size: 0.8rem">${s.origin} ➔ ${s.destination}</div>
                <div style="font-size:0.7rem; color:var(--text-light)">Last Checked: ${s.lastUpdate}</div>
            </td>
            <td><span class="status-pill-table ${statusDetails.class}">${statusDetails.text}</span></td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="viewShipmentTimeline('${id}')">
                    <i class="fa-solid fa-route"></i> Trace
                </button>
            </td>
        `;
        tableBody.appendChild(row);
    });
}

/* ==========================================================================
   BLOCKCHAIN EXPLORER & AUDITOR REDISPLAY
   ========================================================================== */
async function renderBlockLedger() {
    const container = document.getElementById("blockchain-ledger-cards");
    if (!container) return;

    container.innerHTML = "";

    for (let i = 0; i < ledger.chain.length; i++) {
        const block = ledger.chain[i];
        const prevBlock = ledger.chain[i - 1];
        
        let blockClass = "block-node-card";
        if (block.index === 0) {
            blockClass += " genesis-node";
        }
        
        let isBlockTampered = false;
        let isBrokenLink = false;
        
        // Recompute hash
        const calculated = await block.calculateHash();
        if (block.hash !== calculated) {
            isBlockTampered = true;
        }
        
        // Check link pointers
        if (i > 0 && prevBlock && block.previousHash !== prevBlock.hash) {
            isBrokenLink = true;
        }

        if (isBlockTampered || isBrokenLink) {
            blockClass += " invalid-tampered";
        } else if (block.index > 0) {
            blockClass += " secure-verified";
        }

        const card = document.createElement("div");
        card.className = blockClass;

        // Render dynamic body
        let bodyHtml = "";
        
        if (block.index === 0) {
            bodyHtml = `
                <div class="block-section-title">Genesis Metadata</div>
                <div class="block-raw-json">${JSON.stringify(block.data, null, 2)}</div>
            `;
        } else {
            const data = block.data;
            if (isTamperMode) {
                // Interactive JSON textarea
                bodyHtml = `
                    <div class="block-section-title">Sandbox Payload Editor</div>
                    <textarea class="block-sandbox-textarea" id="tamper-data-${block.index}" oninput="simulateTamper(${block.index})">${JSON.stringify(data, null, 2)}</textarea>
                `;
            } else {
                // Read-only parameters table
                if (data.type === 'CREATE') {
                    bodyHtml = `
                        <div class="block-section-title">Action: Register Shipment</div>
                        <div class="block-data-box">
                            <table>
                                <tr><td>Reference</td><td>${data.shipmentId}</td></tr>
                                <tr><td>Shipper</td><td>${data.sender}</td></tr>
                                <tr><td>Consignee</td><td>${data.receiver}</td></tr>
                                <tr><td>Terminals</td><td>${data.origin} ➔ ${data.destination}</td></tr>
                            </table>
                        </div>
                    `;
                } else if (data.type === 'UPDATE') {
                    const statusText = STATUS_MAP[data.status].text;
                    bodyHtml = `
                        <div class="block-section-title">Action: Update Custody</div>
                        <div class="block-data-box">
                            <table>
                                <tr><td>Reference</td><td>${data.shipmentId}</td></tr>
                                <tr><td>Location</td><td>${data.location}</td></tr>
                                <tr><td>Status</td><td>${statusText}</td></tr>
                                <tr><td>IoT Readings</td><td>${data.temp}°C | ${data.humidity}% RH</td></tr>
                            </table>
                        </div>
                    `;
                }
            }
        }

        // Highlight bad hashes in red
        let hashColor = "crypto-val";
        let prevHashColor = "crypto-val";
        
        if (isBlockTampered) hashColor += " text-danger";
        else if (block.index === 0) hashColor = "crypto-val";
        else hashColor += " text-blue";
        
        if (isBrokenLink) {
            prevHashColor += " text-danger";
        }

        card.innerHTML = `
            <div class="block-card-header">
                <span class="block-idx-lbl">${block.index === 0 ? 'GENESIS' : 'BLOCK #' + block.index}</span>
                <span class="block-time-lbl">${new Date(block.timestamp).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'})}</span>
            </div>
            
            <div class="block-body-data">
                ${bodyHtml}
            </div>

            <div class="block-cryptography-footer">
                <div class="crypto-line">
                    <span class="crypto-lbl">Prev Hash:</span>
                    <span class="${prevHashColor}">${block.previousHash.substring(0, 12)}...</span>
                </div>
                <div class="crypto-line">
                    <span class="crypto-lbl">Block Hash:</span>
                    <span class="${hashColor}">${block.hash.substring(0, 12)}...</span>
                </div>
                <div class="block-status-badge">
                    <span>
                        <span class="crypto-lbl">Nonce:</span> 
                        <span class="nonce-tag">${block.nonce}</span>
                    </span>
                    
                    ${isBlockTampered || isBrokenLink ? 
                        '<span class="verification-pill text-danger"><i class="fa-solid fa-circle-xmark"></i> Invalid</span>' : 
                        '<span class="verification-pill text-blue"><i class="fa-solid fa-circle-check"></i> Verified</span>'
                    }
                </div>
            </div>
        `;
        
        container.appendChild(card);
    }
}

// Handler bound to windows to watch dynamic edits inside textareas in Tamper mode
window.simulateTamper = async function(blockIndex) {
    const textarea = document.getElementById(`tamper-data-${blockIndex}`);
    if (!textarea) return;

    const block = ledger.chain[blockIndex];
    if (!block) return;

    try {
        const modifiedJson = JSON.parse(textarea.value);
        block.data = modifiedJson;
    } catch (e) {
        block.data = textarea.value;
    }

    // Refresh dynamic status checks in navbar and lists
    await updateDashboardStats();
    await renderBlockLedger();
};

/* ==========================================================================
   CUSTOMER USER TRACING PORTAL
   ========================================================================== */
async function handleUserSearchQuery() {
    const input = document.getElementById("user-search-input");
    if (!input) return;
    
    const query = input.value.trim().toUpperCase();
    const outputContainer = document.getElementById("user-search-output");
    
    if (!outputContainer) return;

    if (!query) {
        outputContainer.classList.add("hide");
        return;
    }

    const s = registeredShipments[query];

    if (!s) {
        outputContainer.classList.remove("hide");
        outputContainer.innerHTML = `
            <div class="search-output-card" style="border-color:var(--danger-border)">
                <div style="padding: 2rem; text-align: center;">
                    <i class="fa-solid fa-circle-question text-danger" style="font-size:2.5rem; margin-bottom:1rem"></i>
                    <h3 style="font-size:1.15rem; font-weight:700; color:var(--text-main); margin-bottom:0.35rem">Consignment Reference Not Found</h3>
                    <p style="font-size:0.88rem; color:var(--text-light); max-width:440px; margin:0 auto">We couldn't detect tracking ID "${query}" on our blockchain node. Please verify reference spelling or create one in the Logistics Console.</p>
                </div>
            </div>
        `;
    } else {
        outputContainer.classList.remove("hide");
        
        const statusDetails = STATUS_MAP[s.currentStatus];
        
        outputContainer.innerHTML = `
            <div class="search-output-card" id="user-timeline-card-base">
                <div class="output-card-header">
                    <div>
                        <span class="meta-label">Consignment ID</span>
                        <h2>${query}</h2>
                    </div>
                    <div class="cargo-status-container">
                        <span class="status-pill-table ${statusDetails.class}">${statusDetails.text}</span>
                    </div>
                </div>
                
                <div class="output-card-body">
                    <div class="user-meta-summary">
                        <div>
                            <span class="lbl-light">Sender Name</span>
                            <p>${s.sender}</p>
                        </div>
                        <div>
                            <span class="lbl-light">Receiver Name</span>
                            <p>${s.receiver}</p>
                        </div>
                        <div>
                            <span class="lbl-light">Origin Station</span>
                            <p>${s.origin}</p>
                        </div>
                        <div>
                            <span class="lbl-light">Destination Hub</span>
                            <p>${s.destination}</p>
                        </div>
                    </div>

                    <div class="customer-timeline-header">
                        <h3>Custody Verification Path</h3>
                    </div>
                    <div class="history-timeline" id="user-track-timeline">
                        <!-- Dynamic chronological nodes go here -->
                    </div>
                </div>
            </div>
        `;

        const timelineBox = document.getElementById("user-track-timeline");
        if (!timelineBox) return;

        const history = ledger.getShipmentHistory(query);
        const chainCheck = await ledger.validateChain();

        for (let i = 0; i < history.length; i++) {
            const update = history[i];
            const node = document.createElement("div");

            const correspondingBlock = ledger.chain[update.blockIndex];
            const rehashed = await correspondingBlock.calculateHash();
            const isBlockTampered = correspondingBlock.hash !== rehashed;

            let isPointerBroken = false;
            if (update.blockIndex > 0) {
                const prev = ledger.chain[update.blockIndex - 1];
                if (correspondingBlock.previousHash !== prev.hash) {
                    isPointerBroken = true;
                }
            }

            const isCompromised = isBlockTampered || isPointerBroken;

            let warningBannerHtml = "";
            let nodeClass = "timeline-node";
            let timelineBulletStyle = "";

            if (isCompromised) {
                nodeClass += " invalid-tampered";
                timelineBulletStyle = "background-color: var(--danger); box-shadow: 0 0 0 2px var(--danger-dim);";
                warningBannerHtml = `
                    <div style="background-color: var(--danger-dim); border: 1px solid var(--danger-border); color: var(--danger); font-size: 0.74rem; font-weight: 600; padding: 0.5rem; border-radius: var(--radius-sm); margin-top: 0.5rem; display: flex; align-items: center; gap: 0.4rem;">
                        <i class="fa-solid fa-triangle-exclamation animate-pulse"></i>
                        <span>Cryptographic Verification Failed! Ledger record tampered in Block #${update.blockIndex}.</span>
                    </div>
                `;
            }

            if (update.type === 'CREATE') {
                node.className = nodeClass;
                node.innerHTML = `
                    <span class="timeline-bullet" style="${timelineBulletStyle}"></span>
                    <div class="timeline-node-header">
                        <span class="timeline-node-status text-blue"><i class="fa-solid fa-plus-circle"></i> Registered on Ledger</span>
                        <span class="timeline-node-time">${new Date(update.timestamp).toLocaleString()}</span>
                    </div>
                    <div class="timeline-node-details">
                        <span><i class="fa-solid fa-map-pin"></i> Origin Facility: ${update.origin}</span>
                        <span><i class="fa-solid fa-flag-checkered"></i> Target Terminal: ${update.destination}</span>
                    </div>
                    ${warningBannerHtml}
                    <span class="block-trail-id">Blockchain Block Index: #${update.blockIndex} • Block Hash: ${update.blockHash.substring(0, 20)}...</span>
                `;
            } else if (update.type === 'UPDATE') {
                const stepDetails = STATUS_MAP[update.status];
                const isDelivered = update.status === 4;
                
                if (isDelivered && !isCompromised) {
                    node.className = `${nodeClass} status-delivered-node`;
                } else {
                    node.className = nodeClass;
                }

                node.innerHTML = `
                    <span class="timeline-bullet" style="${timelineBulletStyle}"></span>
                    <div class="timeline-node-header">
                        <span class="timeline-node-status" style="color:var(--text-main)">${stepDetails.text}</span>
                        <span class="timeline-node-time">${new Date(update.timestamp).toLocaleString()}</span>
                    </div>
                    <div class="timeline-node-details">
                        <span><i class="fa-solid fa-warehouse"></i> Location: ${update.location}</span>
                        <span><i class="fa-solid fa-fingerprint"></i> Signed Carrier: ${update.carrier.substring(0, 8)}...${update.carrier.substring(update.carrier.length - 4)}</span>
                        <div class="timeline-sensor-indicators">
                            <span><i class="fa-solid fa-thermometer-half"></i> Temperature: ${update.temp}°C</span>
                            <span><i class="fa-solid fa-droplet-slash"></i> Humidity: ${update.humidity}% RH</span>
                        </div>
                    </div>
                    ${warningBannerHtml}
                    <span class="block-trail-id">Blockchain Block Index: #${update.blockIndex} • Block Hash: ${update.blockHash.substring(0, 20)}...</span>
                `;
            }
            timelineBox.appendChild(node);
        }

        const baseCard = document.getElementById("user-timeline-card-base");
        if (baseCard && !chainCheck.isValid) {
            baseCard.style.borderColor = "var(--danger)";
        }
    }
}

/* ==========================================================================
   ADMIN OPERATOR TIMELINE MODAL POPUP
   ========================================================================== */
window.viewShipmentTimeline = function(trackingId) {
    const shipmentMeta = registeredShipments[trackingId];
    if (!shipmentMeta) {
        alert("Consignment reference registry not found.");
        return;
    }

    const modal = document.getElementById("shipment-modal");
    document.getElementById("shipment-modal-id").textContent = trackingId;
    document.getElementById("shipment-modal-sender").textContent = shipmentMeta.sender;
    document.getElementById("shipment-modal-receiver").textContent = shipmentMeta.receiver;
    document.getElementById("shipment-modal-origin").textContent = shipmentMeta.origin;
    document.getElementById("shipment-modal-destination").textContent = shipmentMeta.destination;

    const timelineContainer = document.getElementById("shipment-modal-timeline");
    if (!timelineContainer) return;
    timelineContainer.innerHTML = "";

    const history = ledger.getShipmentHistory(trackingId);

    if (history.length === 0) {
        timelineContainer.innerHTML = "<p class='table-empty'>No log records mapped to this consignment.</p>";
    } else {
        history.forEach(update => {
            const node = document.createElement("div");
            
            if (update.type === 'CREATE') {
                node.className = "timeline-node";
                node.innerHTML = `
                    <span class="timeline-bullet"></span>
                    <div class="timeline-node-header">
                        <span class="timeline-node-status text-blue"><i class="fa-solid fa-plus-circle"></i> Registered</span>
                        <span class="timeline-node-time">${new Date(update.timestamp).toLocaleString()}</span>
                    </div>
                    <div class="timeline-node-details">
                        <span><i class="fa-solid fa-map-pin"></i> Origin: ${update.origin}</span>
                        <span><i class="fa-solid fa-flag-checkered"></i> Dest: ${update.destination}</span>
                    </div>
                    <span class="block-trail-id">Mined in Block #${update.blockIndex} • Hash: ${update.blockHash.substring(0, 16)}...</span>
                `;
            } else if (update.type === 'UPDATE') {
                const statusDetails = STATUS_MAP[update.status];
                const isDelivered = update.status === 4;
                node.className = `timeline-node ${isDelivered ? 'status-delivered-node' : ''}`;
                
                node.innerHTML = `
                    <span class="timeline-bullet"></span>
                    <div class="timeline-node-header">
                        <span class="timeline-node-status" style="color:var(--text-main)">${statusDetails.text}</span>
                        <span class="timeline-node-time">${new Date(update.timestamp).toLocaleString()}</span>
                    </div>
                    <div class="timeline-node-details">
                        <span><i class="fa-solid fa-warehouse"></i> Depot: ${update.location}</span>
                        <span><i class="fa-solid fa-fingerprint"></i> Signer: ${update.carrier.substring(0, 8)}...${update.carrier.substring(update.carrier.length - 4)}</span>
                        <div class="timeline-sensor-indicators">
                            <span><i class="fa-solid fa-thermometer-half"></i> Temperature: ${update.temp}°C</span>
                            <span><i class="fa-solid fa-droplet-slash"></i> Humidity: ${update.humidity}% RH</span>
                        </div>
                    </div>
                    <span class="block-trail-id">Mined in Block #${update.blockIndex} • Hash: ${update.blockHash.substring(0, 16)}...</span>
                `;
            }
            timelineContainer.appendChild(node);
        });
    }

    modal.classList.remove("hide");
};

/* ==========================================================================
   SUPPORT HELPLINE CHATBOT AUTO-RESPONDER
   ========================================================================== */
function scrollChatToBottom() {
    const chatLog = document.getElementById("chatbot-chat-log");
    if (chatLog) {
        chatLog.scrollTop = chatLog.scrollHeight;
    }
}

function handleChatSubmit(event) {
    event.preventDefault();
    const input = document.getElementById("chatbot-input-field");
    const queryText = input.value.trim();
    if (!queryText) return;

    // Render User message
    appendChatMessage(queryText, "user-msg");
    input.value = "";

    // Generate automated responses based on query
    setTimeout(() => {
        const responseText = getBotResponse(queryText.toLowerCase());
        appendChatMessage(responseText, "bot-msg");
        scrollChatToBottom();
    }, 500);
}

function handleQuickReply(queryType, queryText) {
    // Render Quick Reply message in Log
    appendChatMessage(queryText, "user-msg");

    setTimeout(() => {
        let response = "";
        if (queryType === "track") {
            response = "To track a parcel, exit to the landing selector, enter the 'Trace Parcel' portal, and input your alpha-numeric Tracking ID (e.g. BR-4012) into the main search box.";
        } else if (queryType === "ledger") {
            response = "The **Ledger Auditor** acts as our blockchain verification explorer. In staff mode, you can inspect block details and turn on 'Sandbox Tamper' mode. Editing a block recomputes SHA-256 hashes, visually demonstrating how the linked previous-hash pointers break downstream blocks (rendering them in red). This proves the immutability of the blockchain ledger!";
        } else if (queryType === "contact") {
            response = "Our corporate helpline is **+91 120 456 7890** and support email is **support@blockroute.com**. Head office address: Suite 402, Tech Hub Corporate Tower, Sector 62, Noida, UP, India. CIN: U63090UP2026PTC192083.";
        }
        appendChatMessage(response, "bot-msg");
        scrollChatToBottom();
    }, 500);
}

function appendChatMessage(text, senderClass) {
    const chatLog = document.getElementById("chatbot-chat-log");
    if (!chatLog) return;

    const msg = document.createElement("div");
    msg.className = `chat-message ${senderClass}`;
    
    // Support markdown style breaks for clean displays
    msg.innerHTML = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    
    chatLog.appendChild(msg);
    scrollChatToBottom();
}

function getBotResponse(input) {
    if (input.includes("track") || input.includes("how to") || input.includes("parcel") || input.includes("package")) {
        return "To track a cargo shipment, enter the **Trace Parcel** tab on the home selection gateway, and input your registered Tracking ID (such as BR-7402). If you do not have a tracking ID, check with your supply-chain operator to register your cargo.";
    }
    if (input.includes("auditor") || input.includes("ledger") || input.includes("block") || input.includes("tamper")) {
        return "The **Ledger Auditor** is a sandbox tool. In staff mode, you can toggle 'Sandbox Tamper' and edit JSON values inside mined blocks. This triggers hash pointer failures, illustrating how blockchain nodes prevent data alteration. This is the core verification dashboard of the shipment tracking system.";
    }
    if (input.includes("helpline") || input.includes("phone") || input.includes("contact") || input.includes("mail") || input.includes("address") || input.includes("email") || input.includes("support")) {
        return "For support query handovers, reach us at **support@blockroute.com** or call **+91 120 456 7890** (Mon-Fri, 9am - 6pm IST). Registered Office: Suite 402, Tech Hub Corporate Tower, Sector 62, Noida, UP, India.";
    }
    if (input.includes("hi") || input.includes("hello") || input.includes("hey")) {
        return "Hello! How can I assist you with tracking or explain the blockchain ledger mechanics today?";
    }
    return "Thank you for reaching out! A logistics representative will respond shortly. For urgent assistance, please contact our support team directly at **support@blockroute.com** or call **+91 120 456 7890**.";
}
