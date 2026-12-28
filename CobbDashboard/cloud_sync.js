const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const net = require('net');
const os = require('os');
const { getFirebaseClient } = require('./firebase_compat');
const { resolveStoreIdentity } = require('./store_identity');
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

const identity = resolveStoreIdentity();
const STORE_ID = identity.storeId;
const STORE_NAME = identity.storeName;
const STORE_LOCATION = identity.storeLocation;
const STORE_CODE = identity.storeCode;
const FIRM_BRAND = identity.firmBrand;
const PHONE_LINK_URL = identity.phoneLinkUrl;
const LOCAL_API = process.env.LOCAL_API || `http://localhost:${process.env.PORT || 5000}`;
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

// Non-WhatsApp app/push notifications toggle (disabled per store policy; WhatsApp alerts remain active)
const APP_NOTIFICATIONS_ENABLED = String(process.env.APP_NOTIFICATIONS_ENABLED || 'false').toLowerCase() === 'true';

async function writeCheckoutNotification(docId, data) {
    if (!db || !APP_NOTIFICATIONS_ENABLED) return;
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
const WHATSAPP_OWNER_ALERT_URL = process.env.WHATSAPP_OWNER_ALERT_URL || WHATSAPP_GATEWAY_URL.replace(/\/send\/?$/, '/send-owner-alert');

let cachedCloudStoreProfile = null;
let cachedGitSha = '';

function getLocalGitSha() {
    if (cachedGitSha) return cachedGitSha;
    try {
        const { execFileSync } = require('child_process');
        cachedGitSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
            cwd: path.resolve(__dirname, '..'),
            encoding: 'utf8',
            windowsHide: true,
            timeout: 3000
        }).trim();
    } catch (_) {
        cachedGitSha = 'unknown';
    }
    return cachedGitSha;
}

function getLocalOwnerRouting() {
    let ownerGroupId = (process.env.OWNER_WHATSAPP_GROUP_ID || '').trim();
    let ownerGroupName = (process.env.OWNER_WHATSAPP_GROUP_NAME || '').trim();
    let ownerPhones = OWNER_WHATSAPP_NUMBERS;

    const applyProfile = (sp) => {
        if (!sp || typeof sp !== 'object') return;
        if (typeof sp.ownerGroupId === 'string' && sp.ownerGroupId.trim()) {
            ownerGroupId = sp.ownerGroupId.trim();
        }
        if (typeof sp.ownerGroupName === 'string' && sp.ownerGroupName.trim()) {
            ownerGroupName = sp.ownerGroupName.trim();
        }
        if (Array.isArray(sp.ownerPhones) && sp.ownerPhones.length > 0) {
            const cleaned = sp.ownerPhones.map(p => String(p).replace(/\D/g, '').slice(-10)).filter(p => p.length === 10);
            if (cleaned.length > 0) ownerPhones = cleaned;
        }
    };

    try {
        const cfgPath = path.join(__dirname, 'store_config.json');
        if (fs.existsSync(cfgPath)) {
            const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            applyProfile(cfg?.config?.storeProfile);
            applyProfile(cfg?.storeProfile);
        }
    } catch (_) {}

    if (cachedCloudStoreProfile) {
        if (!ownerGroupId && typeof cachedCloudStoreProfile.ownerGroupId === 'string') {
            ownerGroupId = cachedCloudStoreProfile.ownerGroupId.trim();
        }
        if (!ownerGroupName && typeof cachedCloudStoreProfile.ownerGroupName === 'string') {
            ownerGroupName = cachedCloudStoreProfile.ownerGroupName.trim();
        }
        if (Array.isArray(cachedCloudStoreProfile.ownerPhones) && cachedCloudStoreProfile.ownerPhones.length > 0 && ownerPhones === OWNER_WHATSAPP_NUMBERS) {
            const cleaned = cachedCloudStoreProfile.ownerPhones.map(p => String(p).replace(/\D/g, '').slice(-10)).filter(p => p.length === 10);
            if (cleaned.length > 0) ownerPhones = cleaned;
        }
    }

    return {
        ownerGroupId: ownerGroupId.endsWith('@g.us') ? ownerGroupId : '',
        ownerGroupName,
        ownerPhones
    };
}

let cloudRoutingBootstrapped = false;
async function ensureOwnerRoutingLoaded() {
    const current = getLocalOwnerRouting();
    if (current.ownerGroupId || cloudRoutingBootstrapped || !db) return current;
    cloudRoutingBootstrapped = true;
    try {
        const snap = await db.collection('stores').doc(STORE_ID).collection('data').doc('store_config').get();
        if (snap.exists) {
            const d = snap.data() || {};
            const sp = (d.storeProfile && typeof d.storeProfile === 'object') ? d.storeProfile : (d.config?.storeProfile || null);
            if (sp && typeof sp === 'object') {
                cachedCloudStoreProfile = { ...sp };
                // Sync back into local store_config.json immediately if group fields are missing locally
                if (typeof sp.ownerGroupId === 'string' && sp.ownerGroupId.trim().endsWith('@g.us')) {
                    try {
                        const cfgPath = path.join(__dirname, 'store_config.json');
                        let localCfg = {};
                        if (fs.existsSync(cfgPath)) {
                            localCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
                        }
                        localCfg.storeProfile = {
                            ...(localCfg.storeProfile || {}),
                            ownerGroupId: sp.ownerGroupId.trim(),
                            ...(sp.ownerGroupName ? { ownerGroupName: String(sp.ownerGroupName).trim() } : {})
                        };
                        fs.writeFileSync(cfgPath, JSON.stringify(localCfg, null, 2), 'utf8');
                        console.log(`[SYNC AGENT] 💾 Bootstrapped WhatsApp owner group (${sp.ownerGroupName || sp.ownerGroupId}) into store_config.json`);
                    } catch (_) {}
                }
            }
        }
    } catch (_) {}
    return getLocalOwnerRouting();
}

async function sendWhatsAppToOwners(message, tag = 'ALERT', targetNumbers = null) {
    // Explicit override numbers (e.g. single-number test alert) go directly to those numbers
    if (Array.isArray(targetNumbers) && targetNumbers.length > 0) {
        for (const phone of targetNumbers) {
            try {
                await axios.post(WHATSAPP_GATEWAY_URL, {
                    number: phone,
                    message: message
                }, { timeout: 8000 });
                console.log(`[SYNC AGENT] 📲 WhatsApp [${tag}] dispatched to ${phone}`);
            } catch (err) {
                console.warn(`[SYNC AGENT] WhatsApp dispatch to ${phone} note:`, err.response?.data?.error || err.message);
            }
        }
        return;
    }

    const { ownerGroupId, ownerGroupName, ownerPhones } = await ensureOwnerRoutingLoaded();

    // When a branch WhatsApp Group is configured, strictly send to that group ONLY — NEVER DM individual owners.
    if (ownerGroupId) {
        try {
            const resp = await axios.post(WHATSAPP_OWNER_ALERT_URL, { message, groupId: ownerGroupId }, { timeout: 10000 });
            if (resp.data && resp.data.mode === 'group') {
                console.log(`[SYNC AGENT] 📲 WhatsApp [${tag}] dispatched via group (${ownerGroupName || ownerGroupId})`);
                return;
            }
        } catch (err) {
            const status = err.response?.status;
            if (status && status !== 404) {
                console.warn(`[SYNC AGENT] WhatsApp group owner-alert [${tag}] note:`, err.response?.data?.error || err.message);
                return;
            }
        }

        // Direct group dispatch via /send (handles older gateways without /send-owner-alert or unexpected mode)
        try {
            await axios.post(WHATSAPP_GATEWAY_URL, {
                number: ownerGroupId,
                message: message
            }, { timeout: 10000 });
            console.log(`[SYNC AGENT] 📲 WhatsApp [${tag}] dispatched directly to group ${ownerGroupName || ownerGroupId}`);
        } catch (err) {
            console.warn(`[SYNC AGENT] WhatsApp group [${tag}] (${ownerGroupId}) failed (no individual DM fallback):`, err.response?.data?.error || err.message);
        }
        return;
    }

    // No branch group configured: let gateway /send-owner-alert route, or fall back to ownerPhones
    try {
        const resp = await axios.post(WHATSAPP_OWNER_ALERT_URL, { message }, { timeout: 10000 });
        const mode = resp.data?.mode || 'owner-alert';
        const target = resp.data?.groupName || resp.data?.groupId || `${resp.data?.count ?? ''} owners`;
        console.log(`[SYNC AGENT] 📲 WhatsApp [${tag}] dispatched via ${mode} (${target})`);
        return;
    } catch (err) {
        const status = err.response?.status;
        if (status !== 404) {
            console.warn(`[SYNC AGENT] WhatsApp owner-alert [${tag}] note:`, err.response?.data?.error || err.message);
            return;
        }
    }

    const recipients = ownerPhones;
    for (const target of recipients) {
        try {
            await axios.post(WHATSAPP_GATEWAY_URL, {
                number: target,
                message: message
            }, { timeout: 8000 });
            console.log(`[SYNC AGENT] 📲 WhatsApp [${tag}] dispatched to ${target}`);
        } catch (err) {
            console.warn(`[SYNC AGENT] WhatsApp dispatch to ${target} note:`, err.response?.data?.error || err.message);
        }
    }
}

const IS_LITE_EDITION = String(process.env.APP_EDITION || '').trim().toLowerCase() === 'whatsapp_lite';

// --- SMART TIERED SYNC ENDPOINTS ---
// Tier 1: Real-Time Operational Data (Every 2 minutes)
// Key daily numbers that need frequent updates for store owner visibility
const operationalEndpoints = IS_LITE_EDITION
    ? [
        "/api/sales/overview",
        { url: "/api/sales/live?days=7", docName: "sales_live" },
        "/api/gateway/status",
        "/api/system/health",
        "/api/automation/status",
        { url: "/api/config/current", docName: "store_config" }
    ]
    : [
    "/api/sales/overview",
    { url: "/api/sales/live?days=7", docName: "sales_live" },
    { url: "/api/sales/daily-month", docName: "sales_daily-month", aliasDocs: ["sales_daily_month"] },
    "/api/analytics/hourly",
    "/api/analytics/today-top-articles",
    "/api/reconciliation/latest",
    "/api/reconciliation/denomination-data",
    "/api/gateway/status",
    "/api/system/health",
    { url: "/api/sales/cancelled?limit=15", docName: "sales_cancelled" },
    "/api/alterations",
    "/api/holds",
    "/api/parcels/transit",
    "/api/ratings",
    "/api/whatsapp/inbound-alerts",
    { url: "/api/whatsapp/inbox/threads", docName: "whatsapp_inbox_snapshot" },
    { url: "/api/config/current", docName: "store_config" },
    { url: "/api/expenses/today", docName: "expenses_today" },
    { url: "/api/financials/dynamic-breakeven", docName: "dynamic_breakeven", aliasDocs: ["financials_dynamic-breakeven"] },
    { url: "/api/reports/eod-summary", docName: "reports_eod-summary", aliasDocs: ["eod_summary"] },
    { url: "/api/khata/customers", docName: "khata_customers" },
    { url: "/api/khata/summary", docName: "khata_summary" }
];

// Tier 2: Standard Daily Operations (Every 15 minutes)
// Data that shifts occasionally throughout the business day
const standardEndpoints = IS_LITE_EDITION ? [] : [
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
    { url: "/api/damages?sync=true", docName: "damage_records" },
    { url: "/api/pending-tags", docName: "pending-tags", aliasDocs: ["pending_tags"] },
    "/api/pending-tags/combos",
    "/api/reconciliation/denomination-history",
    "/api/whatsapp/concierge/reviews/status",
    { url: "/api/expenses/tea/today", docName: "tea_expenses" },
    "/api/inventory/reorder-suggestions"
];

// Tier 3: Deep Analytics & Heavy Catalog (Every 60 minutes)
// Heavy tables that place high load on SQL/disk (inventory, taxes, profiles)
const deepAnalyticsEndpoints = IS_LITE_EDITION ? [] : [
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
const syncTelemetry = {
    lastStockSyncAt: null,
    totalSkusSynced: 0,
    lastSyncError: null,
    degradedSinceMs: null,
    lastDegradedAlertAtMs: 0,
};

async function syncEndpointList(items, tierName = 'Sync') {
    if (!db) {
        console.log(`[SYNC AGENT] Firebase not configured yet. Skipping ${tierName}.`);
        return;
    }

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
                    const hasLocalGroup = typeof payload.storeProfile?.ownerGroupId === 'string' && payload.storeProfile.ownerGroupId.trim().endsWith('@g.us');
                    const fallbackGroupId = (
                        (typeof cachedCloudStoreProfile?.ownerGroupId === 'string' && cachedCloudStoreProfile.ownerGroupId.trim()) ||
                        (process.env.OWNER_WHATSAPP_GROUP_ID || '').trim()
                    );
                    const fallbackGroupName = (
                        (typeof cachedCloudStoreProfile?.ownerGroupName === 'string' && cachedCloudStoreProfile.ownerGroupName.trim()) ||
                        (process.env.OWNER_WHATSAPP_GROUP_NAME || '').trim()
                    );
                    const explicitlyCleared = Object.prototype.hasOwnProperty.call(payload.storeProfile || {}, 'ownerGroupId') &&
                        payload.storeProfile.ownerGroupId === '' &&
                        (!cachedCloudStoreProfile || !cachedCloudStoreProfile.ownerGroupId);
                    if (!hasLocalGroup && !explicitlyCleared && fallbackGroupId.endsWith('@g.us')) {
                        payload.storeProfile = {
                            ...(payload.storeProfile || {}),
                            ownerGroupId: fallbackGroupId,
                            ...(fallbackGroupName ? { ownerGroupName: fallbackGroupName } : {})
                        };
                        payload.config.storeProfile = {
                            ...(payload.config.storeProfile || {}),
                            ownerGroupId: fallbackGroupId,
                            ...(fallbackGroupName ? { ownerGroupName: fallbackGroupName } : {})
                        };
                    }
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

                if (docName === 'inventory' && Array.isArray(payload.items)) {
                    syncTelemetry.lastStockSyncAt = new Date().toISOString();
                    syncTelemetry.totalSkusSynced = payload.items.length;
                    syncTelemetry.lastSyncError = null;
                } else if (docName === 'sales_overview') {
                    syncTelemetry.lastSyncError = null;
                }

                if (docName === 'inventory' && Array.isArray(payload.items)) {
                    const compactItems = payload.items.map((item) => {
                        if (!item || typeof item !== 'object') return item;
                        const cleaned = { ...item };
                        for (const k of ['Fit', 'Wash', 'Fabric', 'Pattern']) {
                            if (!cleaned[k]) delete cleaned[k];
                        }
                        return cleaned;
                    });
                    if (compactItems.length > 2500) {
                        const part1 = compactItems.slice(0, 2500);
                        const part2 = compactItems.slice(2500);
                        await writeStoreDataDoc("inventory", {
                            items: part1,
                            totalStoreStockCount: compactItems.length,
                            lastUpdated: FieldValue.serverTimestamp()
                        }, true);
                        await writeStoreDataDoc("inventory_master", {
                            items: part2,
                            totalStoreStockCount: compactItems.length,
                            lastUpdated: FieldValue.serverTimestamp()
                        }, true);
                        lastPayloadHash.set(docName, hash);
                        return;
                    }
                    payload.items = compactItems;
                }

                const replaceCleanDocs = new Set(['sales_overview', 'sales_live', 'reports_eod-summary', 'eod_summary']);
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
            syncTelemetry.lastSyncError = `${docName}: ${err.message}`;
            console.error(`[SYNC AGENT] ❌ [${tierName}] Failed to sync ${docName}: ${err.message}`);
        }
    };

    const CONCURRENCY = 4;
    for (let i = 0; i < items.length; i += CONCURRENCY) {
        const chunk = items.slice(i, i + CONCURRENCY);
        await Promise.allSettled(chunk.map(syncSingleItem));
    }
}

// --- FAST REAL-TIME CHECKOUT PUSH ALERTS ---
const knownBillIds = new Set();
let isFirstLiveBillsRun = true;

async function checkAndDispatchCheckoutAlerts() {
    if (!db) return;
    try {
        const response = await axios.get(`${LOCAL_API}/api/sales/live?limit=15`, { timeout: 10000 });
        const bills = Array.isArray(response.data) ? response.data : [];

        if (isFirstLiveBillsRun) {
            isFirstLiveBillsRun = false;
            const now = Date.now();
            bills.forEach(b => {
                const id = String(b.BillId || b.BillNumber).trim();
                let billTimeMillis = 0;
                if (b.BillTime) billTimeMillis = new Date(b.BillTime).getTime();
                else if (b.BillDate) billTimeMillis = new Date(b.BillDate).getTime();

                // Only seed as historical if it is older than 5 minutes
                if (billTimeMillis && (now - billTimeMillis > 5 * 60 * 1000)) {
                    if (id) knownBillIds.add(id);
                }
            });
            console.log(`[SYNC AGENT] 🔔 Checkout alert engine armed with ${knownBillIds.size} historical baseline bills.`);
        }

        if (bills.length === 0) return;

        // Process newly detected bills in chronological order
        const newBills = [];
        for (let i = bills.length - 1; i >= 0; i--) {
            const b = bills[i];
            const id = String(b.BillId || b.BillNumber).trim();
            if (id && !knownBillIds.has(id)) {
                knownBillIds.add(id);
                newBills.push(b);
            }
        }

        if (newBills.length === 0) return;

        // Invalidate backend sales & VIP cache so overview stats and VIP profiles refresh immediately
        try {
            await axios.post(`${LOCAL_API}/api/cache/invalidate-sales`, {}, { timeout: 3000 });
            lastPayloadHash.delete('customers_vip');
            lastPayloadHash.delete('loyalty_leaderboard');
        } catch (cacheErr) {}

        // Fetch registered FCM device tokens for this store
        let fcmTokens = [];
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

        for (const bill of newBills) {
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

            // 1. Write to Firestore checkout_notifications (skipped when APP_NOTIFICATIONS_ENABLED is false)
            await writeCheckoutNotification(String(bill.BillId || billNo), notificationPayload);
            // 1b. Immediately resolve billed pending tags & push operational dashboard metrics to Firestore
            axios.post(`${LOCAL_API}/api/pending-tags/sync-pos`, {}, { timeout: 8000 }).catch(() => {});
            syncEndpointList(operationalEndpoints, 'Checkout Instant Sync').catch(() => {});
            if (APP_NOTIFICATIONS_ENABLED) {
                console.log(`[SYNC AGENT] 📢 New Checkout Alert written to Firestore [${alertType}]: ${title}`);
            }

            // 2. Dispatch FCM Web Push to registered devices
            if (APP_NOTIFICATIONS_ENABLED && messaging && fcmTokens.length > 0) {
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
                    await db.collection("stores").doc(STORE_ID).set({
                        currentRevenue: ovRes.data.today.TotalSales || 0,
                        previousRevenue: ovRes.data.yesterday?.TotalSales || 0,
                        walkins: ovRes.data.today.BillCount || 0,
                        lastUpdated: FieldValue.serverTimestamp()
                    }, { merge: true });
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

            sendWhatsAppToOwners(waCheckoutText, `Checkout #${billNo}`).catch(() => {});
        }
    } catch (err) {
        // Silently skip if local server is busy or momentarily reloading
    }
}

// --- FAST REAL-TIME CANCELLED / VOID BILL ALERTS (FRAUD PREVENTION) ---
const knownCancelledBillIds = new Set();
let isFirstCancelledBillsRun = true;

async function checkAndDispatchCancelledBillAlerts() {
    if (!db) return;
    try {
        const response = await axios.get(`${LOCAL_API}/api/sales/cancelled?limit=10`, { timeout: 10000 });
        const cancelledBills = Array.isArray(response.data) ? response.data : [];
        if (isFirstCancelledBillsRun) {
            isFirstCancelledBillsRun = false;
            cancelledBills.forEach(b => {
                const id = String(b.BillId || b.BillNumber).trim();
                if (id) knownCancelledBillIds.add(id);
            });
        }

        if (cancelledBills.length === 0) return;

        const newlyCancelled = [];
        for (let i = cancelledBills.length - 1; i >= 0; i--) {
            const b = cancelledBills[i];
            const id = String(b.BillId || b.BillNumber).trim();
            if (id && !knownCancelledBillIds.has(id)) {
                knownCancelledBillIds.add(id);
                newlyCancelled.push(b);
            }
        }

        if (newlyCancelled.length === 0) return;

        let fcmTokens = [];
        try {
            const tokenSnap = await db.collection("stores").doc(STORE_ID).collection("fcm_tokens").get();
            tokenSnap.forEach(docSnap => {
                const tok = docSnap.data()?.token || docSnap.id;
                if (tok && typeof tok === 'string' && tok.length > 20) {
                    fcmTokens.push({ id: docSnap.id, token: tok });
                }
            });
        } catch (e) {}

        for (const bill of newlyCancelled) {
            const amount = Math.round(Number(bill.Amount || bill.NET_AMOUNT || 0));
            const billNo = String(bill.BillNumber || bill.CM_NO || 'N/A').trim();
            const staff = bill.Salesperson || 'Counter Staff';
            const cust = bill.CustomerName && bill.CustomerName.trim() ? bill.CustomerName.trim() : (bill.Phone ? `Cust (${bill.Phone})` : 'Walk-in');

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
            if (APP_NOTIFICATIONS_ENABLED) {
                console.log(`[SYNC AGENT] 📢 Cancelled Bill Alert written to Firestore: ${title}`);
            }

            if (APP_NOTIFICATIONS_ENABLED && messaging && fcmTokens.length > 0) {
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

            // Cancelled bill WhatsApp alert disabled per store policy (Firestore + FCM push remain active)
        }
    } catch (err) {
        // Silently skip if endpoint momentarily busy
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
        await db.collection("stores").doc(STORE_ID).collection("data").doc("reports_eod-summary").set({
            ...report,
            lastDispatchedAt: FieldValue.serverTimestamp(),
            lastDispatchedDate: todayStr
        }, { merge: true });

        await db.collection("stores").doc(STORE_ID).collection("data").doc("eod_summary").set({
            ...report,
            lastDispatchedAt: FieldValue.serverTimestamp(),
            lastDispatchedDate: todayStr
        }, { merge: true });

        // 2. Add notification toast for connected phones
        await db.collection("stores").doc(STORE_ID).collection("checkout_notifications").doc(alertId).set(payload);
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
        await db.collection("stores").doc(STORE_ID).collection("data").doc("system_status").set({
            status,
            isOnline,
            lastHeartbeat: FieldValue.serverTimestamp(),
            lastSeenMillis: Date.now(),
            [isOnline ? 'lastBootTime' : 'lastShutdownTime']: FieldValue.serverTimestamp(),
            [isOnline ? 'lastBootTimeFormatted' : 'lastShutdownTimeFormatted']: `${dateStr}, ${timeStr}`,
            machineName: os.hostname(),
            platform: os.platform(),
            lastStatusChange: FieldValue.serverTimestamp()
        }, { merge: true });

        // 2. Add to checkout_notifications so connected phones immediately receive chime & toast
        if (APP_NOTIFICATIONS_ENABLED) {
            await db.collection("stores").doc(STORE_ID).collection("checkout_notifications").doc(alertId).set(payload);
            console.log(`[SYNC AGENT] 📢 System ${status.toUpperCase()} alert written to Firestore: ${title}`);
        }

        // 3. Dispatch native FCM push notification to registered mobile devices
        if (APP_NOTIFICATIONS_ENABLED && messaging) {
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

        // System online/shutdown WhatsApp alerts disabled per store policy

        // 5. If system is shutting down, trigger EOD Closing Digest automatically
        if (status === 'offline') {
            // EOD Digest disabled per user request
        }
    } catch (err) {
        console.error(`[SYNC AGENT] Error dispatching system ${status} alert:`, err.message);
    }
}

// Real-time listener for manual Force Sync triggers from Desktop or Phone Link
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
                console.log(`[SYNC AGENT] ⚡ Manual Force Sync triggered from ${data.source || 'Dashboard'} (${sid})! Syncing whole app (all 3 tiers)...`);
                try {
                    await syncEndpointList(operationalEndpoints, 'Force Sync Operational');
                    await syncEndpointList(standardEndpoints, 'Force Sync Standard');
                    await syncEndpointList(deepAnalyticsEndpoints, 'Force Sync Deep Analytics');
                    console.log(`[SYNC AGENT] ✅ Manual Force Sync completed successfully (all tiers).`);
                } catch (err) {
                    console.warn('[SYNC AGENT] Manual Force Sync notice:', err.message);
                }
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

    db.collection("stores").doc(STORE_ID).collection("data").doc("store_config")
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
                const hasCloudGroupIdKey = Object.prototype.hasOwnProperty.call(cp, 'ownerGroupId');
                const hasCloudGroupNameKey = Object.prototype.hasOwnProperty.call(cp, 'ownerGroupName');
                const mergedGroupId = hasCloudGroupIdKey ? (cp.ownerGroupId || '') : (lp.ownerGroupId || '');
                const mergedGroupName = hasCloudGroupNameKey ? (cp.ownerGroupName || '') : (lp.ownerGroupName || '');
                cachedCloudStoreProfile = {
                    ...(cachedCloudStoreProfile || {}),
                    ...cp,
                    ...(hasCloudGroupIdKey ? {} : (cachedCloudStoreProfile?.ownerGroupId ? { ownerGroupId: cachedCloudStoreProfile.ownerGroupId } : {})),
                    ...(hasCloudGroupNameKey ? {} : (cachedCloudStoreProfile?.ownerGroupName ? { ownerGroupName: cachedCloudStoreProfile.ownerGroupName } : {}))
                };
                if (
                    cp.storeName !== lp.storeName ||
                    cp.branch !== lp.branch ||
                    (hasCloudGroupIdKey && (cp.ownerGroupId || '') !== (lp.ownerGroupId || '')) ||
                    (hasCloudGroupNameKey && (cp.ownerGroupName || '') !== (lp.ownerGroupName || '')) ||
                    JSON.stringify(cp.ownerPhones) !== JSON.stringify(lp.ownerPhones)
                ) {
                    localConfig.storeProfile = {
                        ...lp,
                        ...cp,
                        ownerGroupId: mergedGroupId,
                        ownerGroupName: mergedGroupName
                    };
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
            console.warn('[SYNC AGENT] Store config listener notice:', err.message);
        });
}

function listenForStaffConfigChanges() {
    if (!db) return;
    console.log("[SYNC AGENT] 👂 Listening for Staff Name updates from Phone Link...");

    db.collection("stores").doc(STORE_ID).collection("data").doc("staff_config")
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
            console.warn('[SYNC AGENT] Staff config listener notice:', err.message);
        });
}

// Periodic heartbeat pulse so Phone Link Watchdog can detect power cuts / crashes / DB outages within 2 minutes
async function updateHeartbeat() {
    if (!db) return;
    let dbHealthy = true;
    let waStatus = 'unknown';
    try {
        const healthRes = await axios.get(`${LOCAL_API}/api/system/health`, { timeout: 4000 });
        const svc = healthRes?.data?.services || {};
        dbHealthy = svc.database?.status === 'healthy';
        waStatus = svc.whatsapp?.status || 'unknown';
    } catch {
        dbHealthy = false;
        waStatus = 'backend_unreachable';
    }

    const isDegraded = !dbHealthy;
    const nowMs = Date.now();
    if (isDegraded) {
        if (!syncTelemetry.degradedSinceMs) syncTelemetry.degradedSinceMs = nowMs;
        const degradedForMs = nowMs - syncTelemetry.degradedSinceMs;
        // Proactive Phone Link alert if SQL/Backend stays degraded >= 5 minutes (throttled every 30 min)
        if (APP_NOTIFICATIONS_ENABLED && degradedForMs >= 5 * 60 * 1000 && nowMs - syncTelemetry.lastDegradedAlertAtMs >= 30 * 60 * 1000) {
            syncTelemetry.lastDegradedAlertAtMs = nowMs;
            try {
                const alertId = `sys_degraded_${nowMs}`;
                await db.collection('stores').doc(STORE_ID).collection('checkout_notifications').doc(alertId).set({
                    type: 'system_status',
                    status: 'degraded',
                    title: `⚠️ ${STORE_NAME} — SQL / Sync Degraded`,
                    body: `Store PC is online but SQL/backend health check failed for 5+ min (${syncTelemetry.lastSyncError || 'SQL disconnected'}).`,
                    storeId: STORE_ID,
                    storeName: STORE_NAME,
                    createdAt: FieldValue.serverTimestamp(),
                    timestamp: nowMs,
                    read: false,
                });
            } catch {}
        }
    } else {
        syncTelemetry.degradedSinceMs = null;
    }

    try {
        const routing = getLocalOwnerRouting();
        await db.collection("stores").doc(STORE_ID).collection("data").doc("system_status").set({
            status: dbHealthy ? 'online' : 'degraded',
            isOnline: true,
            dbHealthy,
            waStatus,
            gitSha: getLocalGitSha(),
            ownerGroupActive: Boolean(routing.ownerGroupId),
            ownerGroupId: routing.ownerGroupId || '',
            ownerGroupName: routing.ownerGroupName || '',
            lastStockSyncAt: syncTelemetry.lastStockSyncAt,
            totalSkusSynced: syncTelemetry.totalSkusSynced,
            lastSyncError: syncTelemetry.lastSyncError,
            lastHeartbeat: FieldValue.serverTimestamp(),
            lastSeenMillis: nowMs,
            machineName: os.hostname()
        }, { merge: true });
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
                    await db.collection('stores').doc(STORE_ID).collection('data').doc('system_status').set({
                        status: 'offline', isOnline: false,
                        lastHeartbeat: FieldValue.serverTimestamp(),
                        lastSeenMillis: Date.now(),
                        lastShutdownTime: FieldValue.serverTimestamp(),
                        lastShutdownTimeFormatted: `${dateStr}, ${timeStr}`,
                        machineName: os.hostname(), platform: os.platform(),
                        lastStatusChange: FieldValue.serverTimestamp()
                    }, { merge: true });
                    if (APP_NOTIFICATIONS_ENABLED) {
                        await db.collection('stores').doc(STORE_ID).collection('checkout_notifications').doc(alertId).set(payload);
                        console.log('[SYNC AGENT] ✅ Shutdown alert written to Firestore.');
                    }

                    // Dispatch FCM Push to phones before exiting
                    if (APP_NOTIFICATIONS_ENABLED && messaging) {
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

                    // Shutdown WhatsApp alert disabled per store policy
                    const hour = now.getHours();
                    const isClosingHours = (hour >= 19);
                    const sentFilePath = path.join(__dirname, 'sent_eod_date.txt');
                    let lastSentDate = '';
                    if (fs.existsSync(sentFilePath)) {
                        try { lastSentDate = fs.readFileSync(sentFilePath, 'utf8').trim(); } catch (e) {}
                    }

                    const tasks = [];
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
    if (msg === 'shutdown') handleGracefulShutdown('pm2:shutdown');
});

// Balanced Tiered Sync Intervals:
const OPERATIONAL_INTERVAL = 3 * 60 * 1000;      // 3 minutes (Sales, Live, Hourly, Status)
const STANDARD_INTERVAL = 20 * 60 * 1000;        // 20 minutes (Staff, Returns, Top Movers)
const DEEP_ANALYTICS_INTERVAL = 120 * 60 * 1000; // 2 hours (Heavy Inventory, GST, PnL)

// Balanced real-time notifications (30s checkout/cancelled bills, 60s watchdog heartbeat)
const CHECKOUT_INTERVAL = 30 * 1000;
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
                    await db.collection('stores').doc(STORE_ID).collection('data').doc('system_status').set({
                        lastShutdownTimeFormatted: `${sentinel.dateStr}, ${sentinel.timeStr}`,
                        lastShutdownTime: FieldValue.serverTimestamp()
                    }, { merge: true });
                    if (APP_NOTIFICATIONS_ENABLED) {
                        await db.collection('stores').doc(STORE_ID).collection('checkout_notifications').doc(alertId).set(payload).catch(() => {});
                        console.log(`[SYNC AGENT] ✅ Retroactive shutdown alert dispatched to phone: ${title}`);
                    }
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

// Real-time listener for Phone Link WhatsApp Inbox replies (stores/{STORE_ID}/whatsapp_outbox)
function listenForWhatsAppOutbox() {
    if (!db) return;
    const inFlightOutbox = new Set();
    console.log(`[SYNC AGENT] 👂 Listening for Phone Link WhatsApp replies (stores/${STORE_ID}/whatsapp_outbox)...`);

    db.collection('stores').doc(STORE_ID).collection('whatsapp_outbox')
        .where('status', '==', 'pending')
        .onSnapshot((snapshot) => {
            snapshot.docChanges().forEach(async (change) => {
                if (change.type !== 'added' && change.type !== 'modified') return;
                const docSnap = change.doc;
                const data = docSnap.data();
                if (!data || data.status !== 'pending' || inFlightOutbox.has(docSnap.id)) return;

                const digits = String(data.phone || '').replace(/[^0-9]/g, '');
                const cleanPhone = digits.length >= 10 ? digits.slice(-10) : '';
                const textMsg = String(data.message || '').trim();
                if (!cleanPhone || !textMsg) {
                    await docSnap.ref.update({ status: 'failed', error: 'Invalid phone or empty message' }).catch(() => {});
                    return;
                }

                inFlightOutbox.add(docSnap.id);
                try {
                    const gwRes = await axios.post(WHATSAPP_GATEWAY_URL, {
                        number: `91${cleanPhone}`,
                        message: textMsg,
                        customerName: data.customerName || '',
                        isManualReply: true,
                        skipCheckoutPoll: true,
                        source: 'phone_link_reply'
                    }, { timeout: 15000 });

                    if (gwRes.data?.success) {
                        await docSnap.ref.update({
                            status: 'sent',
                            sentAt: new Date().toISOString()
                        }).catch(() => {});
                        console.log(`[SYNC AGENT] 📲 Dispatched Phone Link reply to ${cleanPhone}`);
                    } else {
                        await docSnap.ref.update({
                            status: 'failed',
                            error: gwRes.data?.error || 'Gateway returned failure'
                        }).catch(() => {});
                    }
                } catch (err) {
                    const errMsg = err?.response?.data?.error || err.message || 'Dispatch failed';
                    await docSnap.ref.update({ status: 'failed', error: errMsg }).catch(() => {});
                    console.warn(`[SYNC AGENT] Phone Link WhatsApp reply failed for ${cleanPhone}:`, errMsg);
                } finally {
                    inFlightOutbox.delete(docSnap.id);
                }
            });
        }, (err) => {
            console.warn('[SYNC AGENT] WhatsApp outbox listener notice:', err.message);
        });
}

function startSyncAgent() {
    console.log("[SYNC AGENT] Process started. Waiting to begin initial sync...");
    // Start immediately, then loop
    if (db) {
        // 1. Check if the PC physically booted up recently before dispatching alert
        checkAndDispatchPcBootAlert();

        // 2. Attach real-time config listeners BEFORE baseline sync so cloud ownerGroupId is never overwritten
        if (!IS_LITE_EDITION) {
            listenForStaffConfigChanges();
            listenForStoreConfigChanges();
            listenForWhatsAppOutbox();
        }

        // 3. Fast staggered baseline sync (Operational at +1s, Standard at +4s, Deep Analytics at +10s)
        setTimeout(() => {
            syncEndpointList(operationalEndpoints, 'Operational Tier').catch(err => {
                console.warn('[SYNC AGENT] Initial operational sync notice:', err.message);
            });
        }, 1000);
        if (!IS_LITE_EDITION) {
            setTimeout(() => {
                syncEndpointList(standardEndpoints, 'Standard Tier').catch(err => {
                    console.warn('[SYNC AGENT] Initial standard sync notice:', err.message);
                });
            }, 4000);
            setTimeout(() => {
                syncEndpointList(deepAnalyticsEndpoints, 'Deep Analytics Tier').catch(err => {
                    console.warn('[SYNC AGENT] Initial deep analytics sync notice:', err.message);
                });
            }, 10000);
        }

        // 4. Start balanced tiered intervals & remote test listeners
        if (!IS_LITE_EDITION) {
            checkAndDispatchCheckoutAlerts();
            checkAndDispatchCancelledBillAlerts();
            listenForTestAlertsAndDispatchFcm();
        }
        listenForForceSyncTriggers();
        const isClosedNight = (closeHour = 23, openHour = 8) => {
            const h = new Date().getHours();
            return h >= closeHour || h < openHour;
        };
        setInterval(() => {
            if (isClosedNight(23, 8)) return;
            syncEndpointList(operationalEndpoints, 'Operational Tier');
        }, OPERATIONAL_INTERVAL);
        if (!IS_LITE_EDITION) {
            setInterval(() => {
                if (isClosedNight(23, 8)) return;
                syncEndpointList(standardEndpoints, 'Standard Tier');
            }, STANDARD_INTERVAL);
            setInterval(() => {
                if (isClosedNight(22, 9)) {
                    console.log(`[SYNC AGENT] 🌙 Store closed. Skipping heavy catalog sync.`);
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
        }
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


