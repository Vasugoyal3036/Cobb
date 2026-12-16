const express = require('express');
const path = require('path');
const { readJsonSafe, writeJsonAtomic } = require('../json_storage');

const DEFAULT_INBOX_FILE = path.join(__dirname, '..', 'whatsapp_inbox.json');

function normalizePhone10(phone) {
    if (!phone) return '';
    const digits = String(phone).replace(/[^0-9]/g, '');
    return digits.length >= 10 ? digits.slice(-10) : '';
}

function createWhatsAppInboxRouter(options = {}) {
    const router = express.Router();
    const inboxFile = options.inboxFile || DEFAULT_INBOX_FILE;
    const sql = options.sql || null;
    const getFirestoreDb = typeof options.getFirestoreDb === 'function'
        ? options.getFirestoreDb
        : () => options.firestoreDb || null;
    const resolveStoreIdentity = options.resolveStoreIdentity || (() => ({ storeId: process.env.STORE_ID || 'DEMO_STORE_001' }));
    const loadConfig = options.loadConfig || null;
    const saveConfig = options.saveConfig || null;
    const gatewaySendUrl = options.gatewaySendUrl || 'http://localhost:3000/send';
    const fetchImpl = options.fetchImpl || global.fetch;

    function loadInbox() {
        const data = readJsonSafe(inboxFile, { threads: {} });
        if (!data || typeof data !== 'object' || !data.threads || typeof data.threads !== 'object') {
            return { threads: {} };
        }
        return data;
    }

    function saveInbox(inbox) {
        const threadEntries = Object.entries(inbox.threads || {})
            .sort(([, a], [, b]) => (b.lastUpdatedMs || 0) - (a.lastUpdatedMs || 0))
            .slice(0, 500);
        writeJsonAtomic(inboxFile, { threads: Object.fromEntries(threadEntries) });
    }

    async function lookupCustomerName(cleanPhone) {
        if (!sql || !cleanPhone) return '';
        try {
            const safePhone = cleanPhone.replace(/'/g, "''");
            const res = await sql.query(`
                SELECT TOP 1 (ISNULL(CUSTOMER_FNAME, '') + ' ' + ISNULL(CUSTOMER_LNAME, '')) AS CustomerName
                FROM CUSTDYM WITH (NOLOCK)
                WHERE CUSTOMER_CODE = '${safePhone}' OR MOBILE = '${safePhone}'
            `);
            if (res?.recordset?.length > 0) {
                return String(res.recordset[0].CustomerName || '').trim();
            }
        } catch (e) { }
        return '';
    }

    async function syncMessageToFirestore(thread, msgEntry) {
        const db = getFirestoreDb();
        if (!db || !thread?.phone) return;
        try {
            const { storeId } = resolveStoreIdentity();
            const targetStoreId = storeId || 'DEMO_STORE_001';
            const threadRef = db.collection('stores').doc(targetStoreId).collection('whatsapp_threads').doc(thread.phone);
            await threadRef.set({
                phone: thread.phone,
                customerName: thread.customerName || '',
                lastMessage: String(thread.lastMessage || '').slice(0, 4000),
                lastDirection: thread.lastDirection || 'in',
                lastTimestamp: thread.lastTimestamp,
                lastUpdatedMs: thread.lastUpdatedMs,
                unreadCount: Number(thread.unreadCount) || 0,
                status: thread.status || 'open'
            }, { merge: true });

            if (msgEntry?.id) {
                await threadRef.collection('messages').doc(msgEntry.id).set({
                    id: msgEntry.id,
                    phone: thread.phone,
                    direction: msgEntry.direction,
                    body: String(msgEntry.body || '').slice(0, 4096),
                    senderName: msgEntry.senderName || '',
                    source: msgEntry.source || 'whatsapp',
                    status: msgEntry.status || 'delivered',
                    timestamp: msgEntry.timestamp,
                    createdAtMs: msgEntry.createdAtMs
                }, { merge: true });
            }
        } catch (e) {
            console.warn('[WA INBOX FIRESTORE SYNC WARN]:', e.message);
        }
    }

    async function recordInboxMessage({ phone, customerName = '', direction = 'in', body = '', source = 'whatsapp', waMessageId = '', messageType = 'chat', senderName = '', timestamp = '' }) {
        const cleanPhone = normalizePhone10(phone);
        const textBody = String(body || '').trim();
        if (!cleanPhone || !textBody) return null;

        const inbox = loadInbox();
        const existing = inbox.threads[cleanPhone] || {
            phone: cleanPhone,
            customerName: '',
            lastMessage: '',
            lastDirection: 'in',
            lastTimestamp: '',
            lastUpdatedMs: 0,
            unreadCount: 0,
            status: 'open',
            messages: []
        };

        if (waMessageId && existing.messages.some(m => m.waMessageId && m.waMessageId === waMessageId)) {
            return { thread: existing, message: existing.messages.find(m => m.waMessageId === waMessageId), deduplicated: true };
        }

        let resolvedName = String(customerName || existing.customerName || '').trim();
        if (!resolvedName || resolvedName === 'Valued Customer') {
            const dbName = await lookupCustomerName(cleanPhone);
            if (dbName) resolvedName = dbName;
        }

        const nowMs = timestamp ? (new Date(timestamp).getTime() || Date.now()) : Date.now();
        const isoTime = timestamp || new Date(nowMs).toISOString();
        const msgId = `msg_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;

        const msgEntry = {
            id: msgId,
            phone: cleanPhone,
            direction: direction === 'out' ? 'out' : 'in',
            body: textBody.slice(0, 4096),
            senderName: senderName || (direction === 'out' ? 'Store Team' : (resolvedName || `+91 ${cleanPhone}`)),
            source: source || 'whatsapp',
            messageType: messageType || 'chat',
            waMessageId: waMessageId || '',
            status: 'delivered',
            timestamp: isoTime,
            createdAtMs: nowMs
        };

        existing.customerName = resolvedName || existing.customerName || '';
        existing.lastMessage = msgEntry.body;
        existing.lastDirection = msgEntry.direction;
        existing.lastTimestamp = isoTime;
        existing.lastUpdatedMs = nowMs;
        existing.unreadCount = msgEntry.direction === 'in' ? (Number(existing.unreadCount) || 0) + 1 : 0;
        existing.status = 'open';
        existing.messages = [...(Array.isArray(existing.messages) ? existing.messages : []), msgEntry].slice(-200);

        inbox.threads[cleanPhone] = existing;
        saveInbox(inbox);

        await syncMessageToFirestore(existing, msgEntry);
        return { thread: existing, message: msgEntry };
    }

    // Internal webhook called by whatsapp_gateway on port 3000
    router.post('/log', async (req, res) => {
        try {
            const saved = await recordInboxMessage(req.body || {});
            if (!saved) {
                return res.status(400).json({ success: false, error: 'Valid phone and message body required.' });
            }
            return res.json({ success: true, thread: saved.thread, message: saved.message, deduplicated: !!saved.deduplicated });
        } catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });

    // List all customer conversation threads (most recent first)
    router.get('/threads', (req, res) => {
        try {
            const inbox = loadInbox();
            const threads = Object.values(inbox.threads || {})
                .map(t => ({
                    phone: t.phone,
                    customerName: t.customerName || '',
                    lastMessage: t.lastMessage || '',
                    lastDirection: t.lastDirection || 'in',
                    lastTimestamp: t.lastTimestamp || '',
                    lastUpdatedMs: t.lastUpdatedMs || 0,
                    unreadCount: Number(t.unreadCount) || 0,
                    status: t.status || 'open',
                    messageCount: Array.isArray(t.messages) ? t.messages.length : 0
                }))
                .sort((a, b) => (b.lastUpdatedMs || 0) - (a.lastUpdatedMs || 0));

            const totalUnread = threads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
            res.json({ success: true, totalUnread, threads });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Get message history for a specific customer phone
    router.get('/threads/:phone', (req, res) => {
        try {
            const cleanPhone = normalizePhone10(req.params.phone);
            if (!cleanPhone) {
                return res.status(400).json({ success: false, error: 'Valid 10-digit phone number required.' });
            }
            const inbox = loadInbox();
            const thread = inbox.threads[cleanPhone];
            if (!thread) {
                return res.json({ success: true, phone: cleanPhone, customerName: '', unreadCount: 0, messages: [] });
            }
            res.json({
                success: true,
                phone: thread.phone,
                customerName: thread.customerName || '',
                unreadCount: Number(thread.unreadCount) || 0,
                messages: Array.isArray(thread.messages) ? thread.messages : []
            });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Send a manual reply from Desktop CRM (Owner/Manager only)
    router.post('/reply', async (req, res) => {
        try {
            const { phone, message, customerName = '', senderRole = 'owner', senderName = 'Store Manager' } = req.body || {};
            if (senderRole && !['owner', 'manager'].includes(String(senderRole).toLowerCase())) {
                return res.status(403).json({ success: false, error: 'Only Owner or Manager can reply to WhatsApp chats.' });
            }
            const cleanPhone = normalizePhone10(phone);
            const cleanMsg = String(message || '').trim();
            if (!cleanPhone || !cleanMsg) {
                return res.status(400).json({ success: false, error: 'Valid 10-digit phone and reply message are required.' });
            }

            const gwRes = await fetchImpl(gatewaySendUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    number: `91${cleanPhone}`,
                    message: cleanMsg,
                    customerName,
                    isManualReply: true,
                    skipCheckoutPoll: true,
                    source: 'crm_reply'
                })
            });
            const gwData = await gwRes.json().catch(() => ({}));
            if (!gwRes.ok || gwData?.success === false) {
                return res.status(gwRes.status || 502).json({
                    success: false,
                    error: gwData?.error || 'WhatsApp Gateway could not deliver reply.'
                });
            }

            // Ensure thread reflects senderName if gateway didn't attach it
            const inbox = loadInbox();
            const thread = inbox.threads[cleanPhone] || null;
            return res.json({
                success: true,
                phone: cleanPhone,
                senderName,
                thread
            });
        } catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });

    // Mark a thread as read
    router.post('/mark-read', async (req, res) => {
        try {
            const cleanPhone = normalizePhone10(req.body?.phone);
            if (!cleanPhone) {
                return res.status(400).json({ success: false, error: 'Valid 10-digit phone required.' });
            }
            const inbox = loadInbox();
            const thread = inbox.threads[cleanPhone];
            if (thread) {
                thread.unreadCount = 0;
                inbox.threads[cleanPhone] = thread;
                saveInbox(inbox);
                const db = getFirestoreDb();
                if (db) {
                    const { storeId } = resolveStoreIdentity();
                    await db.collection('stores').doc(storeId || 'DEMO_STORE_001')
                        .collection('whatsapp_threads').doc(cleanPhone)
                        .set({ unreadCount: 0 }, { merge: true }).catch(() => {});
                }
            }
            res.json({ success: true, phone: cleanPhone });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Get or update WhatsApp Option-4 Offers text + active promotions
    router.get('/offers-config', (req, res) => {
        try {
            const cfg = loadConfig ? loadConfig() : {};
            const promotions = cfg?.promotions || {};
            return res.json({
                success: true,
                whatsappOffersText: String(promotions.whatsappOffersText || ''),
                storeAnnouncement: String(promotions.storeAnnouncement || ''),
                promotions
            });
        } catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/offers-config', async (req, res) => {
        try {
            if (!loadConfig || !saveConfig) {
                return res.status(500).json({ success: false, error: 'Config manager unavailable' });
            }
            const { whatsappOffersText = '', storeAnnouncement } = req.body || {};
            const existing = loadConfig();
            const nextPromotions = {
                ...(existing.promotions || {}),
                whatsappOffersText: String(whatsappOffersText || '').trim()
            };
            if (storeAnnouncement !== undefined) {
                nextPromotions.storeAnnouncement = String(storeAnnouncement || '').trim();
            }
            const saved = saveConfig({ promotions: nextPromotions });
            if (!saved?.success) {
                return res.status(500).json({ success: false, error: saved?.error || 'Failed to save config' });
            }

            const db = getFirestoreDb();
            if (db) {
                const { storeId } = resolveStoreIdentity();
                await db.collection('stores').doc(storeId || 'DEMO_STORE_001')
                    .collection('data').doc('store_config')
                    .set({ promotions: nextPromotions, lastUpdated: new Date().toISOString() }, { merge: true })
                    .catch(() => {});
            }

            return res.json({ success: true, promotions: nextPromotions });
        } catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });

    return router;
}

module.exports = {
    createWhatsAppInboxRouter,
    normalizePhone10
};
