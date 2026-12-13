const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const net = require('net');
const os = require('os');
const { getFirebaseClient } = require('./firebase_compat');
const axios = require("axios");
require('dotenv').config();

// Ensure only one instance of cloud_sync runs in the background
// Self-healing: if port is held by a ghost/zombie process, kill it and take over
const SYNC_LOCK_PORT = 51234;

function tryKillPortOwner(port) {
    try {
        // Use netstat to find and kill the PID holding our lock port
        const { execSync } = require('child_process');
        const out = execSync(
            `netstat -ano | findstr "127.0.0.1:${port} " 2>nul`,
            { encoding: 'utf8', timeout: 3000 }
        ).trim();
        const lines = out.split('\n').filter(l => l.includes('LISTENING'));
        for (const line of lines) {
            const parts = line.trim().split(/\s+/);
            const pid = parts[parts.length - 1];
            if (pid && pid !== String(process.pid) && /^\d+$/.test(pid)) {
                console.log(`[SYNC AGENT] 🔧 Killing stale ghost process (PID ${pid}) holding lock port ${port}...`);
                execSync(`taskkill /PID ${pid} /F 2>nul`, { timeout: 3000 });
                return true;
            }
        }
    } catch (e) {
        // Ignore errors from netstat/taskkill
    }
    return false;
}

function acquireLockAndStart(attempt = 1) {
    const lockServer = net.createServer();
    lockServer.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            if (attempt === 1) {
                // First attempt: probe if the port owner is actually alive
                const probe = net.connect({ port: SYNC_LOCK_PORT, host: '127.0.0.1' });
                probe.setTimeout(800);
                const cleanup = () => {
                    try { probe.destroy(); } catch (e) {}
                };
                probe.on('connect', () => {
                    // Port is held by a genuinely live process — this is a real duplicate
                    cleanup();
                    console.log('[SYNC AGENT] Another instance of cloud_sync is already running in background. Exiting duplicate process.');
                    process.exit(0);
                });
                probe.on('timeout', () => {
                    // Port held but no one answered — ghost process
                    cleanup();
                    console.log('[SYNC AGENT] ⚠️  Stale lock port detected (no response). Clearing ghost process and retaking lock...');
                    tryKillPortOwner(SYNC_LOCK_PORT);
                    setTimeout(() => acquireLockAndStart(2), 800);
                });
                probe.on('error', () => {
                    // Connection refused / error — also a ghost
                    cleanup();
                    console.log('[SYNC AGENT] ⚠️  Stale lock port detected (connection refused). Clearing ghost process and retaking lock...');
                    tryKillPortOwner(SYNC_LOCK_PORT);
                    setTimeout(() => acquireLockAndStart(2), 800);
                });
            } else {
                // Second attempt still failed — give up
                console.log('[SYNC AGENT] Another instance of cloud_sync is already running in background. Exiting duplicate process.');
                process.exit(0);
            }
        }
    });
    lockServer.listen(SYNC_LOCK_PORT, '127.0.0.1', () => {
        startSyncAgent();
    });
}

acquireLockAndStart();

let db = null;
let messaging = null;
let FieldValue = null;
let firebaseMode = 'none';

try {
    const fb = getFirebaseClient();
    db = fb.db;
    messaging = fb.messaging;
    FieldValue = fb.FieldValue;
    firebaseMode = fb.mode;
    console.log(`[SYNC AGENT] Firebase initialized successfully (${firebaseMode.toUpperCase()} mode).`);
    if (messaging) {
        console.log("[SYNC AGENT] 📲 Firebase Cloud Messaging (FCM) initialized.");
    }
} catch (err) {
    console.error("[SYNC AGENT] Firebase init error:", err);
}
let localStoreConfig = {};
try {
    const cfgPath = path.join(__dirname, 'store_config.json');
    if (fs.existsSync(cfgPath)) {
        localStoreConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
} catch (e) {}

const STORE_ID = process.env.STORE_ID || localStoreConfig.storeProfile?.storeId || "STORE_NIGDHU_002";
const STORE_NAME = process.env.STORE_NAME || localStoreConfig.storeProfile?.storeName || "Cobb Nigdhu";
const STORE_LOCATION = process.env.STORE_LOCATION || localStoreConfig.storeProfile?.city || localStoreConfig.storeProfile?.location || "Opp Gurudwara, Nigdhu";
const STORE_CODE = process.env.STORE_CODE || localStoreConfig.storeProfile?.code || "NIGDHU";
const FIRM_BRAND = process.env.FIRM_BRAND || localStoreConfig.storeProfile?.firmBrand || "Cobb";
const LOCAL_API = process.env.LOCAL_API || `http://localhost:${process.env.PORT || 5000}`;
const PHONE_LINK_URL = (process.env.PHONE_LINK_URL || (STORE_ID === 'STORE_NIGDHU_002' ? 'https://cobb-nigdhu.web.app' : 'https://cobb-store.web.app')).replace(/\/+$/, '');
const TARGET_STORE_IDS = [STORE_ID];

async function writeStoreDoc(data, merge = true) {
    if (!db) return;
    for (const sid of TARGET_STORE_IDS) {
        try {
            await db.collection("stores").doc(sid).set(data, { merge });
        } catch (e) {
            console.warn(`[SYNC AGENT] writeStoreDoc warning (${sid}):`, e.message);
        }
    }
}

async function writeStoreDataDoc(docName, data, merge = true) {
    if (!db) return;
    for (const sid of TARGET_STORE_IDS) {
        try {
            await db.collection("stores").doc(sid).collection("data").doc(docName).set(data, { merge });
        } catch (e) {
            console.warn(`[SYNC AGENT] writeStoreDataDoc warning (${sid}/${docName}):`, e.message);
        }
    }
}

async function writeCheckoutNotification(docId, data) {
    if (!db) return;
    for (const sid of TARGET_STORE_IDS) {
        try {
            await db.collection("stores").doc(sid).collection("checkout_notifications").doc(docId).set(data);
        } catch (e) {
            console.warn(`[SYNC AGENT] writeCheckoutNotification warning (${sid}/${docId}):`, e.message);
        }
    }
}

// --- STORE OWNER WHATSAPP NOTIFICATION CONFIGURATION ---
const OWNER_WHATSAPP_NUMBERS = (process.env.OWNER_WHATSAPP_NUMBERS
    ? process.env.OWNER_WHATSAPP_NUMBERS.split(',').map(s => s.trim()).filter(Boolean)
    : ['9138122820', '8708788707', '9034522000', '9466422821']);
const WHATSAPP_GATEWAY_URL = process.env.WHATSAPP_GATEWAY_URL || 'http://localhost:3000/send';

const NIGDHU_OWNER_BADGE = '🏷️ *【 COBB NIGDHU 】*\n━━━━━━━━━━━━━━━━━━━━\n';
const OWNER_ALERT_LOG_FILE = path.join(__dirname, 'cloud_sync_alerts.log');
const SENT_OWNER_ALERTS_FILE = path.join(__dirname, 'sent_owner_alerts.txt');

function appendOwnerAlertLog(line) {
    try {
        const entry = `[${new Date().toLocaleTimeString()}] ${line}`;
        console.log(`[SYNC AGENT] ${line}`);
        let lines = [];
        if (fs.existsSync(OWNER_ALERT_LOG_FILE)) {
            lines = fs.readFileSync(OWNER_ALERT_LOG_FILE, 'utf8').split(/\r?\n/).filter(Boolean);
        }
        lines.push(entry);
        fs.writeFileSync(OWNER_ALERT_LOG_FILE, lines.slice(-200).join('\n') + '\n', 'utf8');
    } catch (_) {}
}

function getLocalOwnerRouting() {
    let ownerGroupId = (process.env.OWNER_WHATSAPP_GROUP_ID || '').trim();
    let ownerGroupName = (process.env.OWNER_WHATSAPP_GROUP_NAME || '').trim();
    let ownerPhones = OWNER_WHATSAPP_NUMBERS;
    try {
        const cfgPath = path.join(__dirname, 'store_config.json');
        if (fs.existsSync(cfgPath)) {
            const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            const sp = cfg?.storeProfile || {};
            if (typeof sp.ownerGroupId === 'string') ownerGroupId = sp.ownerGroupId.trim();
            if (typeof sp.ownerGroupName === 'string') ownerGroupName = sp.ownerGroupName.trim();
            if (Array.isArray(sp.ownerPhones) && sp.ownerPhones.length > 0) {
                ownerPhones = sp.ownerPhones.map(p => String(p).replace(/\D/g, '').slice(-10)).filter(p => p.length === 10);
            }
        }
    } catch (e) {}
    return {
        ownerGroupId: ownerGroupId.endsWith('@g.us') ? ownerGroupId : '',
        ownerGroupName,
        ownerPhones
    };
}

async function sendWhatsAppToOwners(message, tag = 'ALERT', targetNumbers = null, dedupeKey = null) {
    const rawMsg = String(message || '');
    const taggedMessage = rawMsg.includes('COBB NIGDHU') ? rawMsg : `${NIGDHU_OWNER_BADGE}${rawMsg}`;
    const { ownerGroupId, ownerGroupName, ownerPhones } = getLocalOwnerRouting();

    // When a dedicated branch WhatsApp Group is set (and no explicit one-off test number was passed),
    // route ALL Nigdhu alerts strictly to that Group ONLY (stopping personal owner DMs).
    if (!targetNumbers && ownerGroupId) {
        try {
            const payload = { number: ownerGroupId, message: taggedMessage };
            if (dedupeKey) payload.dedupeKey = dedupeKey;
            const res = await axios.post(WHATSAPP_GATEWAY_URL, payload, { timeout: 25000 });
            if (res.data && res.data.success === false) {
                appendOwnerAlertLog(`WhatsApp [${tag}] rejected for group ${ownerGroupId}: ${res.data.error || 'unknown error'}`);
                return false;
            }
            appendOwnerAlertLog(`📲 WhatsApp [${tag}] dispatched to Branch Group: ${ownerGroupName || ownerGroupId}`);
            return true;
        } catch (err) {
            const errMsg = err.response?.data?.error || err.message;
            appendOwnerAlertLog(`⚠️ WhatsApp group [${tag}] (${ownerGroupId}) failed (will retry): ${errMsg}`);
            return false;
        }
    }

    const recipients = targetNumbers || ownerPhones;
    if (!recipients || recipients.length === 0) return false;
    let sentAny = false;
    for (const phone of recipients) {
        try {
            const payload = { number: phone, message: taggedMessage };
            if (dedupeKey) payload.dedupeKey = `${dedupeKey}:${phone}`;
            const res = await axios.post(WHATSAPP_GATEWAY_URL, payload, { timeout: 25000 });
            if (!res.data || res.data.success !== false) {
                sentAny = true;
                appendOwnerAlertLog(`📲 WhatsApp [${tag}] dispatched to ${phone}`);
            }
        } catch (err) {
            appendOwnerAlertLog(`⚠️ WhatsApp [${tag}] to ${phone} note: ${err.response?.data?.error || err.message}`);
        }
    }
    return sentAny;
}

// --- SMART TIERED SYNC ENDPOINTS ---
// Tier 1: Ultra-Fast Real-Time Operational Data (Every 30 seconds)
// Keep lightweight so SQLEXPRESS never saturates on an 8GB counter PC
const operationalEndpoints = [
    "/api/sales/overview",
    { url: "/api/sales/live?days=7", docName: "sales_live" },
    "/api/analytics/hourly",
    { url: "/api/expenses/today", docName: "expenses_today" },
    { url: "/api/sales/cancelled?limit=15", docName: "sales_cancelled" },
    "/api/reconciliation/latest",
    "/api/gateway/status",
    "/api/system/health"
];

// Tier 2: Standard Daily Operations (Every 2 minutes)
// Data that shifts occasionally throughout the business day
const standardEndpoints = [
    { url: "/api/sales/daily-month", docName: "sales_daily-month", aliasDocs: ["sales_daily_month"] },
    "/api/analytics/today-top-articles",
    "/api/reconciliation/denomination-data",
    "/api/alterations",
    "/api/parcels/transit",
    "/api/ratings",
    "/api/whatsapp/inbound-alerts",
    { url: "/api/config/current", docName: "store_config" },
    { url: "/api/financials/dynamic-breakeven", docName: "dynamic_breakeven", aliasDocs: ["financials_dynamic-breakeven"] },
    { url: "/api/reports/eod-summary", docName: "reports_eod-summary", aliasDocs: ["eod_summary"] },
    { url: "/api/khata/customers", docName: "khata_customers" },
    { url: "/api/khata/summary", docName: "khata_summary" },
    { url: "/api/sales/history?days=30&limit=300", docName: "sales_history" },
    "/api/analytics/top-movers",
    "/api/sales/returns",
    "/api/automation/status",
    "/api/broadcast/status",
    "/api/crm/anniversaries-today",
    "/api/staff",
    { url: "/api/staff/leaderboard?period=bundle", docName: "staff_leaderboard" },
    { url: "/api/staff/daily", docName: "staff_daily_history" },
    "/api/staff/config",
    { url: "/api/inventory/broken-sizes", docName: "inventory_broken-sizes" },
    "/api/inventory/stock-health",
    "/api/customers/vip",
    { url: "/api/loyalty/leaderboard", docName: "loyalty_leaderboard" },
    { url: "/api/customers/vip-history", docName: "customers_vip_history" },
    "/api/holds",
    { url: "/api/damages", docName: "damage_records" },
    { url: "/api/pending-tags", docName: "pending-tags", aliasDocs: ["pending_tags"] },
    "/api/pending-tags/combos",
    "/api/reconciliation/denomination-history",
    "/api/whatsapp/concierge/reviews/status",
    { url: "/api/expenses/tea/today", docName: "tea_expenses" },
    "/api/inventory/reorder-suggestions"
];

// Tier 3: Deep Analytics & Heavy Catalog (Every 60 minutes)
// Heavy tables that place high load on SQL/disk (inventory, taxes, profiles)
const deepAnalyticsEndpoints = [
    "/api/inventory",
    { url: "/api/inventory/dead-stock", docName: "inventory_dead-stock", aliasDocs: ["inventory_dead_stock"] },
    "/api/inventory/category-report",
    "/api/inventory/size-matrix",
    "/api/inventory/rack-audit/sections",
    "/api/financials/gst-summary",
    "/api/financials/pnl",
    { url: "/api/analytics/monthly-products", docName: "analytics_monthly-products", aliasDocs: ["analytics_monthly_products"] },
    "/api/customers/dormant",
    "/api/analytics/wardrobe-profiles",
    "/api/broadcast/group",
    { url: "/api/smart-bundles", docName: "smart-bundles", aliasDocs: ["smart_bundles"] }
];

const lastPayloadHash = new Map();
const inFlightTiers = new Set();

async function syncEndpointList(items, tierName = 'Sync') {
    if (!db) {
        console.log(`[SYNC AGENT] Firebase not configured yet. Skipping ${tierName}.`);
        return;
    }
    const tierKey =
        items === operationalEndpoints ? 'operational' :
        items === standardEndpoints ? 'standard' :
        items === deepAnalyticsEndpoints ? 'deep' :
        tierName;
    if (inFlightTiers.has(tierKey)) {
        return;
    }
    inFlightTiers.add(tierKey);
    try {

    console.log(`\n[SYNC AGENT] ⚡ Starting [${tierName}] for Store: ${STORE_ID} (${items.length} endpoints) at ${new Date().toLocaleTimeString()}`);
    
    const syncSingleItem = async (item) => {
        // Support both string URL and object config
        const url = typeof item === 'string' ? item : item.url;
        const method = (typeof item === 'object' && item.method) ? item.method : 'GET';
        const dataConfig = typeof item === 'string' ? {} : (item.data || {});
        
        // Match the frontend SaaS Interceptor naming convention exactly!
        const docName = item.docName || url.split('?')[0].replace('/api/', '').replace(/\//g, '_');

        try {
            let response;
            const axiosConfig = { timeout: 25000 };
            if (method === "GET") {
                response = await axios.get(`${LOCAL_API}${url}`, axiosConfig);
            } else if (method === "POST") {
                response = await axios.post(`${LOCAL_API}${url}`, dataConfig, axiosConfig);
            }

            if (response && response.data !== undefined) {
                const rawData = response.data === null ? { empty: true, record: null } : response.data;
                // Deduplicate: Fast MD5 hash check to avoid holding multi-MB strings in memory
                const jsonStr = JSON.stringify(rawData);
                const hash = crypto.createHash('md5').update(jsonStr).digest('hex');
                if (lastPayloadHash.get(docName) === hash) {
                    return; // Skip write, saves Firestore quota & network!
                }

                // Ensure data is an object before pushing (if it's an array, wrap it)
                let payload = Array.isArray(rawData) ? { items: rawData } : { ...rawData };
                if (docName === 'store_config' && payload.config && typeof payload.config === 'object') {
                    payload = { ...payload.config, ...payload };
                }
                payload.lastUpdated = FieldValue.serverTimestamp();

                if (docName === 'sales_overview' && payload.today) {
                    await writeStoreDoc({
                        name: STORE_NAME,
                        brand: FIRM_BRAND,
                        location: STORE_LOCATION,
                        code: STORE_CODE,
                        currentRevenue: payload.today.TotalSales || 0,
                        previousRevenue: payload.yesterday?.TotalSales || 0,
                        walkins: payload.today.BillCount || 0,
                        lastUpdated: FieldValue.serverTimestamp()
                    }, true);
                }

                if (docName === 'inventory' && Array.isArray(payload.items) && payload.items.length > 3500) {
                    const part1 = payload.items.slice(0, 3500);
                    const part2 = payload.items.slice(3500);
                    await writeStoreDataDoc("inventory", {
                        items: part1,
                        totalStoreStockCount: payload.items.length,
                        lastUpdated: FieldValue.serverTimestamp()
                    }, true);
                    await writeStoreDataDoc("inventory_master", {
                        items: part2,
                        totalStoreStockCount: payload.items.length,
                        lastUpdated: FieldValue.serverTimestamp()
                    }, true);
                    lastPayloadHash.set(docName, hash);
                    return;
                }

                const replaceCleanDocs = new Set(['sales_overview', 'sales_live', 'reports_eod-summary', 'eod_summary', 'store_config']);
                await writeStoreDataDoc(docName, payload, !replaceCleanDocs.has(docName));
                lastPayloadHash.set(docName, hash);

                if (docName === 'ratings' && firebaseMode === 'admin') {
                    const ratingsList = payload.ratings || (Array.isArray(payload.items) ? payload.items : []);
                    if (Array.isArray(ratingsList) && ratingsList.length > 0) {
                        try {
                            const batch = db.batch();
                            const recent = ratingsList.slice(0, 50);
                            for (const r of recent) {
                                const rId = String(r.id || r.phone || Date.now());
                                for (const sid of TARGET_STORE_IDS) {
                                    const rRef = db.collection("stores").doc(sid).collection("ratings").doc(rId);
                                    batch.set(rRef, {
                                        ...r,
                                        lastUpdated: FieldValue.serverTimestamp()
                                    }, { merge: true });
                                }
                            }
                            await batch.commit();
                        } catch (batchErr) {
                            console.warn('[SYNC AGENT] Batch rating mirror error:', batchErr.message);
                        }
                    }
                }

                // If endpoint has alias docs (e.g. legacy/alternative doc naming), sync them without extra fetch
                if (Array.isArray(item.aliasDocs)) {
                    for (const alias of item.aliasDocs) {
                        await writeStoreDataDoc(alias, payload, !(replaceCleanDocs.has(alias) || replaceCleanDocs.has(docName)));
                        lastPayloadHash.set(alias, hash);
                    }
                }

                console.log(`[SYNC AGENT] ✅ [${tierName}] Synced ${docName}`);
            }
        } catch (err) {
            console.error(`[SYNC AGENT] ❌ [${tierName}] Failed to sync ${docName}: ${err.message}`);
        }
    };

    const CONCURRENCY = 2;
    for (let i = 0; i < items.length; i += CONCURRENCY) {
        const chunk = items.slice(i, i + CONCURRENCY);
        await Promise.allSettled(chunk.map(syncSingleItem));
    }

    } finally {
        inFlightTiers.delete(tierKey);
    }
}

function normalizeIbtCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    return clean ? (clean.replace(/^0+/, '') || clean) : '';
}

let isIbtReconcileRunning = false;
async function reconcileIbtWithLocalPos() {
    if (!db || isIbtReconcileRunning) return;
    isIbtReconcileRunning = true;
    try {
        const snap = await db.collection('ibt_requests').where('from', '==', STORE_ID).get();
        if (!snap || snap.empty) return;
        const activeDocs = [];
        snap.forEach(d => {
            const data = d.data() || {};
            if (['active_brought', 'requested', 'dispatched'].includes(data.status)) {
                activeDocs.push({ id: d.id, ...data });
            }
        });
        if (activeDocs.length === 0) return;

        const liveRes = await axios.get(`${LOCAL_API}/api/sales/live?days=14`, { timeout: 10000 });
        const bills = Array.isArray(liveRes.data) ? liveRes.data : [];
        if (bills.length === 0) return;

        for (const item of activeDocs) {
            const targetCodes = new Set();
            if (item.barcode) targetCodes.add(normalizeIbtCode(item.barcode));
            if (Array.isArray(item.items)) {
                item.items.forEach(sub => {
                    if (sub?.barcode) targetCodes.add(normalizeIbtCode(sub.barcode));
                });
            }
            targetCodes.delete('');
            if (targetCodes.size === 0) continue;

            const sinceMs = Number(item.timestamp || 0) - (5 * 60 * 1000);
            let matchedBill = null;
            let netQty = 0;

            for (const b of bills) {
                if (Number(b.Cancelled || 0) === 1) continue;
                const bMs = b.BillTime ? new Date(b.BillTime).getTime() : 0;
                if (sinceMs > 0 && bMs > 0 && bMs < sinceMs) continue;
                for (const bi of (b.Items || [])) {
                    const code = normalizeIbtCode(bi.Barcode);
                    if (code && targetCodes.has(code)) {
                        netQty += Number(bi.Quantity || 1);
                        if (Number(bi.Quantity || 1) > 0 && !matchedBill) {
                            matchedBill = b;
                        }
                    }
                }
            }

            if (netQty > 0 && matchedBill) {
                const billNo = String(matchedBill.BillNumber || matchedBill.BillId || 'POS').trim();
                await db.collection('ibt_requests').doc(item.id).set({
                    status: 'billed',
                    autoCleared: true,
                    billedInBillNo: billNo,
                    billedBranch: STORE_ID,
                    billedAt: matchedBill.BillTime || new Date().toISOString(),
                    billedSyncedAt: new Date().toISOString()
                }, { merge: true });
                console.log(`[SYNC AGENT] 🔄 Auto-cleared IBT item ${item.id} (billed at ${STORE_ID} in Bill #${billNo})`);
            }
        }
    } catch (err) {
        console.warn('[SYNC AGENT] IBT reconcile note:', err.message);
    } finally {
        isIbtReconcileRunning = false;
    }
}

// --- FAST REAL-TIME CHECKOUT PUSH ALERTS ---
const knownBillIds = new Set();
const sentOwnerWaIds = new Set();
try {
    if (fs.existsSync(SENT_OWNER_ALERTS_FILE)) {
        fs.readFileSync(SENT_OWNER_ALERTS_FILE, 'utf8')
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean)
            .forEach(id => sentOwnerWaIds.add(id));
    }
} catch (_) {}

function markOwnerAlertSent(id) {
    if (!id || sentOwnerWaIds.has(id)) return;
    sentOwnerWaIds.add(id);
    try {
        fs.appendFileSync(SENT_OWNER_ALERTS_FILE, `${id}\n`, 'utf8');
    } catch (_) {}
}

function getLocalDateKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

let isFirstLiveBillsRun = true;
let isCheckoutPollRunning = false;

async function checkAndDispatchCheckoutAlerts() {
    if (!db || isCheckoutPollRunning) return;
    isCheckoutPollRunning = true;
    try {
        const response = await axios.get(`${LOCAL_API}/api/sales/live?limit=15`, { timeout: 10000 });
        const bills = Array.isArray(response.data) ? response.data : [];

        if (isFirstLiveBillsRun) {
            isFirstLiveBillsRun = false;
            const now = Date.now();
            const todayKey = getLocalDateKey();
            bills.forEach(b => {
                const id = String(b.BillId || b.BillNumber).trim();
                if (!id) return;
                const billDateStr = b.BillDate ? String(b.BillDate).slice(0, 10) : '';
                let billTimeMillis = 0;
                if (b.BillTime) billTimeMillis = new Date(b.BillTime).getTime();
                else if (b.BillDate) billTimeMillis = new Date(b.BillDate).getTime();

                // Seed Firestore/FCM push deduplication for bills older than 5 minutes
                if (billTimeMillis && (now - billTimeMillis > 5 * 60 * 1000)) {
                    knownBillIds.add(id);
                }
                // Only seed previous days into sentOwnerWaIds; never drop today's un-sent group alerts across restarts
                if (billDateStr && billDateStr < todayKey) {
                    markOwnerAlertSent(id);
                }
            });
            appendOwnerAlertLog(`🔔 Checkout alert engine armed (${knownBillIds.size} push baseline, ${sentOwnerWaIds.size} persisted WA alerts).`);
        }

        if (bills.length === 0) return;

        // Process newly detected or WA-pending bills in chronological order
        const pendingBills = [];
        for (let i = bills.length - 1; i >= 0; i--) {
            const b = bills[i];
            const id = String(b.BillId || b.BillNumber).trim();
            if (!id) continue;
            const needsPush = !knownBillIds.has(id);
            const needsWa = !sentOwnerWaIds.has(id);
            if (needsPush || needsWa) {
                pendingBills.push({ bill: b, id, needsPush, needsWa });
            }
        }

        if (pendingBills.length === 0) return;

        const hasNewPush = pendingBills.some(p => p.needsPush);
        if (hasNewPush) {
            // Invalidate backend sales & VIP cache so overview stats and VIP profiles refresh immediately
            try {
                await axios.post(`${LOCAL_API}/api/cache/invalidate-sales`, {}, { timeout: 3000 });
                lastPayloadHash.delete('customers_vip');
                lastPayloadHash.delete('loyalty_leaderboard');
            } catch (cacheErr) {}
        }

        // Fetch registered FCM device tokens only when we have a new push alert
        let fcmTokens = [];
        if (hasNewPush) {
            try {
                const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get();
                tokenSnap.forEach(docSnap => {
                    const data = docSnap.data();
                    const tok = data?.token || docSnap.id;
                    if (tok && typeof tok === 'string' && tok.length > 20) {
                        fcmTokens.push({ id: docSnap.id, token: tok });
                    }
                });
            } catch (tokErr) {
                console.warn("[SYNC AGENT] Could not read fcm_tokens:", tokErr.message);
            }
        }

        for (const entry of pendingBills) {
            const { bill, id, needsPush, needsWa } = entry;
            const amount = Math.round(Number(bill.Amount || bill.NET_AMOUNT || 0));
            const billNo = String(bill.BillNumber || bill.CM_NO || 'N/A').trim();
            const qty = Number(bill.TotalQty) || (Array.isArray(bill.Items) ? bill.Items.reduce((s, it) => s + (Number(it.Quantity) || 1), 0) : 1);

            // Payment Mode
            let pay = 'Cash';
            if (bill.UpiAmount > 0 && bill.CashAmount === 0 && bill.CardAmount === 0) pay = 'UPI';
            else if (bill.CardAmount > 0 && bill.CashAmount === 0 && bill.UpiAmount === 0) pay = 'Card';
            else if ((bill.CashAmount > 0 && (bill.UpiAmount > 0 || bill.CardAmount > 0)) || (bill.UpiAmount > 0 && bill.CardAmount > 0)) pay = 'Split';
            else if (bill.UpiAmount > 0) pay = 'UPI';
            else if (bill.CardAmount > 0) pay = 'Card';
            else if (bill.CashAmount > 0) pay = 'Cash';
            else if (String(bill.PaymentMode || '').toUpperCase().includes('UPI')) pay = 'UPI';
            else if (String(bill.PaymentMode || '').toUpperCase().includes('CARD')) pay = 'Card';
            else pay = bill.PaymentMode || 'Cash';

            // Staff & Customer
            const staff = (bill.Salesperson && bill.Salesperson !== 'Staff')
                ? bill.Salesperson
                : (bill.Items && bill.Items[0]?.Salesperson && bill.Items[0]?.Salesperson !== 'Staff' ? bill.Items[0].Salesperson : 'Staff');
            const custName = (bill.CustomerName || bill.FirstName || '').trim();
            const custPhone = (bill.Phone || '').trim();
            let custDisplay = 'Walk-in';
            if (custName && custPhone) custDisplay = `${custName} (${custPhone})`;
            else if (custName) custDisplay = custName;
            else if (custPhone) custDisplay = custPhone;

            const discountAmt = Math.round(Number(bill.DiscountAmount || 0));
            const grossAmt = Math.round(Number(bill.GrossAmount || (amount + discountAmt)));
            const discountPct = Number(bill.DiscountPercent) || (grossAmt > 0 ? Math.round((discountAmt / grossAmt) * 100) : 0);

            // Item names summary
            let itemSummary = '';
            if (Array.isArray(bill.Items) && bill.Items.length > 0) {
                const rawNames = bill.Items.map(it => {
                    const name = String(it.ArticleName || it.Category || 'Item').trim();
                    return name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
                });
                const uniqueNames = [...new Set(rawNames)];
                if (uniqueNames.length <= 3) {
                    itemSummary = uniqueNames.join(', ');
                } else {
                    itemSummary = `${uniqueNames.slice(0, 2).join(', ')} +${uniqueNames.length - 2} more`;
                }
            } else {
                itemSummary = `${qty} items`;
            }

            // Payment & Financial line
            let paySummary = `Pay: ${pay} | Gross: ₹${grossAmt.toLocaleString('en-IN')}`;
            if (discountAmt > 0) {
                paySummary += ` | Disc: ₹${discountAmt.toLocaleString('en-IN')} (${discountPct}% OFF)`;
            } else {
                paySummary += ` (No Disc)`;
            }

            // Categorize Alert with Bill Amount and Customer on Priority:
            // 1. Regular New Sale
            // 2. Exchange
            // 3. Heavy Discount Warning (Fraud / Revenue Leakage Prevention)
            // 4. VIP Mega Sale Alert (High Value Purchase)
            const isExchange = Array.isArray(bill.Items) && bill.Items.some(it => (Number(it.Quantity) || 1) < 0);

            let alertType = 'sale';
            // Status bar priority: Amount front-and-center, followed by Customer Name & Number
            let title = `🧾 ₹${amount.toLocaleString('en-IN')} — ${custDisplay}`;
            let body = `👤 Customer: ${custDisplay} • Bill #${billNo}\n💳 Pay: ${pay} • Staff: ${staff} • 🛍️ ${qty} Items: ${itemSummary}`;
            let tag = `cobb-sale-${billNo}`;

            if (isExchange) {
                alertType = 'exchange';
                title = `🔄 ₹${amount.toLocaleString('en-IN')} Exchange — ${custDisplay}`;
                body = `👤 Customer: ${custDisplay} • Bill #${billNo}\n🔄 Diff Collected: ₹${amount.toLocaleString('en-IN')} • Pay: ${pay} • Staff: ${staff}`;
                tag = `cobb-exchange-${billNo}`;
            } else if ((discountPct >= 35 && discountAmt >= 1000) || discountAmt >= 2500) {
                alertType = 'heavy_discount';
                title = `⚠️ ₹${amount.toLocaleString('en-IN')} (${discountPct}% OFF) — ${custDisplay}`;
                body = `👤 Customer: ${custDisplay} • Bill #${billNo}\n⚠️ Staff ${staff} gave ₹${discountAmt.toLocaleString('en-IN')} (${discountPct}%) discount! • Pay: ${pay}`;
                tag = `cobb-discount-${billNo}`;
            } else if (amount >= 10000) {
                alertType = 'big_ticket_sale';
                title = `💎 ₹${amount.toLocaleString('en-IN')} VIP SALE — ${custDisplay}`;
                body = `👤 Customer: ${custDisplay} • Bill #${billNo} (VIP)\n💳 Pay: ${pay} • Staff: ${staff} • 🛍️ ${qty} Items: ${itemSummary} • Disc: ₹${discountAmt.toLocaleString('en-IN')}`;
                tag = `cobb-vip-${billNo}`;
            }

            const clickUrl = `/?tab=livebills&bill=${encodeURIComponent(billNo)}`;

            const notificationPayload = {
                billId: String(bill.BillId || billNo),
                billNumber: billNo,
                type: alertType,
                amount,
                grossAmount: grossAmt,
                discountAmount: discountAmt,
                discountPercent: discountPct,
                qty,
                paymentMode: pay,
                salesperson: staff,
                customer: custDisplay,
                customerName: custName,
                customerPhone: custPhone,
                title,
                body,
                url: clickUrl,
                timestamp: FieldValue.serverTimestamp(),
                createdAt: Date.now()
            };

            if (needsPush) {
                knownBillIds.add(id);
                // 1. Write to Firestore checkout_notifications (triggers real-time onSnapshot in cobb-ui)
                await writeCheckoutNotification(id, notificationPayload);
                console.log(`[SYNC AGENT] 📢 New Checkout Alert written to Firestore [${alertType}]: ${title}`);

                // 1b. Immediately resolve billed pending tags, auto-clear IBT items & push operational dashboard metrics to Firestore
                axios.post(`${LOCAL_API}/api/pending-tags/sync-pos`, {}, { timeout: 8000 }).catch(() => {});
                reconcileIbtWithLocalPos().catch(() => {});
                syncEndpointList(operationalEndpoints, 'Checkout Instant Sync').catch(() => {});

                // 2. Dispatch FCM Web Push to registered devices
                if (messaging && fcmTokens.length > 0) {
                    const rawTokens = fcmTokens.map(t => t.token);
                    try {
                        const pushRes = await messaging.sendEachForMulticast({
                            tokens: rawTokens,
                            notification: {
                                title: title,
                                body: body
                            },
                            data: {
                                type: alertType,
                                title: title,
                                body: body,
                                billNumber: billNo,
                                billId: String(bill.BillId || ''),
                                amount: String(amount),
                                customer: custDisplay,
                                customerName: custName,
                                customerPhone: custPhone,
                                discountAmount: String(discountAmt),
                                discountPercent: String(discountPct),
                                url: clickUrl
                            },
                            webpush: {
                                headers: {
                                    Urgency: 'high'
                                },
                                fcmOptions: {
                                    link: clickUrl
                                },
                                notification: {
                                    title: title,
                                    body: body,
                                    icon: '/ors-logo.png',
                                    badge: '/ors-logo.png',
                                    tag: tag,
                                    requireInteraction: 'true'
                                }
                            }
                        });

                        console.log(`[SYNC AGENT] 📲 FCM Push sent to ${rawTokens.length} devices (Success: ${pushRes.successCount}, Fail: ${pushRes.failureCount})`);

                        // Clean up unregistered tokens
                        if (pushRes.failureCount > 0) {
                            pushRes.responses.forEach(async (resp, idx) => {
                                if (!resp.success) {
                                    const errCode = resp.error?.code;
                                    if (errCode === 'messaging/registration-token-not-registered' || errCode === 'messaging/invalid-argument') {
                                        const staleId = fcmTokens[idx].id;
                                        try {
                                            await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").doc(staleId).delete();
                                            console.log(`[SYNC AGENT] 🧹 Removed stale FCM token: ${staleId}`);
                                        } catch (e) {}
                                    }
                                }
                            });
                        }
                    } catch (pushErr) {
                        console.error("[SYNC AGENT] FCM multicast error:", pushErr.message);
                    }
                }
            }

            if (!needsWa) continue;

            // 3. Format detailed Purchased Articles list with BARCODE numbers
            let purchasedArticlesText = '';
            if (Array.isArray(bill.Items) && bill.Items.length > 0) {
                const maxDisplay = 6;
                const lines = [];
                const displayItems = bill.Items.slice(0, maxDisplay);
                displayItems.forEach(it => {
                    const name = String(it.ArticleName || it.ItemName || it.Category || 'Garment').trim();
                    const barcode = String(it.Barcode || it.PRODUCT_CODE || it.product_Code || it.ProductCode || it.SKU || it.ArticleNo || 'N/A').trim();
                    const size = String(it.Size || it.size || '-').trim();
                    const color = String(it.Color || it.color || '-').trim();
                    const itemNet = Math.round(Number(it.NetPrice || it.Price || it.NET || 0));
                    const itemQty = Number(it.Quantity) || 1;
                    const qtyPart = itemQty > 1 ? ` × ${itemQty}` : '';
                    
                    lines.push(
                        `• *${name}* (${barcode})\n` +
                        `  └ Size: ${size} | Color: ${color} — ₹${itemNet.toLocaleString('en-IN')}${qtyPart}`
                    );
                });
                if (bill.Items.length > maxDisplay) {
                    lines.push(`  _...and ${bill.Items.length - maxDisplay} more item(s)_`);
                }
                purchasedArticlesText = lines.join('\n');
            } else {
                purchasedArticlesText = `• *Assorted Garments* (${qty} pcs) — ₹${amount.toLocaleString('en-IN')}`;
            }

            // Payment Mode details (including split breakdown)
            let payDetail = pay;
            if (bill.CashAmount > 0 && bill.UpiAmount > 0) {
                payDetail = `Split (💵 Cash: ₹${Math.round(bill.CashAmount).toLocaleString('en-IN')} | 📱 UPI: ₹${Math.round(bill.UpiAmount).toLocaleString('en-IN')})`;
            } else if (bill.CashAmount > 0 && bill.CardAmount > 0) {
                payDetail = `Split (💵 Cash: ₹${Math.round(bill.CashAmount).toLocaleString('en-IN')} | 💳 Card: ₹${Math.round(bill.CardAmount).toLocaleString('en-IN')})`;
            } else if (pay === 'UPI' || bill.UpiAmount > 0) {
                payDetail = `📱 UPI (Paytm QR)`;
            } else if (pay === 'Card' || bill.CardAmount > 0) {
                payDetail = `💳 Debit / Credit Card`;
            } else if (pay === 'Cash' || bill.CashAmount > 0) {
                payDetail = `💵 Cash In Drawer`;
            }

            // Fetch running store total for today
            let todayTillLine = '';
            try {
                const ovRes = await axios.get(`${LOCAL_API}/api/sales/overview`, { timeout: 3000 });
                if (ovRes.data && ovRes.data.today) {
                    await writeStoreDoc({
                        currentRevenue: ovRes.data.today.TotalSales || 0,
                        previousRevenue: ovRes.data.yesterday?.TotalSales || 0,
                        walkins: ovRes.data.today.BillCount || 0,
                        lastUpdated: FieldValue.serverTimestamp()
                    }, true);
                }
                const todayData = ovRes.data?.today;
                if (todayData && (todayData.TotalSales > 0 || todayData.BillCount > 0)) {
                    todayTillLine = `📈 *Today's Till Total:* ₹${Math.round(todayData.TotalSales).toLocaleString('en-IN')} (across ${todayData.BillCount} bill${todayData.BillCount > 1 ? 's' : ''})\n`;
                }
            } catch (ovErr) {}

            const dateStrFormatted = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
            const timeStrFormatted = `${formatTimeAMPM(new Date())} (${dateStrFormatted})`;

            let discountLine = `🏷️ *Discounts Given:* -₹${discountAmt.toLocaleString('en-IN')} (${discountPct}% OFF${discountPct >= 50 ? ' • Promo' : ''})`;
            if (discountAmt === 0) {
                discountLine = `🏷️ *Discounts Given:* ₹0 (Full Price Sale)`;
            }

            // Customer display with mobile
            let custDetailDisplay = custDisplay;
            if (custName && custPhone) {
                custDetailDisplay = `${custName} (📱 ${custPhone})`;
            } else if (custPhone) {
                custDetailDisplay = `📱 ${custPhone}`;
            }

            // Assemble WhatsApp checkout alert for owners — Amount and Customer Name & Number on Priority
            let waCheckoutText = '';
            if (isExchange) {
                waCheckoutText = 
                    `🔄 *PRODUCT EXCHANGE: ₹${amount.toLocaleString('en-IN')}*\n` +
                    `👤 *Customer:* *${custName || 'Walk-in'}* ${custPhone ? `(📱 *${custPhone}*)` : ''}\n` +
                    `──────────────────────\n` +
                    `💰 *Settlement Amount:* *₹${amount.toLocaleString('en-IN')}*\n` +
                    `👤 *Customer Name:* *${custName || 'Walk-in'}*\n` +
                    `📱 *Customer Mobile:* *${custPhone || 'N/A'}*\n` +
                    `🔢 *Bill No:* #${billNo}\n` +
                    `💳 *Payment Mode:* ${payDetail}\n` +
                    `👔 *Salesperson:* ${staff}\n` +
                    `🕒 *Time:* ${timeStrFormatted}\n` +
                    `──────────────────────\n` +
                    `📦 *EXCHANGE DETAILS (${qty} item${qty > 1 ? 's' : ''}):*\n` +
                    `${purchasedArticlesText}\n\n` +
                    `──────────────────────\n` +
                    (todayTillLine ? `${todayTillLine}` : '') +
                    `👉 *View Live Bill:* ${PHONE_LINK_URL}/?tab=livebills`;
            } else {
                waCheckoutText = 
                    `🧾 *NEW SALE: ₹${amount.toLocaleString('en-IN')}*\n` +
                    `👤 *Customer:* *${custName || 'Walk-in'}* ${custPhone ? `(📱 *${custPhone}*)` : ''}\n` +
                    `──────────────────────\n` +
                    `💰 *Bill Amount:* *₹${amount.toLocaleString('en-IN')}*\n` +
                    `👤 *Customer Name:* *${custName || 'Walk-in'}*\n` +
                    `📱 *Customer Mobile:* *${custPhone || 'N/A'}*\n` +
                    `🔢 *Bill No:* #${billNo}\n` +
                    `💳 *Payment Mode:* ${payDetail}\n` +
                    `👔 *Salesperson:* ${staff}\n` +
                    `🕒 *Time:* ${timeStrFormatted}\n` +
                    `──────────────────────\n` +
                    `💰 *Gross MRP Total:* ₹${grossAmt.toLocaleString('en-IN')}\n` +
                    `${discountLine}\n` +
                    `📦 *PURCHASED ARTICLES (${qty} item${qty > 1 ? 's' : ''}):*\n` +
                    `${purchasedArticlesText}\n\n` +
                    `──────────────────────\n` +
                    (todayTillLine ? `${todayTillLine}` : '') +
                    `👉 *View Live Bill:* ${PHONE_LINK_URL}/?tab=livebills`;
            }

            const waDelivered = await sendWhatsAppToOwners(
                waCheckoutText,
                `Checkout #${billNo}`,
                null,
                `owner-bill-${id}`
            );
            if (waDelivered) {
                markOwnerAlertSent(id);
            }
        }
    } catch (err) {
        appendOwnerAlertLog(`Checkout poll note: ${err.message}`);
    } finally {
        isCheckoutPollRunning = false;
    }
}

// --- FAST REAL-TIME CANCELLED / VOID BILL ALERTS (FRAUD PREVENTION) ---
const knownCancelledBillIds = new Set();
let isFirstCancelledBillsRun = true;
let isCancelledPollRunning = false;

async function checkAndDispatchCancelledBillAlerts() {
    if (!db || isCancelledPollRunning) return;
    isCancelledPollRunning = true;
    try {
        const response = await axios.get(`${LOCAL_API}/api/sales/cancelled?limit=10`, { timeout: 10000 });
        const cancelledBills = Array.isArray(response.data) ? response.data : [];
        if (isFirstCancelledBillsRun) {
            isFirstCancelledBillsRun = false;
            const todayKey = getLocalDateKey();
            cancelledBills.forEach(b => {
                const id = String(b.BillId || b.BillNumber).trim();
                if (!id) return;
                knownCancelledBillIds.add(id);
                const billDateStr = b.BillDate ? String(b.BillDate).slice(0, 10) : '';
                if (!billDateStr || billDateStr < todayKey) {
                    markOwnerAlertSent(`cancelled:${id}`);
                }
            });
        }

        if (cancelledBills.length === 0) return;

        const pendingCancelled = [];
        for (let i = cancelledBills.length - 1; i >= 0; i--) {
            const b = cancelledBills[i];
            const id = String(b.BillId || b.BillNumber).trim();
            if (!id) continue;
            const needsPush = !knownCancelledBillIds.has(id);
            const waKey = `cancelled:${id}`;
            const needsWa = !sentOwnerWaIds.has(waKey);
            if (needsPush || needsWa) {
                pendingCancelled.push({ bill: b, id, waKey, needsPush, needsWa });
            }
        }

        if (pendingCancelled.length === 0) return;

        const hasNewPush = pendingCancelled.some(p => p.needsPush);
        let fcmTokens = [];
        if (hasNewPush) {
            try {
                const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get();
                tokenSnap.forEach(docSnap => {
                    const tok = docSnap.data()?.token || docSnap.id;
                    if (tok && typeof tok === 'string' && tok.length > 20) {
                        fcmTokens.push({ id: docSnap.id, token: tok });
                    }
                });
            } catch (e) {}
        }

        for (const entry of pendingCancelled) {
            const { bill, id, waKey, needsPush, needsWa } = entry;
            const amount = Math.round(Number(bill.Amount || bill.NET_AMOUNT || 0));
            const billNo = String(bill.BillNumber || bill.CM_NO || 'N/A').trim();
            const staff = bill.Salesperson || 'Counter Staff';
            const cust = bill.CustomerName && bill.CustomerName.trim() ? bill.CustomerName.trim() : (bill.Phone ? `Cust (${bill.Phone})` : 'Walk-in');

            if (needsPush) {
                knownCancelledBillIds.add(id);
                const title = `🚫 ₹${amount.toLocaleString('en-IN')} CANCELLED — ${cust}`;
                const body = `👤 Customer: ${cust} • Bill #${billNo}\n⚠️ Warning: Bill #${billNo} worth ₹${amount.toLocaleString('en-IN')} was cancelled at POS counter by ${staff}!`;
                const alertId = `cancelled_${bill.BillId || billNo}_${Date.now()}`;

                const payload = {
                    billId: alertId,
                    billNumber: billNo,
                    type: 'cancelled_bill',
                    amount,
                    salesperson: staff,
                    customer: cust,
                    title,
                    body,
                    url: '/?tab=livebills',
                    createdAt: Date.now(),
                    timestamp: FieldValue.serverTimestamp()
                };

                await writeCheckoutNotification(alertId, payload);
                console.log(`[SYNC AGENT] 📢 Cancelled Bill Alert written to Firestore: ${title}`);

                if (messaging && fcmTokens.length > 0) {
                    const rawTokens = fcmTokens.map(t => t.token);
                    await messaging.sendEachForMulticast({
                        tokens: rawTokens,
                        notification: { title, body },
                        data: {
                            type: 'cancelled_bill',
                            title,
                            body,
                            billNumber: billNo,
                            amount: String(amount),
                            customer: cust,
                            url: '/?tab=livebills'
                        },
                        webpush: {
                            fcmOptions: { link: '/?tab=livebills' },
                            notification: {
                                title,
                                body,
                                icon: '/ors-logo.png',
                                badge: '/ors-logo.png',
                                tag: `cobb-cancelled-${billNo}`
                            }
                        }
                    }).catch(e => console.warn('[SYNC AGENT] Cancelled bill FCM push notice:', e.message));
                }
            }

            if (!needsWa) continue;

            // Dispatch WhatsApp cancelled bill alert to Branch Group / owners — Amount and Customer on Priority
            const waCancelledText = 
                `🚫 *CANCELLED BILL: ₹${amount.toLocaleString('en-IN')}*\n` +
                `👤 *Customer:* *${cust}*\n` +
                `──────────────────────\n` +
                `💰 *Cancelled Amount:* *₹${amount.toLocaleString('en-IN')}*\n` +
                `👤 *Customer:* *${cust}*\n` +
                `🔢 *Bill No:* #${billNo}\n` +
                `👔 *Salesperson:* ${staff}\n` +
                `🕒 *Time:* ${formatTimeAMPM(new Date())}\n` +
                `──────────────────────\n` +
                `⚠️ _Alert: Bill #${billNo} worth ₹${amount.toLocaleString('en-IN')} was cancelled at POS counter._`;

            const waDelivered = await sendWhatsAppToOwners(
                waCancelledText,
                `Cancelled #${billNo}`,
                null,
                `owner-cancelled-${id}`
            );
            if (waDelivered) {
                markOwnerAlertSent(waKey);
            }
        }
    } catch (err) {
        appendOwnerAlertLog(`Cancelled bill poll note: ${err.message}`);
    } finally {
        isCancelledPollRunning = false;
    }
}

// --- AUTOMATED EOD (END OF DAY) STORE DIGEST DISPATCHER ---
let lastDispatchedEodDate = '';

async function dispatchEodDigestAlert(isScheduled = false) {
    // Automated EOD digest disabled per user request
    if (isScheduled) {
        console.log('[SYNC AGENT] Automated EOD digest is disabled.');
        return;
    }
    if (!db) return;
    const todayStr = new Date().toISOString().split('T')[0];
    if (lastDispatchedEodDate === todayStr) {
        return; // Don't send duplicate on same day
    }

    try {
        const response = await axios.get(`${LOCAL_API}/api/reports/eod-summary`, { timeout: 15000 });
        const report = response.data;
        if (!report || !report.summary) return;

        const { grossSales, billCount, cash, upi, card, netExpectedDrawerCash, topCategory } = report.summary;
        const now = new Date();
        const timeStr = formatTimeAMPM(now);
        const dateStr = formatDateString(now);

        const title = `📊 Daily Store Closing Digest: ₹${Number(grossSales || 0).toLocaleString('en-IN')}`;
        const body = `Total: ₹${Number(grossSales || 0).toLocaleString('en-IN')} (${billCount} Bills) • Cash: ₹${Number(cash || 0).toLocaleString('en-IN')} • Drawer: ₹${Number(netExpectedDrawerCash || 0).toLocaleString('en-IN')} • UPI: ₹${Number(upi || 0).toLocaleString('en-IN')} • Top: ${topCategory || 'Apparel'}`;
        const alertId = `eod_${todayStr}_${Date.now()}`;

        const payload = {
            billId: alertId,
            type: 'eod_summary',
            title,
            body,
            summary: report.summary,
            text: report.text,
            date: dateStr,
            time: timeStr,
            url: '/?tab=dashboard&view=eod',
            createdAt: Date.now(),
            timestamp: FieldValue.serverTimestamp()
        };

        // 1. Save detailed report doc
        await writeStoreDataDoc("reports_eod-summary", {
            ...report,
            lastDispatchedAt: FieldValue.serverTimestamp(),
            lastDispatchedDate: todayStr
        }, true);

        await writeStoreDataDoc("eod_summary", {
            ...report,
            lastDispatchedAt: FieldValue.serverTimestamp(),
            lastDispatchedDate: todayStr
        }, true);

        // 2. Add notification toast for connected phones
        await writeCheckoutNotification(alertId, payload);
        console.log(`[SYNC AGENT] 📢 Automated EOD Digest written to Firestore: ${title}`);
        lastDispatchedEodDate = todayStr;

        // 3. Dispatch automated WhatsApp to Store Owners directly
        try {
            await sendWhatsAppToOwners(report.text, 'EOD_CLOSING');
            console.log(`[SYNC AGENT] 📲 WhatsApp EOD Closing Digest dispatched to all store owners.`);
        } catch (waErr) {
            console.warn(`[SYNC AGENT] WhatsApp EOD dispatch warning: ${waErr.message}`);
        }

        // 3. Dispatch native FCM push notification to registered phones
        if (messaging) {
            const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get().catch(() => null);
            if (tokenSnap && !tokenSnap.empty) {
                const rawTokens = tokenSnap.docs.map(d => d.data().token).filter(Boolean);
                if (rawTokens.length > 0) {
                    await messaging.sendEachForMulticast({
                        tokens: rawTokens,
                        notification: { title, body },
                        data: {
                            type: 'eod_summary',
                            title,
                            body,
                            url: '/?tab=dashboard&view=eod'
                        },
                        webpush: {
                            fcmOptions: { link: '/?tab=dashboard&view=eod' },
                            notification: {
                                title,
                                body,
                                icon: '/ors-logo.png',
                                badge: '/favicon.svg',
                                tag: `cobb-eod-${todayStr}`
                            }
                        }
                    }).catch(e => console.warn('[SYNC AGENT] EOD FCM push notice:', e.message));
                }
            }
        }
    } catch (err) {
        console.error('[SYNC AGENT] Failed to dispatch automated EOD digest:', err.message);
    }
}

// Format 12-hour time for alerts (e.g. 10:15 AM)
function formatTimeAMPM(d = new Date()) {
    try {
        return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
        return d.toTimeString().slice(0, 5);
    }
}

function formatDateString(d = new Date()) {
    try {
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
        return d.toISOString().split('T')[0];
    }
}

// --- SYSTEM ON / OFF ALERT DISPATCHER ---
async function dispatchSystemStatusAlert(status, reason = '') {
    if (!db) return;
    const now = new Date();
    const timeStr = formatTimeAMPM(now);
    const dateStr = formatDateString(now);
    const isOnline = status === 'online';

    const title = isOnline 
        ? `🟢 Store System Online | ${timeStr}`
        : `🔴 Store System Turned OFF | ${timeStr}`;
    const body = isOnline
        ? `${STORE_NAME} POS booted up on ${dateStr} at ${timeStr}. Store system is now active.`
        : `${STORE_NAME} POS shut down on ${dateStr} at ${timeStr}${reason ? ` (${reason})` : ''}. Store system is now closed.`;

    const alertId = `sys_${status}_${Date.now()}`;
    const payload = {
        type: 'system_status',
        status,
        reason,
        title,
        body,
        url: '/?tab=dashboard',
        createdAt: Date.now(),
        timestamp: FieldValue.serverTimestamp()
    };

    try {
        // 1. Update system_status doc for live status & watchdog on Phone Link
        await writeStoreDataDoc("system_status", {
            status,
            isOnline,
            lastHeartbeat: FieldValue.serverTimestamp(),
            lastSeenMillis: Date.now(),
            [isOnline ? 'lastBootTime' : 'lastShutdownTime']: FieldValue.serverTimestamp(),
            [isOnline ? 'lastBootTimeFormatted' : 'lastShutdownTimeFormatted']: `${dateStr}, ${timeStr}`,
            machineName: os.hostname(),
            platform: os.platform(),
            lastStatusChange: FieldValue.serverTimestamp()
        }, true);

        // 2. Add to checkout_notifications so connected phones immediately receive chime & toast
        await writeCheckoutNotification(alertId, payload);
        console.log(`[SYNC AGENT] 📢 System ${status.toUpperCase()} alert written to Firestore: ${title}`);

        // 3. Dispatch native FCM push notification to registered mobile devices
        if (messaging) {
            const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get().catch(() => null);
            if (tokenSnap && !tokenSnap.empty) {
                const rawTokens = tokenSnap.docs.map(d => d.data().token).filter(Boolean);
                if (rawTokens.length > 0) {
                    await messaging.sendEachForMulticast({
                        tokens: rawTokens,
                        notification: { title, body },
                        data: {
                            type: 'system_status',
                            status,
                            title,
                            body,
                            url: '/?tab=dashboard'
                        },
                        webpush: {
                            headers: {
                                Urgency: 'high'
                            },
                            fcmOptions: { link: '/?tab=dashboard' },
                            notification: {
                                title,
                                body,
                                icon: '/ors-logo.png',
                                badge: '/ors-logo.png',
                                tag: 'cobb-system-status',
                                requireInteraction: 'true'
                            }
                        }
                    }).catch(e => console.warn('[SYNC AGENT] System alert FCM push notice:', e.message));
                }
            }
        }

        // 4. Dispatch WhatsApp system status message to all 4 store owners
        const waStatusText = isOnline
            ? `🟢 *STORE POS IS ONLINE* — *${STORE_NAME}*\n──────────────────────\n🖥️ POS Counter Computer powered ON at ${timeStr} (${dateStr}).\n⚡ Billing counter & sync agent are active and ready.`
            : `🔴 *STORE POS SHUT DOWN* — *${STORE_NAME}*\n──────────────────────\n🕒 POS Counter Computer shut down at ${timeStr} (${dateStr})${reason ? ` [${reason}]` : ''}.\nStore system is now closed.`;

        sendWhatsAppToOwners(waStatusText, `System ${status.toUpperCase()}`).catch(() => {});

        // 5. If system is shutting down, trigger EOD Closing Digest automatically
        if (status === 'offline') {
            // EOD Digest disabled per user request
        }
    } catch (err) {
        console.error(`[SYNC AGENT] Error dispatching system ${status} alert:`, err.message);
    }
}

// Real-time listener for manual Force Sync triggers from Desktop or Phone Link
let isForceSyncRunning = false;
async function runFullForceSync(source = 'Dashboard') {
    if (isForceSyncRunning) {
        console.log(`[SYNC AGENT] Force Sync already in progress (ignoring duplicate ${source}).`);
        return;
    }
    isForceSyncRunning = true;
    const t0 = Date.now();
    console.log(`[SYNC AGENT] ⚡ Force Sync triggered from ${source}! Syncing whole app (all 3 tiers)...`);
    try {
        await syncEndpointList(operationalEndpoints, 'Force Sync Operational');
        await syncEndpointList(standardEndpoints, 'Force Sync Standard');
        await syncEndpointList(deepAnalyticsEndpoints, 'Force Sync Deep Analytics');
        console.log(`[SYNC AGENT] ✅ Force Sync completed in ${((Date.now() - t0) / 1000).toFixed(1)}s (all tiers).`);
    } catch (err) {
        console.warn('[SYNC AGENT] Force Sync notice:', err.message);
    } finally {
        isForceSyncRunning = false;
    }
}

function listenForForceSyncTriggers() {
    if (!db) return;
    let isSeeded = false;
    let lastHandledTrigger = 0;

    console.log("[SYNC AGENT] 👂 Listening for manual Force Sync triggers from Dashboard/Phone Link...");

    for (const sid of TARGET_STORE_IDS) {
        db.collection("stores").doc(sid).collection("data").doc("sync_trigger")
            .onSnapshot(async (snapshot) => {
                if (!snapshot || !snapshot.exists) return;
                if (!isSeeded) {
                    isSeeded = true;
                    return; // Ignore initial snapshot on startup
                }
                const data = snapshot.data();
                if (!data || !data.triggeredAt) return;
                const trigMs = new Date(data.triggeredAt).getTime();
                if (trigMs <= lastHandledTrigger) return;
                if (Date.now() - trigMs > 30000) return; // Ignore stale triggers older than 30s

                lastHandledTrigger = trigMs;
                await runFullForceSync(data.source || `Firestore:${sid}`);
            }, (err) => {
                console.warn(`[SYNC AGENT] sync_trigger listener warning (${sid}):`, err.message);
            });
    }
}

// Real-time listener for UI-triggered test alerts written to Firestore
function listenForTestAlertsAndDispatchFcm() {
    if (!db || !messaging) return;

    let isSeeded = false;
    const seenTestIds = new Set();

    console.log("[SYNC AGENT] 👂 Listening for UI test alerts to dispatch phone push notifications...");

    db.collection("stores").doc(STORE_ID).collection("checkout_notifications")
        .orderBy("createdAt", "desc")
        .limit(10)
        .onSnapshot((snapshot) => {
            if (!isSeeded) {
                // Seed existing records so previous tests are not re-sent on process restart
                snapshot.forEach(docSnap => seenTestIds.add(docSnap.id));
                isSeeded = true;
                return;
            }

            snapshot.docChanges().forEach(async (change) => {
                if (change.type === 'added') {
                    const docSnap = change.doc;
                    const testId = docSnap.id;
                    if (seenTestIds.has(testId)) return;
                    seenTestIds.add(testId);

                    const data = docSnap.data();
                    if (!data || !data.isTest || data.fcmDispatched) return;

                    console.log(`[SYNC AGENT] 🧪 Remote UI Test Alert detected (${testId}): "${data.title}". Dispatching alerts...`);

                    try {
                        const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get();
                        const rawTokens = tokenSnap.empty ? [] : tokenSnap.docs.map(d => d.data()?.token).filter(Boolean);

                        const title = data.title || '🧾 Test Sale Alert';
                        const body = data.body || 'A new test sale has been recorded.';
                        const url = data.url || '/?tab=livebills';

                        if (rawTokens.length > 0) {
                            const pushRes = await messaging.sendEachForMulticast({
                                tokens: rawTokens,
                                notification: {
                                    title,
                                    body
                                },
                                data: {
                                    type: data.type || 'sale',
                                    title,
                                    body,
                                    url,
                                    billNumber: String(data.billNumber || testId)
                                },
                                webpush: {
                                    headers: {
                                        Urgency: 'high'
                                    },
                                    fcmOptions: { link: url },
                                    notification: {
                                        title,
                                        body,
                                        icon: '/ors-logo.png',
                                        badge: '/ors-logo.png',
                                        tag: `cobb-test-${testId}`,
                                        requireInteraction: 'true'
                                    }
                                }
                            });
                            console.log(`[SYNC AGENT] 📲 FCM Test Alert dispatched: ${pushRes.successCount} succeeded, ${pushRes.failureCount} failed.`);
                        }

                        // Also dispatch test to WhatsApp if requested (or to test number)
                        const testPhone = data.testPhone || '8708788707';
                        const waTestMsg = `🔔 *${STORE_NAME} POS Alert Test*\n──────────────────────\n📌 *Title:* ${title}\n💬 *Details:* ${body}\n🔗 *Link:* ${PHONE_LINK_URL}${url}\n🕒 *Time:* ${formatTimeAMPM(new Date())}`;
                        sendWhatsAppToOwners(waTestMsg, 'TEST', [testPhone]).catch(() => {});

                        await docSnap.ref.update({ fcmDispatched: true }).catch(() => {});
                    } catch (err) {
                        console.error('[SYNC AGENT] Error dispatching test alert FCM:', err.message);
                    }
                }
            });
        }, (err) => {
            console.warn('[SYNC AGENT] Test alerts listener notice:', err.message);
        });
}

// Real-time listener for Staff Names & Target changes from Phone Link

// Real-time listener for Store Config, Expenses, Targets & Promos from Phone Link
function listenForStoreConfigChanges() {
    if (!db) return;
    console.log("[SYNC AGENT] 👂 Listening for Store Config, Expense & Target updates from Phone Link...");

    for (const sid of TARGET_STORE_IDS) {
        db.collection("stores").doc(sid).collection("data").doc("store_config")
            .onSnapshot(async (snapshot) => {
            if (!snapshot.exists) return;
            const cloudData = snapshot.data();
            if (!cloudData) return;

            const configPath = path.join(__dirname, 'store_config.json');
            let localConfig = {};
            try {
                if (fs.existsSync(configPath)) {
                    localConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
                }
            } catch (e) {}

            let hasChanges = false;

            if (cloudData.operatingExpenses && typeof cloudData.operatingExpenses === 'object') {
                const ce = cloudData.operatingExpenses;
                const le = localConfig.operatingExpenses || {};
                if (
                    ce.rent !== le.rent ||
                    ce.electricity !== le.electricity ||
                    ce.miscExpenses !== le.miscExpenses ||
                    ce.franchiseRoyalty !== le.franchiseRoyalty ||
                    ce.dailyTargetSales !== le.dailyTargetSales ||
                    ce.monthlyTargetSales !== le.monthlyTargetSales ||
                    ce.targetMarginPct !== le.targetMarginPct ||
                    ce.dailyExpense !== le.dailyExpense ||
                    ce.staffSalaries !== le.staffSalaries ||
                    JSON.stringify(ce.salesmanSalaries) !== JSON.stringify(le.salesmanSalaries)
                ) {
                    localConfig.operatingExpenses = { ...le, ...ce };
                    hasChanges = true;
                }
            }

            if (cloudData.storeProfile && typeof cloudData.storeProfile === 'object') {
                const cp = cloudData.storeProfile;
                const lp = localConfig.storeProfile || {};
                if (
                    cp.storeName !== lp.storeName ||
                    cp.branch !== lp.branch ||
                    (cp.ownerGroupId || '') !== (lp.ownerGroupId || '') ||
                    (cp.ownerGroupName || '') !== (lp.ownerGroupName || '') ||
                    JSON.stringify(cp.ownerPhones) !== JSON.stringify(lp.ownerPhones)
                ) {
                    localConfig.storeProfile = { ...lp, ...cp };
                    hasChanges = true;
                }
            }

            if (cloudData.promotions && JSON.stringify(cloudData.promotions) !== JSON.stringify(localConfig.promotions)) {
                localConfig.promotions = cloudData.promotions;
                hasChanges = true;
            }

            if (hasChanges) {
                localConfig.lastUpdated = new Date().toISOString();
                try {
                    fs.writeFileSync(configPath, JSON.stringify(localConfig, null, 2), 'utf8');
                    console.log('[SYNC AGENT] 💾 Successfully merged Phone Link store config updates into store_config.json');
                } catch (e) {
                    console.error('[SYNC AGENT] Error saving store_config.json:', e.message);
                }
            }
        }, (err) => {
            console.warn(`[SYNC AGENT] Store config listener notice (${sid}):`, err.message);
        });
    }
}

function listenForStaffConfigChanges() {
    if (!db) return;
    console.log("[SYNC AGENT] 👂 Listening for Staff Name updates from Phone Link...");

    for (const sid of TARGET_STORE_IDS) {
        db.collection("stores").doc(sid).collection("data").doc("staff_config")
            .onSnapshot(async (snapshot) => {
            if (!snapshot.exists) return;
            const cloudData = snapshot.data();
            if (!cloudData) return;

            const cloudOverrides = cloudData.staffOverrides || (cloudData.staff && cloudData.staff.staffOverrides);
            if (!cloudOverrides || typeof cloudOverrides !== 'object') return;

            const configPath = path.join(__dirname, 'staff_config.json');
            let localConfig = {};
            try {
                if (fs.existsSync(configPath)) {
                    localConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
                }
            } catch (e) {}

            const localOverrides = localConfig.staffOverrides || {};
            let hasChanges = false;

            for (const [code, override] of Object.entries(cloudOverrides)) {
                if (!override || !override.name) continue;
                const cleanCode = String(code).trim();
                const cleanName = String(override.name).trim();
                const cleanTarget = Number(override.target) || 400000;

                const existing = localOverrides[cleanCode];
                if (!existing || existing.name !== cleanName || existing.target !== cleanTarget) {
                    hasChanges = true;
                    localOverrides[cleanCode] = {
                        name: cleanName,
                        target: cleanTarget
                    };

                    // Update SQL EMPLOYEE table
                    try {
                        const { sql } = require('./db');
                        if (sql) {
                            const escapedName = cleanName.replace(/'/g, "''");
                            await sql.query(`
                                IF EXISTS (SELECT 1 FROM EMPLOYEE WHERE RTRIM(emp_code) = '${cleanCode}')
                                    UPDATE EMPLOYEE SET emp_name = '${escapedName}' WHERE RTRIM(emp_code) = '${cleanCode}';
                                ELSE
                                    INSERT INTO EMPLOYEE (emp_code, emp_name) VALUES ('${cleanCode}', '${escapedName}');
                            `);
                            console.log(`[SYNC AGENT] 👤 Updated SQL EMPLOYEE record from cloud: ${cleanCode} -> ${cleanName}`);
                        }
                    } catch (sqlErr) {
                        console.warn('[SYNC AGENT] SQL EMPLOYEE update note:', sqlErr.message);
                    }
                }
            }

            if (hasChanges) {
                localConfig.staffOverrides = localOverrides;
                try {
                    fs.writeFileSync(configPath, JSON.stringify(localConfig, null, 2), 'utf8');
                    console.log('[SYNC AGENT] 💾 Successfully merged cloud staffOverrides into staff_config.json');

                    // Run sync script to rebuild bundle and sync back to cloud
                    const { exec } = require('child_process');
                    exec('node scripts/sync_staff_leaderboard.js', { cwd: __dirname }, (err) => {
                        if (err) console.warn('[SYNC AGENT] Staff re-sync notice:', err.message);
                        else console.log('[SYNC AGENT] 🔄 Staff Leaderboard re-synced with new salesman names.');
                    });
                } catch (e) {
                    console.error('[SYNC AGENT] Error saving updated staff_config.json:', e.message);
                }
            }
        }, (err) => {
            console.warn(`[SYNC AGENT] Staff config listener notice (${sid}):`, err.message);
        });
    }
}

// Periodic heartbeat pulse so Phone Link Watchdog can detect power cuts / crashes within 2 minutes
async function updateHeartbeat() {
    if (!db) return;
    try {
        await writeStoreDataDoc("system_status", {
            status: 'online',
            isOnline: true,
            lastHeartbeat: FieldValue.serverTimestamp(),
            lastSeenMillis: Date.now(),
            machineName: os.hostname()
        }, true);
    } catch (e) {
        // Silently skip if network blip
    }
}

// Graceful termination & shutdown handlers
const SHUTDOWN_SENTINEL_PATH = path.join(__dirname, '.shutdown_pending.json');
let isShuttingDown = false;

async function handleGracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[SYNC AGENT] Clean shutdown signal (${signal}) received. Dispatching System OFF alert...`);

    // STEP 1: Write sentinel file SYNCHRONOUSLY (0ms, survives even if process is killed 1ms later)
    // On next boot, checkAndDispatchPcBootAlert will read this and send the missed shutdown alert.
    try {
        const now = new Date();
        fs.writeFileSync(SHUTDOWN_SENTINEL_PATH, JSON.stringify({
            signal,
            shutdownAt: now.toISOString(),
            shutdownAtMs: Date.now(),
            timeStr: formatTimeAMPM(now),
            dateStr: formatDateString(now)
        }));
        console.log('[SYNC AGENT] ✅ Shutdown sentinel written (guaranteed delivery on next boot).');
    } catch (e) {
        console.warn('[SYNC AGENT] Could not write shutdown sentinel:', e.message);
    }

    // STEP 2: Attempt async Firestore/FCM write in parallel (best-effort — may be killed by OS)
    // Skip EOD digest on shutdown to save time for the critical status write
    try {
        const now = new Date();
        const timeStr = formatTimeAMPM(now);
        const dateStr = formatDateString(now);
        const isOnline = false;
        const title = `🔴 Store System Turned OFF | ${timeStr}`;
        const body = `${STORE_NAME} POS shut down on ${dateStr} at ${timeStr} (${signal}). Store system is now closed.`;
        const alertId = `sys_offline_${Date.now()}`;
        const payload = {
            type: 'system_status', status: 'offline', reason: signal,
            title, body, url: '/?tab=dashboard',
            createdAt: Date.now(), timestamp: FieldValue.serverTimestamp()
        };

        // Race: complete as much as possible within 4 seconds before process.exit
        await Promise.race([
            (async () => {
                if (db) {
                    await writeStoreDataDoc('system_status', {
                        status: 'offline', isOnline: false,
                        lastHeartbeat: FieldValue.serverTimestamp(),
                        lastSeenMillis: Date.now(),
                        lastShutdownTime: FieldValue.serverTimestamp(),
                        lastShutdownTimeFormatted: `${dateStr}, ${timeStr}`,
                        machineName: os.hostname(), platform: os.platform(),
                        lastStatusChange: FieldValue.serverTimestamp()
                    }, true);
                    await writeCheckoutNotification(alertId, payload);
                    console.log('[SYNC AGENT] ✅ Shutdown alert written to Firestore.');

                    // Dispatch FCM Push to phones before exiting
                    if (messaging) {
                        try {
                            const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get();
                            const rawTokens = tokenSnap.empty ? [] : tokenSnap.docs.map(d => d.data()?.token).filter(Boolean);
                            if (rawTokens.length > 0) {
                                await messaging.sendEachForMulticast({
                                    tokens: rawTokens,
                                    notification: { title, body },
                                    data: {
                                        type: 'system_status',
                                        status: 'offline',
                                        title,
                                        body,
                                        url: '/?tab=dashboard'
                                    },
                                    webpush: {
                                        headers: { Urgency: 'high' },
                                        fcmOptions: { link: '/?tab=dashboard' },
                                        notification: {
                                            title,
                                            body,
                                            icon: '/ors-logo.png',
                                            badge: '/ors-logo.png',
                                            tag: 'cobb-system-status',
                                            requireInteraction: 'true'
                                        }
                                    }
                                });
                                console.log('[SYNC AGENT] 📲 Shutdown FCM push sent to phones.');
                            }
                        } catch (fcmErr) {
                            console.warn('[SYNC AGENT] Shutdown FCM note:', fcmErr.message);
                        }
                    }

                    // Dispatch WhatsApp Shutdown Alert to all 4 store owners
                    const waShutdownText = 
                        `🔴 *STORE POS SHUT DOWN* — *${STORE_NAME}*\n` +
                        `──────────────────────\n` +
                        `🕒 POS Counter Computer shut down on ${dateStr} at ${timeStr} (${signal}).\n` +
                        `Store system is now closed.`;
                    // If shutdown is during closing hours (from 7:00 PM / 19:00 onwards) and EOD not yet sent today, dispatch it
                    const hour = now.getHours();
                    const minute = now.getMinutes();
                    const isClosingHours = (hour >= 19);
                    const sentFilePath = path.join(__dirname, 'sent_eod_date.txt');
                    let lastSentDate = '';
                    if (fs.existsSync(sentFilePath)) {
                        try { lastSentDate = fs.readFileSync(sentFilePath, 'utf8').trim(); } catch (e) {}
                    }

                    const tasks = [
                        sendWhatsAppToOwners(waShutdownText, 'Shutdown').catch(() => {})
                    ];
                    if (isClosingHours && lastSentDate !== dateStr) {
                        console.log(`[SYNC AGENT] Shutdown during store closing hours detected (${timeStr}). Auto-dispatching EOD Closing Digest...`);
                        tasks.push(
                            axios.post(`${LOCAL_API}/api/reports/eod-summary/send`, { date: dateStr }, { timeout: 4000 })
                                .then(() => console.log('[SYNC AGENT] EOD shutdown dispatch completed.'))
                                .catch(eodErr => console.warn('[SYNC AGENT] EOD shutdown dispatch note:', eodErr.message))
                        );
                    }
                    await Promise.allSettled(tasks);
                }
            })(),
            new Promise(resolve => setTimeout(resolve, 4000))
        ]);
    } catch (e) {
        console.warn('[SYNC AGENT] Shutdown Firestore write note (sentinel is the backup):', e.message);
    }

    process.exit(0);
}

['SIGINT', 'SIGTERM', 'SIGBREAK'].forEach(sig => {
    process.on(sig, () => handleGracefulShutdown(sig));
});
process.on('message', (msg) => {
    if (msg === 'shutdown') {
        handleGracefulShutdown('pm2:shutdown');
    } else if (msg && msg.type === 'force_sync') {
        runFullForceSync(msg.source || 'IPC');
    } else if (msg && msg.type === 'instant_sync') {
        const src = msg.source || 'IPC_MUTATION';
        syncEndpointList(operationalEndpoints, 'Operational Tier').catch(() => {});
        if (msg.includeStandard) {
            syncEndpointList(standardEndpoints, 'Standard Tier').catch(() => {});
        }
        console.log(`[SYNC AGENT] ⚡ Instant Auto-Sync triggered (${src})`);
    }
});

// Ultra-Fast Real-Time Showroom Sync Intervals (8 AM - 11 PM):
const OPERATIONAL_INTERVAL = 30 * 1000;          // 30 seconds (Sales, Live Bills, Hourly, Expenses, Khata)
const STANDARD_INTERVAL = 2 * 60 * 1000;         // 2 minutes (Pending Tags, Staff Leaderboard, Stock Health, Damages)
const DEEP_ANALYTICS_INTERVAL = 15 * 60 * 1000;  // 15 minutes (Inventory, Dead Stock, PnL, GST)

// Real-time alert & heartbeat intervals
const CHECKOUT_INTERVAL = 10 * 1000;             // 10 seconds for instant checkout alerts & pending tag clear
const CANCELLED_INTERVAL = 30 * 1000;
const HEARTBEAT_INTERVAL = 60 * 1000;

// Detect if the PC physically booted up recently (within 6 minutes) and send alert once per boot session
async function checkAndDispatchPcBootAlert() {
    const uptimeSec = os.uptime();
    // A PC boot is considered recent if Windows started within the last 6 minutes (360 seconds)
    const BOOT_UPTIME_THRESHOLD_SEC = 360;

    // Calculate approximate epoch (ms) when this PC booted
    const bootEpochMs = Date.now() - Math.round(uptimeSec * 1000);
    const bootRecordPath = path.join(__dirname, '.last_boot_alert.json');

    // --- STEP 0: Check for a missed shutdown sentinel from the previous session ---
    // If the process was killed by Windows before the async write completed, we deliver it now.
    try {
        if (fs.existsSync(SHUTDOWN_SENTINEL_PATH)) {
            const sentinel = JSON.parse(fs.readFileSync(SHUTDOWN_SENTINEL_PATH, 'utf8'));
            console.log(`[SYNC AGENT] 📋 Found missed shutdown sentinel from ${sentinel.shutdownAt}. Dispatching retroactive shutdown alert...`);

            // Only send if it's recent (within 48 hours) to avoid stale alerts
            const ageMs = Date.now() - (sentinel.shutdownAtMs || 0);
            if (ageMs < 48 * 60 * 60 * 1000) {
                const title = `🔴 Store System Turned OFF | ${sentinel.timeStr}`;
                const body = `${STORE_NAME} POS shut down on ${sentinel.dateStr} at ${sentinel.timeStr} (${sentinel.signal || 'Clean Shutdown'}). Store system is now closed.`;
                const alertId = `sys_offline_${sentinel.shutdownAtMs || Date.now()}`;
                const payload = {
                    type: 'system_status', status: 'offline',
                    reason: sentinel.signal || 'Clean Shutdown',
                    title, body, url: '/?tab=dashboard',
                    createdAt: sentinel.shutdownAtMs || Date.now(),
                    retroactive: true,
                    timestamp: FieldValue.serverTimestamp()
                };
                if (db) {
                    await writeStoreDataDoc('system_status', {
                        lastShutdownTimeFormatted: `${sentinel.dateStr}, ${sentinel.timeStr}`,
                        lastShutdownTime: FieldValue.serverTimestamp()
                    }, true);
                    await writeCheckoutNotification(alertId, payload);
                    console.log(`[SYNC AGENT] ✅ Retroactive shutdown alert dispatched to phone: ${title}`);

                    const waRetroText = 
                        `🔴 *STORE POS PREVIOUS SHUTDOWN REPORT* — *${STORE_NAME}*\n` +
                        `──────────────────────\n` +
                        `🕒 POS Counter Computer shut down on ${sentinel.dateStr} at ${sentinel.timeStr}.\n` +
                        `_Delivered upon reboot._`;
                    sendWhatsAppToOwners(waRetroText, 'Retro Shutdown').catch(() => {});
                }
            } else {
                console.log('[SYNC AGENT] Shutdown sentinel is too old (>48h). Skipping retroactive alert.');
            }

            // Clear sentinel — it has been processed
            fs.unlinkSync(SHUTDOWN_SENTINEL_PATH);
        }
    } catch (e) {
        console.warn('[SYNC AGENT] Error processing shutdown sentinel:', e.message);
        try { fs.unlinkSync(SHUTDOWN_SENTINEL_PATH); } catch (_) {}
    }

    let alreadyAlerted = false;
    try {
        if (fs.existsSync(bootRecordPath)) {
            const data = JSON.parse(fs.readFileSync(bootRecordPath, 'utf8'));
            if (data.bootEpochMs && Math.abs(data.bootEpochMs - bootEpochMs) < 10 * 60 * 1000) {
                alreadyAlerted = true;
            }
        }
    } catch (e) {
        // Continue if reading failed
    }

    if (uptimeSec < BOOT_UPTIME_THRESHOLD_SEC && !alreadyAlerted) {
        console.log(`[SYNC AGENT] 🖥️ Genuine PC Boot detected (System Uptime: ${Math.round(uptimeSec)}s). Dispatching Boot Alert to phone...`);
        try {
            await dispatchSystemStatusAlert('online', 'Store PC Booted');
            fs.writeFileSync(bootRecordPath, JSON.stringify({
                bootEpochMs,
                notifiedAt: new Date().toISOString(),
                uptimeSec: Math.round(uptimeSec)
            }, null, 2));
        } catch (alertErr) {
            console.warn('[SYNC AGENT] Failed to dispatch PC boot alert:', alertErr.message);
        }
    } else {
        if (uptimeSec >= BOOT_UPTIME_THRESHOLD_SEC) {
            console.log(`[SYNC AGENT] System uptime is ${Math.round(uptimeSec / 60)} minutes (PC was not recently booted). Starting sync silently without boot notification.`);
        } else {
            console.log('[SYNC AGENT] PC Boot alert already dispatched for this boot session. Skipping duplicate notification.');
        }
    }

    // Always keep heartbeat updated silently
    await updateHeartbeat();
}

function startSyncAgent() {
    console.log("[SYNC AGENT] Process started. Waiting to begin initial sync...");
    // Start immediately, then loop
    if (db) {
        // 1. Check if the PC physically booted up recently before dispatching alert
        checkAndDispatchPcBootAlert();

        // 2. Staggered baseline sync (Operational at +2s, Standard at +20s, Deep Analytics at +45s)
        setTimeout(() => {
            syncEndpointList(operationalEndpoints, 'Operational Tier').catch(err => {
                console.warn('[SYNC AGENT] Initial operational sync notice:', err.message);
            });
        }, 2000);
        setTimeout(() => {
            syncEndpointList(standardEndpoints, 'Standard Tier').catch(err => {
                console.warn('[SYNC AGENT] Initial standard sync notice:', err.message);
            });
            axios.get(`${LOCAL_API}/api/whatsapp/groups`, { timeout: 9000 }).catch(() => {});
        }, 20000);
        setTimeout(() => {
            syncEndpointList(deepAnalyticsEndpoints, 'Deep Analytics Tier').catch(err => {
                console.warn('[SYNC AGENT] Initial deep analytics sync notice:', err.message);
            });
        }, 45000);

        // 3. Start ultra-fast showroom-hours intervals (8 AM - 11 PM) & remote listeners
        checkAndDispatchCheckoutAlerts();
        checkAndDispatchCancelledBillAlerts();
        listenForTestAlertsAndDispatchFcm();
        listenForStaffConfigChanges();
        listenForStoreConfigChanges();
        listenForForceSyncTriggers();
        const isClosedNight = (closeHour = 23, openHour = 8) => {
            const h = new Date().getHours();
            return h >= closeHour || h < openHour;
        };
        setInterval(() => {
            if (isClosedNight(23, 8)) return;
            syncEndpointList(operationalEndpoints, 'Operational Tier');
            reconcileIbtWithLocalPos().catch(() => {});
        }, OPERATIONAL_INTERVAL);
        setInterval(() => {
            if (isClosedNight(23, 8)) return;
            syncEndpointList(standardEndpoints, 'Standard Tier');
            axios.get(`${LOCAL_API}/api/whatsapp/groups`, { timeout: 9000 }).catch(() => {});
        }, STANDARD_INTERVAL);
        setInterval(() => {
            if (isClosedNight(23, 8)) {
                console.log(`[SYNC AGENT] 🌙 Store closed (11 PM - 8 AM). Skipping catalog sync.`);
                return;
            }
            syncEndpointList(deepAnalyticsEndpoints, 'Deep Analytics Tier');
        }, DEEP_ANALYTICS_INTERVAL);
        setInterval(() => {
            if (!isClosedNight(23, 8)) checkAndDispatchCheckoutAlerts();
        }, CHECKOUT_INTERVAL);
        setInterval(() => {
            if (!isClosedNight(23, 8)) checkAndDispatchCancelledBillAlerts();
        }, CANCELLED_INTERVAL);
        setInterval(updateHeartbeat, HEARTBEAT_INTERVAL);

        // 3. Nightly closing digest scheduled trigger (DISABLED per user request)
        /*
        setInterval(() => {
            const now = new Date();
            const hour = now.getHours();
            if (hour >= 20 && hour <= 21) {
                dispatchEodDigestAlert(true);
            }
        }, 60 * 1000);
        */
    } else {
        console.log("[SYNC AGENT] Please update .env with FIREBASE_SERVICE_ACCOUNT and restart.");
    }
}


