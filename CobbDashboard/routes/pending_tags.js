const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { sql, createRequest } = require('../db');
const { resolveStoreIdentity } = require('../store_identity');
const { readJsonSafe, writeJsonAtomic, createDailyBackupSnapshot } = require('../json_storage');

const TAGS_FILE = path.join(__dirname, '..', 'pending_tags.json');
const BACKUP_FILE = path.join(__dirname, '..', 'pending_tags.backup.json');
const AUDIT_LOG_FILE = path.join(__dirname, '..', 'pending_tags_audit.jsonl');

// --- Firestore Cloud Sync Initialization (for Phone Link) ---
let firestoreDb = null;
try {
    firestoreDb = require('../firebase_compat').getFirebaseClient().db;
} catch (e) {
    console.warn('[PENDING TAGS] Firestore init warning:', e.message);
}

// --- Async Mutex Lock (Prevents concurrent read/write races between background interval, sync & add) ---
let tagsLockChain = Promise.resolve();
function withTagsLock(fn) {
    const wrapped = () => Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Tags lock timeout')), 6000))
    ]);
    const next = tagsLockChain.then(wrapped, wrapped);
    tagsLockChain = next.catch(() => { });
    return next;
}

let lastCloudBackupDay = '';
function getLocalDayKey() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().split('T')[0];
}

async function syncDailyCloudBackup(tags, force = false) {
    const dayKey = getLocalDayKey();
    if (!force && lastCloudBackupDay === dayKey) return { skipped: true, dayKey };

    const safeTags = Array.isArray(tags) ? tags : [];
    const baseDir = path.join(__dirname, '..');
    createDailyBackupSnapshot(baseDir, ['pending_tags.json', 'pending_tags_audit.jsonl', 'damage_records.json', 'holds.json']);

    if (!firestoreDb) {
        lastCloudBackupDay = dayKey;
        return { skipped: false, dayKey, cloudSaved: false };
    }

    try {
        const activeStoreId = resolveStoreIdentity().storeId;
        const payload = buildCloudTagsPayload(safeTags);
        await firestoreDb
            .collection('stores')
            .doc(activeStoreId)
            .collection('data')
            .doc(`pending_tags_backup_${dayKey}`)
            .set({
                backupDate: dayKey,
                tags: payload,
                totalCount: safeTags.length,
                activeCount: safeTags.filter(t => t.status === 'active').length,
                createdAt: new Date().toISOString(),
            }, { merge: true });
        lastCloudBackupDay = dayKey;
        return { skipped: false, dayKey, cloudSaved: true, totalCount: safeTags.length };
    } catch (e) {
        console.warn('[PENDING TAGS] Cloud daily backup warning:', e.message);
        return { skipped: false, dayKey, cloudSaved: false, error: e.message };
    }
}

// --- Immutable Audit Logger ---
function appendAuditLog(event, details = {}) {
    try {
        const entry = {
            ts: new Date().toISOString(),
            event,
            ...details
        };
        fs.appendFileSync(AUDIT_LOG_FILE, JSON.stringify(entry) + '\n', 'utf8');
    } catch (e) { }
}

// --- Preserves 100% of active tags (never sliced) + latest 250 historical billed tags ---
function buildCloudTagsPayload(tags) {
    const list = Array.isArray(tags) ? tags : [];
    const nonVoid = list.filter(t => t && t.status !== 'void');
    const active = nonVoid.filter(t => t.status === 'active');
    const billed = nonVoid.filter(t => t.status !== 'active').slice(-250);
    const keepIds = new Set([...active.map(t => t.id), ...billed.map(t => t.id)]);
    return nonVoid.filter(t => keepIds.has(t.id));
}

// --- Atomic File Read / Write Helpers ---
function readTags() {
    try {
        if (!fs.existsSync(TAGS_FILE)) return [];
        const raw = fs.readFileSync(TAGS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        try {
            if (fs.existsSync(BACKUP_FILE)) {
                const rawBak = fs.readFileSync(BACKUP_FILE, 'utf8');
                const parsedBak = JSON.parse(rawBak);
                return Array.isArray(parsedBak) ? parsedBak : [];
            }
        } catch (bakErr) { }
        return [];
    }
}

function writeTags(tags) {
    try {
        const safeTags = Array.isArray(tags) ? tags : [];
        // Keep a rolling safety backup of previous state when tags exist
        if (fs.existsSync(TAGS_FILE)) {
            try {
                fs.copyFileSync(TAGS_FILE, BACKUP_FILE);
            } catch (bakErr) { }
        }

        writeJsonAtomic(TAGS_FILE, safeTags, { backup: false });

        // Sync ALL active tags + latest 250 history to Cloud Firestore for Phone Link
        if (firestoreDb) {
            try {
                const cloudPayload = buildCloudTagsPayload(safeTags);
                const activeStoreId = resolveStoreIdentity().storeId;
                firestoreDb.collection('stores').doc(activeStoreId).collection('data').doc('pending_tags').set({
                    tags: cloudPayload,
                    activeCount: safeTags.filter(t => t.status === 'active').length,
                    lastUpdated: new Date().toISOString()
                }, { merge: true }).catch(() => { });
            } catch (e) { }
        }
    } catch (err) {
        console.error('[PENDING TAGS] Error saving tags:', err.message);
    }
}

function generateId() {
    return 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

// --- Barcode Normalization & Duplication Prevention Helpers ---
function normalizeBarcode(val) {
    if (!val) return '';
    return String(val).trim().toUpperCase();
}

function cleanBarcodeDigits(val) {
    const norm = normalizeBarcode(val).replace(/[\s\-_]/g, '');
    if (/^0+$/.test(norm)) return '0';
    return norm.replace(/^0+/, '');
}

function isBarcodeDuplicate(b1, b2) {
    const s1 = normalizeBarcode(b1);
    const s2 = normalizeBarcode(b2);
    if (!s1 || !s2) return false;
    if (s1 === s2) return true;

    const c1 = cleanBarcodeDigits(b1);
    const c2 = cleanBarcodeDigits(b2);
    if (c1 && c2 && c1 === c2) return true;

    return false;
}

// --- Timezone-Safe POS Date Parser (+05:30 IST default for naive SQL DATETIME) ---
function parsePosTimeMs(dtStr) {
    if (!dtStr) return NaN;
    if (dtStr instanceof Date) return dtStr.getTime();
    const s = String(dtStr).trim();
    if (!s) return NaN;
    if (!s.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(s)) {
        return new Date(s + '+05:30').getTime();
    }
    return new Date(s).getTime();
}

// --- Failproof Bidirectional Cloud Merge (Prevents losing tags added offline or via Phone Link) ---
function mergeTagsList(localTags = [], cloudTags = []) {
    const merged = [...localTags];
    const localById = new Map();
    const localActiveBarcodes = new Set();

    for (let i = 0; i < merged.length; i++) {
        const t = merged[i];
        if (!t || !t.id) continue;
        localById.set(t.id, i);
        if (t.status === 'active' && t.barcode) {
            localActiveBarcodes.add(cleanBarcodeDigits(t.barcode));
        }
    }

    let mergedFromCloudCount = 0;
    const mergedTagBarcodes = [];

    for (const cTag of (cloudTags || [])) {
        if (!cTag || !cTag.id) continue;
        if (localById.has(cTag.id)) {
            // Preserve newer explicit user changes from Phone Link (e.g., hold/manual mark-billed)
            const idx = localById.get(cTag.id);
            const lTag = merged[idx];
            const cUpdated = new Date(cTag.updatedAt || cTag.resolvedAt || cTag.holdCreatedAt || cTag.createdAt || 0).getTime();
            const lUpdated = new Date(lTag.updatedAt || lTag.voidedAt || lTag.resolvedAt || lTag.holdCreatedAt || lTag.createdAt || 0).getTime();
            if (lTag.status !== 'void' && cTag.status !== 'void' && cUpdated > lUpdated) {
                // Only update metadata or manual actions; never let stale cloud overwrite local active->billed POS sync unless cloud explicitly has a manual update
                if (cTag.manualRestoreAt && (!lTag.manualRestoreAt || new Date(cTag.manualRestoreAt) > new Date(lTag.manualRestoreAt))) {
                    merged[idx] = { ...lTag, ...cTag };
                } else if (lTag.status === 'active' && (Boolean(cTag.holdForCustomer) !== Boolean(lTag.holdForCustomer) || cTag.holdBatchId !== lTag.holdBatchId)) {
                    merged[idx] = {
                        ...lTag,
                        holdForCustomer: Boolean(cTag.holdForCustomer),
                        holdBatchId: cTag.holdBatchId || null,
                        holdCustomerName: cTag.holdCustomerName || null,
                        holdCustomerPhone: cTag.holdCustomerPhone || null,
                        holdBagNo: cTag.holdBagNo || null,
                        holdNotes: cTag.holdNotes || null,
                        holdCreatedAt: cTag.holdCreatedAt || null,
                        updatedAt: cTag.updatedAt || new Date().toISOString()
                    };
                }
            }
            continue;
        }

        // Never resurrect voided tags
        if (cTag.status === 'void') continue;

        // Prevent duplicate active barcode if already present locally
        const cleanBc = cTag.barcode ? cleanBarcodeDigits(cTag.barcode) : '';
        if (cTag.status === 'active' && cleanBc && localActiveBarcodes.has(cleanBc)) {
            continue;
        }

        merged.push(cTag);
        localById.set(cTag.id, merged.length - 1);
        if (cTag.status === 'active' && cleanBc) {
            localActiveBarcodes.add(cleanBc);
        }
        mergedFromCloudCount++;
        mergedTagBarcodes.push(cTag.barcode || cTag.id);
    }

    if (mergedFromCloudCount > 0) {
        appendAuditLog('CLOUD_MERGE_RECOVERED', { count: mergedFromCloudCount, barcodes: mergedTagBarcodes });
        console.log(`[PENDING TAGS CLOUD-MERGE] Safely merged ${mergedFromCloudCount} tag(s) from Firestore:`, mergedTagBarcodes.join(', '));
    }

    return { merged, mergedFromCloudCount, mergedTagBarcodes };
}

async function mergeTagsWithCloud(localTags) {
    if (!firestoreDb) {
        return { tags: localTags, mergedFromCloudCount: 0, cloudChanged: false };
    }
    try {
        const activeStoreId = resolveStoreIdentity().storeId;
        const snap = await Promise.race([
            firestoreDb.collection('stores').doc(activeStoreId).collection('data').doc('pending_tags').get(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore merge timeout')), 2500))
        ]);
        if (!snap || !snap.exists) {
            return { tags: localTags, mergedFromCloudCount: 0, cloudChanged: false };
        }
        const data = snap.data() || {};
        const cloudTags = Array.isArray(data.tags) ? data.tags : [];
        if (cloudTags.length === 0) {
            return { tags: localTags, mergedFromCloudCount: 0, cloudChanged: false };
        }
        const { merged, mergedFromCloudCount } = mergeTagsList(localTags, cloudTags);
        return {
            tags: merged,
            mergedFromCloudCount,
            cloudChanged: mergedFromCloudCount > 0
        };
    } catch (e) {
        console.warn('[PENDING TAGS] Cloud merge check warning:', e.message);
        return { tags: localTags, mergedFromCloudCount: 0, cloudChanged: false };
    }
}

// --- Failproof Automatic Billed Detection & Cancelled-Bill Recovery against SQL Server ---
// Ultra-lightweight & zero-impact on POS billing software:
// 1. SET DEADLOCK_PRIORITY LOW & READ UNCOMMITTED so billing cashier transactions ALWAYS take priority.
// 2. Only checks tags auto-resolved within the last 24 hours for cancelled bills (max 25 bills).
// 3. Only queries active tags against POS (skips SQL completely if 0 active tags).
// 4. Clamps search window to earliest active tag creation (max 7 days, not 30 days).
// 5. Historical billed tags are NEVER re-scanned in bulk, eliminating full table scans.
async function checkAndResolveBilledTags(tags, customQueryFn = null) {
    const runQuery = customQueryFn || ((q) => sql.query(q));
    const resolvedTags = [];
    const restoredTags = [];
    let changed = false;

    try {
        // STEP A: Auto-restore recent (last 24h) auto-resolved tags if their POS bill was later CANCELLED (m.CANCELLED = 1)
        const oneDayAgo = Date.now() - (24 * 3600 * 1000);
        const recentAutoResolved = tags.filter(t =>
            t.status === 'billed' &&
            t.autoResolved === true &&
            t.billedInBillNo &&
            t.resolvedAt &&
            new Date(t.resolvedAt).getTime() >= oneDayAgo
        );

        if (recentAutoResolved.length > 0) {
            const billNos = [...new Set(recentAutoResolved.map(t => String(t.billedInBillNo).trim()).filter(Boolean))].slice(0, 30);
            if (billNos.length > 0) {
                const formattedBills = billNos.map(b => `'${b.replace(/'/g, "''")}'`).join(',');
                const cancelCheckSql = `
                    SET DEADLOCK_PRIORITY LOW;
                    SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
                    SELECT RTRIM(CM_NO) as BillNo, CANCELLED as Cancelled
                    FROM CMM01106 WITH (NOLOCK)
                    WHERE RTRIM(CM_NO) IN (${formattedBills});
                `;
                const cancelRes = await runQuery(cancelCheckSql);
                const billStatusMap = new Map();
                for (const row of (cancelRes.recordset || [])) {
                    billStatusMap.set(String(row.BillNo || '').trim(), Boolean(row.Cancelled));
                }

                for (const t of recentAutoResolved) {
                    const bNo = String(t.billedInBillNo || '').trim();
                    if (billStatusMap.get(bNo) === true) {
                        t.status = 'active';
                        t.restoredFromCancelledBill = bNo;
                        t.restoredAt = new Date().toISOString();
                        t.billedInBillNo = null;
                        t.billedAt = null;
                        t.billedNet = null;
                        t.autoResolved = false;
                        changed = true;
                        restoredTags.push({ id: t.id, barcode: t.barcode, articleName: t.articleName, cancelledBillNo: bNo });
                        appendAuditLog('AUTO_RESTORED_CANCELLED_BILL', { tagId: t.id, barcode: t.barcode, cancelledBillNo: bNo });
                        console.log(`[PENDING TAGS AUTO-RESTORED] Tag ${t.barcode} (${t.articleName}) restored to active because Bill ${bNo} was CANCELLED!`);
                    }
                }
            }
        }

        // STEP B: Verify active pending tags against POS bills (skips SQL if no active tags exist)
        const activeTags = tags.filter(t => t.status === 'active' && t.barcode);
        if (activeTags.length === 0) {
            return { changed, resolvedTags, restoredTags };
        }

        // Include raw trimmed, clean (stripped leading 0s), and 10-digit zero-padded variants for SQL lookup
        const barcodeVariants = new Set();
        let earliestActiveMs = Date.now();
        for (const t of activeTags) {
            const raw = String(t.barcode).trim();
            const clean = cleanBarcodeDigits(raw);
            barcodeVariants.add(raw);
            if (clean) barcodeVariants.add(clean);
            if (raw.length < 10 && /^\d+$/.test(raw)) {
                barcodeVariants.add(raw.padStart(10, '0'));
            }
            const cMs = new Date(t.createdAt).getTime();
            if (Number.isFinite(cMs) && cMs < earliestActiveMs) {
                earliestActiveMs = cMs;
            }
        }

        // Calculate days to look back based on oldest active tag (clamped between 1 and 7 days)
        const daysBack = Math.min(7, Math.max(1, Math.ceil((Date.now() - earliestActiveMs) / (24 * 3600 * 1000)) + 1));
        const formattedIn = [...barcodeVariants].map(b => `'${b.replace(/'/g, "''")}'`).join(',');
        const query = `
            SET DEADLOCK_PRIORITY LOW;
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
            SELECT 
                RTRIM(d.PRODUCT_CODE) as Barcode,
                RTRIM(m.CM_NO) as BillNo,
                CONVERT(varchar, m.CM_TIME, 126) as BillTime,
                ISNULL(m.CANCELLED, 0) as Cancelled,
                ISNULL(d.NET, 0) as BilledNet,
                ISNULL(d.MRP, 0) as BilledMRP,
                ISNULL(d.discount_percentage, 0) as BilledDiscountPct,
                ISNULL(d.QUANTITY, 0) as BilledQty
            FROM CMD01106 d WITH (NOLOCK)
            JOIN CMM01106 m WITH (NOLOCK) ON d.CM_ID = m.CM_ID
            WHERE RTRIM(d.PRODUCT_CODE) IN (${formattedIn})
              AND m.CM_TIME >= DATEADD(day, -${daysBack}, GETDATE())
            ORDER BY m.CM_TIME DESC;
        `;

        const result = await runQuery(query);
        const rows = result.recordset || [];
        if (rows.length === 0) {
            return { changed, resolvedTags, restoredTags };
        }

        // Track remaining unclaimed positive bill slots per (BillNo + cleanBarcode)
        // First deduct any tags ALREADY marked billed in that exact BillNo + Barcode
        const billSlotRemaining = new Map();
        for (const r of rows) {
            if (!r.Cancelled && Number(r.BilledQty || 0) > 0) {
                const key = `${String(r.BillNo).trim()}::${cleanBarcodeDigits(r.Barcode)}`;
                billSlotRemaining.set(key, (billSlotRemaining.get(key) || 0) + Number(r.BilledQty));
            }
        }
        for (const existingBilled of tags) {
            if (existingBilled.status === 'billed' && existingBilled.billedInBillNo && existingBilled.barcode) {
                const key = `${String(existingBilled.billedInBillNo).trim()}::${cleanBarcodeDigits(existingBilled.barcode)}`;
                if (billSlotRemaining.has(key)) {
                    billSlotRemaining.set(key, Math.max(0, billSlotRemaining.get(key) - 1));
                }
            }
        }

        for (const tag of activeTags) {
            const tagBarcode = String(tag.barcode).trim();
            const cleanTagBc = cleanBarcodeDigits(tagBarcode);
            const tagCreatedMs = new Date(tag.createdAt).getTime();
            if (!Number.isFinite(tagCreatedMs)) continue;

            // Gather ALL non-cancelled rows (sales AND returns) for this barcode after tag creation
            const postCreationRows = rows.filter(r => {
                if (r.Cancelled) return false;
                if (!isBarcodeDuplicate(r.Barcode, tagBarcode)) return false;
                const billMs = parsePosTimeMs(r.BillTime);
                if (!Number.isFinite(billMs)) return false;
                return billMs >= (tagCreatedMs - 3000); // max 3s clock skew tolerance
            });

            if (postCreationRows.length === 0) continue;

            // Net billed quantity since tag was created MUST be >= 1
            // If item was billed (+1) and immediately returned/exchanged (-1), netQty = 0 -> DO NOT RESOLVE!
            const netQtyAfterTag = postCreationRows.reduce((sum, r) => sum + Number(r.BilledQty || 0), 0);
            if (netQtyAfterTag <= 0) continue;

            // Find an unclaimed positive sale row (prefer newest valid sale row with available slot)
            const match = postCreationRows.find(r => {
                if (Number(r.BilledQty || 0) <= 0) return false;
                const key = `${String(r.BillNo).trim()}::${cleanTagBc}`;
                return (billSlotRemaining.get(key) || 0) >= 1;
            });

            if (match) {
                const slotKey = `${String(match.BillNo).trim()}::${cleanTagBc}`;
                billSlotRemaining.set(slotKey, Math.max(0, (billSlotRemaining.get(slotKey) || 1) - 1));

                tag.status = 'billed';
                tag.billedInBillNo = match.BillNo;
                tag.billedAt = match.BillTime;
                tag.billedNet = match.BilledNet;
                tag.billedMRP = match.BilledMRP;
                tag.autoResolved = true;
                tag.resolvedAt = new Date().toISOString();
                changed = true;
                resolvedTags.push({
                    id: tag.id,
                    barcode: tag.barcode,
                    articleName: tag.articleName,
                    billNo: match.BillNo,
                    billTime: match.BillTime,
                    netQtyAfterTag
                });
                appendAuditLog('AUTO_RESOLVED_BILLED', {
                    tagId: tag.id,
                    barcode: tag.barcode,
                    billNo: match.BillNo,
                    billTime: match.BillTime,
                    tagCreatedAt: tag.createdAt,
                    netQtyAfterTag
                });
                console.log(`[PENDING TAGS AUTO-RESOLVED] Tag ${tag.barcode} (${tag.articleName}) verified billed in ${match.BillNo} (netQty=${netQtyAfterTag})!`);
            }
        }

        return { changed, resolvedTags, restoredTags };
    } catch (err) {
        console.warn('[PENDING TAGS] Error checking billed tags:', err.message);
        return { changed: false, resolvedTags: [], restoredTags: [], error: err.message };
    }
}

// Background auto-resolver runs every 20 seconds WITHOUT holding withTagsLock across slow SQL/cloud I/O
const PENDING_SYNC_STALE_MS = 20000; // 20 seconds stale threshold
let pendingReconcilePromise = null;
let lastPendingSyncAt = 0;
let lastPendingSyncMeta = {
    resolvedTags: [],
    restoredTags: [],
    mergedFromCloudCount: 0,
    syncedAt: null
};

async function runPendingTagsReconcile({ forceSync = false } = {}) {
    if (pendingReconcilePromise) {
        return pendingReconcilePromise;
    }

    pendingReconcilePromise = (async () => {
        try {
            const snapshotTags = await withTagsLock(() => readTags());
            const cloudRes = await mergeTagsWithCloud(snapshotTags);
            const cloudTags = cloudRes.tags;
            const mergedFromCloudCount = cloudRes.mergedFromCloudCount || 0;

            const hasActiveTags = cloudTags.some(t => t.status === 'active' && t.barcode);
            const hasRecentAutoResolved = cloudTags.some(
                t => t.status === 'billed' && t.autoResolved && (Date.now() - new Date(t.resolvedAt || 0).getTime()) < 86400000
            );

            let posChanged = false;
            let resolvedTags = [];
            let restoredTags = [];

            if (forceSync || hasActiveTags || hasRecentAutoResolved) {
                // Work on a cloned snapshot outside the file mutex so live adds/edits are never blocked
                const workingCopy = JSON.parse(JSON.stringify(cloudTags));
                const posRes = await checkAndResolveBilledTags(workingCopy);
                posChanged = posRes.changed;
                resolvedTags = posRes.resolvedTags || [];
                restoredTags = posRes.restoredTags || [];

                if (cloudRes.cloudChanged || posChanged) {
                    const resolvedById = new Map(resolvedTags.map(rt => [rt.id, workingCopy.find(t => t.id === rt.id)]));
                    const restoredById = new Map(restoredTags.map(rt => [rt.id, workingCopy.find(t => t.id === rt.id)]));

                    await withTagsLock(() => {
                        let latest = readTags();
                        if (cloudRes.cloudChanged) {
                            latest = mergeTagsList(latest, workingCopy).merged;
                        }
                        if (resolvedById.size > 0 || restoredById.size > 0) {
                            latest = latest.map(tag => {
                                if (resolvedById.has(tag.id) && resolvedById.get(tag.id)) {
                                    return resolvedById.get(tag.id);
                                }
                                if (restoredById.has(tag.id) && restoredById.get(tag.id)) {
                                    return restoredById.get(tag.id);
                                }
                                return tag;
                            });
                        }
                        writeTags(latest);
                    });
                }
            } else if (cloudRes.cloudChanged) {
                await withTagsLock(() => {
                    const latest = readTags();
                    const { merged } = mergeTagsList(latest, cloudTags);
                    writeTags(merged);
                });
            }

            lastPendingSyncAt = Date.now();
            lastPendingSyncMeta = {
                resolvedTags,
                restoredTags,
                mergedFromCloudCount,
                syncedAt: new Date(lastPendingSyncAt).toISOString()
            };
            syncDailyCloudBackup(cloudTags).catch(() => {});
        } catch (e) {
            console.warn('[PENDING TAGS] Reconcile warning:', e.message);
            lastPendingSyncAt = Date.now();
        } finally {
            pendingReconcilePromise = null;
        }
        return lastPendingSyncMeta;
    })();

    return pendingReconcilePromise;
}

const pendingSyncInterval = setInterval(() => {
    runPendingTagsReconcile().catch(() => {});
}, 20000);
if (typeof pendingSyncInterval.unref === 'function') pendingSyncInterval.unref();

// --- ROUTES ---

// GET /api/pending-tags — fast local read; non-blocking background reconcile when stale, bounded wait on ?sync=true
router.get('/', async (req, res) => {
    try {
        const forceSync = req.query.sync === 'true';
        const isStale = (Date.now() - lastPendingSyncAt) > PENDING_SYNC_STALE_MS;

        if (forceSync) {
            await Promise.race([
                runPendingTagsReconcile({ forceSync: true }),
                new Promise((resolve) => setTimeout(resolve, 5500))
            ]);
        } else if (isStale) {
            runPendingTagsReconcile().catch(() => {});
        }

        const resultPayload = await withTagsLock(async () => {
            const currentTags = readTags();
            const resolvedTags = lastPendingSyncMeta.resolvedTags || [];
            const restoredTags = lastPendingSyncMeta.restoredTags || [];
            const mergedFromCloudCount = lastPendingSyncMeta.mergedFromCloudCount || 0;

            const tags = currentTags.filter(t => t.status !== 'void');
            const activeTags = tags.filter(t => t.status === 'active');
            const billedTags = tags.filter(t => t.status === 'billed');

            // Customer Hold Batches calculation
            const customerHoldTags = activeTags.filter(t => t.holdForCustomer === true);
            const generalActiveTags = activeTags.filter(t => !t.holdForCustomer);

            const holdBatchesMap = {};
            for (const t of customerHoldTags) {
                const batchKey = t.holdBatchId || ('cust_' + (t.holdCustomerPhone || t.holdCustomerName || 'unnamed'));
                if (!holdBatchesMap[batchKey]) {
                    holdBatchesMap[batchKey] = {
                        batchId: batchKey,
                        customerName: t.holdCustomerName || t.customerName || 'Valued Customer',
                        customerPhone: t.holdCustomerPhone || t.customerPhone || '',
                        bagNo: t.holdBagNo || '',
                        notes: t.holdNotes || t.notes || '',
                        createdAt: t.holdCreatedAt || t.createdAt,
                        count: 0,
                        totalMrp: 0,
                        totalCollected: 0,
                        tags: []
                    };
                }
                holdBatchesMap[batchKey].count += 1;
                holdBatchesMap[batchKey].totalMrp += (Number(t.mrp) || 0);
                holdBatchesMap[batchKey].totalCollected += (Number(t.soldPrice) || 0);
                holdBatchesMap[batchKey].tags.push(t);
            }
            const customerHolds = Object.values(holdBatchesMap).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

            const activeMrpValue = activeTags.reduce((sum, t) => sum + (Number(t.mrp) || 0), 0);
            const activeRealizedValue = activeTags.reduce((sum, t) => sum + (Number(t.soldPrice) || 0), 0);
            const totalDiscountGiven = activeMrpValue - activeRealizedValue;
            const avgDiscountPct = activeTags.length > 0
                ? (activeTags.reduce((sum, t) => sum + (Number(t.discountPercent) || 0), 0) / activeTags.length).toFixed(1)
                : '0.0';

            // Tags billed today
            const todayStr = new Date().toISOString().split('T')[0];
            const billedTodayCount = billedTags.filter(t => {
                const dt = (t.resolvedAt || t.billedAt || '').split('T')[0];
                return dt === todayStr;
            }).length;

            // Keep 100% of active tags + latest 250 billed tags (never lose an active tag!)
            const visibleTags = buildCloudTagsPayload(tags).reverse();

            return {
                success: true,
                tags: visibleTags, // newest first
                customerHolds,
                syncReport: {
                    checkedActiveCount: activeTags.length + (forceSync || isStale ? resolvedTags.length : 0),
                    activeCountAfter: activeTags.length,
                    resolvedCount: resolvedTags.length,
                    resolvedTags,
                    restoredCount: restoredTags.length,
                    restoredTags,
                    mergedFromCloudCount,
                    cachedSync: !(forceSync || isStale),
                    syncedAt: lastPendingSyncMeta.syncedAt || new Date().toISOString()
                },
                summary: {
                    totalTags: tags.length,
                    activeCount: activeTags.length,
                    generalActiveCount: generalActiveTags.length,
                    customerHoldCount: customerHoldTags.length,
                    customerHoldBagsCount: customerHolds.length,
                    billedCount: billedTags.length,
                    activeMrpValue,
                    activeRealizedValue,
                    totalDiscountGiven,
                    avgDiscountPct,
                    billedTodayCount
                }
            };
        });

        res.json(resultPayload);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

async function verifyPosStockAndNetBilled(candidateBarcode, createReqFn = createRequest) {
    let preSqlCheck = null;
    let verifiedAvailableInPos = false;
    try {
        const cleanDigits = candidateBarcode.replace(/^0+/, '') || candidateBarcode;
        const paddedDigits = candidateBarcode.length < 10 && /^\d+$/.test(candidateBarcode) ? candidateBarcode.padStart(10, '0') : candidateBarcode;

        if (createReqFn) {
            const stockReq = createReqFn();
            stockReq.input('bc', sql.NVarChar, candidateBarcode);
            stockReq.input('cleanDigits', sql.NVarChar, cleanDigits);
            stockReq.input('paddedDigits', sql.NVarChar, paddedDigits);
            const stockRes = await stockReq.query(`
                SELECT ISNULL(SUM(quantity_in_stock), 0) as stock
                FROM PMT01106 WITH (NOLOCK)
                WHERE product_code = @bc OR product_code = @cleanDigits OR product_code = @paddedDigits
            `);
            const currentStock = Number(stockRes.recordset?.[0]?.stock || 0);

            if (currentStock > 0) {
                verifiedAvailableInPos = true;
            } else {
                const posReq = createReqFn();
                posReq.input('bc', sql.NVarChar, candidateBarcode);
                posReq.input('cleanDigits', sql.NVarChar, cleanDigits);
                posReq.input('paddedDigits', sql.NVarChar, paddedDigits);

                const billedPosRes = await posReq.query(`
                    SELECT TOP 20
                        RTRIM(d.PRODUCT_CODE) as barcode,
                        RTRIM(m.CM_NO) as billNo,
                        CONVERT(varchar, m.CM_TIME, 126) as billTime,
                        ISNULL(d.NET, 0) as netAmount,
                        ISNULL(d.QUANTITY, 0) as qty
                    FROM CMD01106 d WITH (NOLOCK)
                    JOIN CMM01106 m WITH (NOLOCK) ON d.CM_ID = m.CM_ID
                    WHERE m.CANCELLED = 0
                      AND (d.PRODUCT_CODE = @bc OR d.PRODUCT_CODE = @cleanDigits OR d.PRODUCT_CODE = @paddedDigits)
                    ORDER BY m.CM_TIME DESC
                `);

                const rows = billedPosRes.recordset || [];
                if (rows.length > 0) {
                    const netSold = rows.reduce((s, r) => s + Number(r.qty || 0), 0);
                    if (netSold > 0) {
                        const billedRow = rows.find(r => Number(r.qty || 0) > 0) || rows[0];
                        preSqlCheck = billedRow;
                    } else {
                        verifiedAvailableInPos = true;
                    }
                }
            }
        }
    } catch (sqlErr) {
        console.warn('[PendingTags check SQL POS billed error]', sqlErr.message);
    }
    return { preSqlCheck, verifiedAvailableInPos };
}

function evaluateDuplicateAndBilledState(tags, candidateBarcode, verifiedAvailableInPos = false) {
    const activeDuplicate = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, candidateBarcode));
    if (activeDuplicate) {
        return {
            statusCode: 409,
            body: {
                success: false,
                duplicate: true,
                error: `Duplicate Barcode: An active pending tag with barcode "${activeDuplicate.barcode}" (${activeDuplicate.articleName || 'Item'}, ₹${activeDuplicate.mrp || 0}) is already on the pending rack! (Tag #${activeDuplicate.id}). Similar or duplicate barcode cannot be added.`,
                existingTag: activeDuplicate
            },
            clearedReturnedBilled: []
        };
    }

    const unreturnedBilled = tags.filter(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, candidateBarcode));
    if (unreturnedBilled.length > 0) {
        if (!verifiedAvailableInPos) {
            const billedTag = unreturnedBilled[0];
            return {
                statusCode: 409,
                body: {
                    success: false,
                    duplicate: true,
                    billed: true,
                    error: `Already Billed: Barcode "${candidateBarcode}" has already been billed in POS (Bill #${billedTag.billedInBillNo || 'POS-BILL'} on ${billedTag.billedAt ? new Date(billedTag.billedAt).toLocaleDateString('en-IN') : 'earlier'})! Billed items cannot be re-added as pending tags.`,
                    existingTag: billedTag
                },
                clearedReturnedBilled: []
            };
        }
        const returnedIso = new Date().toISOString();
        for (const bt of unreturnedBilled) {
            bt.returnedToStock = true;
            bt.returnedToStockAt = returnedIso;
            bt.updatedAt = returnedIso;
        }
        return { statusCode: 200, body: null, clearedReturnedBilled: unreturnedBilled };
    }

    return { statusCode: 200, body: null, clearedReturnedBilled: [] };
}

// POST /api/pending-tags/add — create a new pending tag (protected by mutex + cloud merge + net-billed guard)
router.post('/add', async (req, res) => {
    try {
        const {
            barcode,
            articleNo = '',
            articleName = 'Apparel Item',
            size = 'Free',
            color = 'Standard',
            section = 'General',
            mrp = 0,
            discountPercent = 50,
            soldPrice = 0,
            customerName = '',
            customerPhone = '',
            salesperson = 'Cashier',
            notes = ''
        } = req.body;

        const candidateBarcode = String(barcode || articleNo || '').trim();
        if (!candidateBarcode) {
            return res.status(400).json({ success: false, error: 'Barcode or Article No is required' });
        }

        const forceAdd = Boolean(req.body.forceAdd || req.body.forceRestock);

        // 1. Live SQL Server stock & net-billed check:
        // Only block if physical stock in PMT01106 <= 0 AND net billed qty > 0 AND not forceAdd.
        let preSqlCheck = null;
        let verifiedAvailableInPos = false;
        if (!forceAdd) {
            try {
                const check = await Promise.race([
                    verifyPosStockAndNetBilled(candidateBarcode),
                    new Promise(resolve => setTimeout(() => resolve({ preSqlCheck: null, verifiedAvailableInPos: false }), 2000))
                ]);
                preSqlCheck = check.preSqlCheck;
                verifiedAvailableInPos = check.verifiedAvailableInPos;
            } catch (checkErr) {
                console.warn('[PENDING TAGS ADD] Live SQL check warning:', checkErr.message);
            }
        }

        if (preSqlCheck && !forceAdd) {
            return res.status(409).json({
                success: false,
                duplicate: true,
                billed: true,
                error: `Already Billed in POS: Barcode "${candidateBarcode}" was already billed in POS (Bill #${preSqlCheck.billNo} on ${new Date(preSqlCheck.billTime).toLocaleDateString('en-IN')})! Cannot add an already billed item as a pending tag.`,
                billedInfo: preSqlCheck
            });
        }

        const outcome = await withTagsLock(async () => {
            const tags = readTags();

            // Duplication & Billed Prevention in existing tags
            const guardResult = evaluateDuplicateAndBilledState(tags, candidateBarcode, verifiedAvailableInPos || forceAdd);
            if (guardResult.statusCode !== 200 && !forceAdd) {
                return { statusCode: guardResult.statusCode, body: guardResult.body };
            }
            for (const bt of (guardResult.clearedReturnedBilled || [])) {
                appendAuditLog('MARKED_RETURNED_TO_STOCK', {
                    tagId: bt.id,
                    barcode: bt.barcode,
                    previousBillNo: bt.billedInBillNo,
                    reason: 'Verified back in POS stock / netSold <= 0 on re-add'
                });
            }

            const now = new Date();
            const numMrp = parseFloat(mrp) || 0;
            const numDisc = parseFloat(discountPercent) || 0;
            const calculatedSold = parseFloat(soldPrice) || (numMrp > 0 ? Math.round(numMrp * (1 - (numDisc / 100))) : 0);

            const newTag = {
                id: generateId(),
                barcode: String(barcode || articleNo).trim(),
                articleNo: String(articleNo || '').trim(),
                articleName: String(articleName || 'Apparel Item').trim(),
                size: String(size || 'Free').trim().toUpperCase(),
                color: String(color || 'Standard').trim(),
                section: String(section || 'General').trim(),
                mrp: numMrp,
                discountPercent: numDisc,
                soldPrice: calculatedSold,
                savings: Math.max(0, numMrp - calculatedSold),
                customerName: String(customerName || '').trim(),
                customerPhone: String(customerPhone || '').replace(/[^0-9]/g, '').slice(-10),
                salesperson: String(salesperson || 'Cashier').trim(),
                notes: String(notes || '').trim(),
                holdForCustomer: Boolean(req.body.holdForCustomer),
                holdCustomerName: String(req.body.holdCustomerName || customerName || '').trim(),
                holdCustomerPhone: String(req.body.holdCustomerPhone || customerPhone || '').replace(/[^0-9]/g, '').slice(-10),
                holdBagNo: String(req.body.holdBagNo || '').trim(),
                holdBatchId: String(req.body.holdBatchId || '').trim() || (req.body.holdForCustomer ? ('hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5)) : null),
                holdNotes: String(req.body.holdNotes || notes || '').trim(),
                holdCreatedAt: req.body.holdForCustomer ? now.toISOString() : null,
                status: 'active', // Always starts 'active' once verified unbilled above
                createdAt: now.toISOString(),
                updatedAt: now.toISOString(),
                date: now.toISOString().split('T')[0],
                billedInBillNo: null,
                billedAt: null,
                autoResolved: false
            };

            tags.push(newTag);
            writeTags(tags);
            appendAuditLog('TAG_ADDED', { tagId: newTag.id, barcode: newTag.barcode, articleName: newTag.articleName, mrp: newTag.mrp });

            return {
                statusCode: 200,
                body: {
                    success: true,
                    message: 'Pending tag added successfully.',
                    tag: newTag
                }
            };
        });

        res.status(outcome.statusCode).json(outcome.body);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/batch-add — Add multiple pending tags (and optionally move existing rack tags into a hold bag) in one atomic batch
router.post('/batch-add', async (req, res) => {
    try {
        const { items = [], existingRackTagIds = [], shared = {} } = req.body;
        const hasNewItems = Array.isArray(items) && items.length > 0;
        const hasRackMoves = Array.isArray(existingRackTagIds) && existingRackTagIds.length > 0;
        if (!hasNewItems && !hasRackMoves) {
            return res.status(400).json({ success: false, error: 'items or existingRackTagIds is required' });
        }

        // Pre-check live POS stock & net-billed state in parallel batches of 6 before acquiring lock
        const posChecks = new Map();
        const uniqueBarcodes = [];
        for (const item of (Array.isArray(items) ? items : [])) {
            const normBarcode = normalizeBarcode(item.barcode || item.articleNo || '');
            if (normBarcode && !posChecks.has(normBarcode)) {
                posChecks.set(normBarcode, null);
                uniqueBarcodes.push(normBarcode);
            }
        }
        const BATCH_CONCURRENCY = 6;
        for (let i = 0; i < uniqueBarcodes.length; i += BATCH_CONCURRENCY) {
            const chunk = uniqueBarcodes.slice(i, i + BATCH_CONCURRENCY);
            await Promise.all(chunk.map(async (normBarcode) => {
                try {
                    const check = await Promise.race([
                        verifyPosStockAndNetBilled(normBarcode),
                        new Promise(resolve => setTimeout(() => resolve({ preSqlCheck: null, verifiedAvailableInPos: false }), 6000))
                    ]);
                    posChecks.set(normBarcode, check);
                } catch (checkErr) {
                    posChecks.set(normBarcode, { preSqlCheck: null, verifiedAvailableInPos: false });
                }
            }));
        }

        const outcome = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const now = new Date();
            const nowIso = now.toISOString();
            const dateStr = nowIso.split('T')[0];

            let addedCount = 0;
            let movedCount = 0;
            const addedTags = [];
            const skippedItems = [];

            const sharedHold = Boolean(shared.holdForCustomer);
            const sharedBatchId = sharedHold
                ? (String(shared.holdBatchId || '').trim() || ('hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5)))
                : null;
            const sharedCustomerName = String(shared.holdCustomerName || shared.customerName || '').trim();
            const sharedCustomerPhone = String(shared.holdCustomerPhone || shared.customerPhone || '').replace(/[^0-9]/g, '').slice(-10);
            const sharedBagNo = String(shared.holdBagNo || shared.bagNo || '').trim();
            const sharedNotes = String(shared.holdNotes || shared.notes || '').trim();
            const sharedHoldCreatedAt = sharedHold ? (shared.holdCreatedAt || nowIso) : null;

            // 1. Move any existing active rack tags into this customer hold bag
            if (hasRackMoves && sharedHold) {
                for (const tag of tags) {
                    if (existingRackTagIds.includes(tag.id) && tag.status === 'active') {
                        tag.holdForCustomer = true;
                        tag.holdBatchId = sharedBatchId;
                        tag.holdCustomerName = sharedCustomerName;
                        tag.holdCustomerPhone = sharedCustomerPhone;
                        tag.holdBagNo = sharedBagNo;
                        tag.holdNotes = sharedNotes;
                        tag.holdCreatedAt = sharedHoldCreatedAt;
                        tag.updatedAt = nowIso;
                        movedCount++;
                    }
                }
            }

            // 2. Add new scanned garments
            for (const item of (Array.isArray(items) ? items : [])) {
                const normBarcode = normalizeBarcode(item.barcode || item.articleNo || '');
                if (!normBarcode) {
                    skippedItems.push({ barcode: '', reason: 'Empty barcode/article' });
                    continue;
                }

                // Check active duplicates
                const activeDup = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, normBarcode));
                if (activeDup) {
                    // If creating a customer hold and item is already on general rack, move it into this bag
                    if (sharedHold && !activeDup.holdForCustomer) {
                        activeDup.holdForCustomer = true;
                        activeDup.holdBatchId = sharedBatchId;
                        activeDup.holdCustomerName = sharedCustomerName;
                        activeDup.holdCustomerPhone = sharedCustomerPhone;
                        activeDup.holdBagNo = sharedBagNo;
                        activeDup.holdNotes = sharedNotes;
                        activeDup.holdCreatedAt = sharedHoldCreatedAt;
                        activeDup.updatedAt = nowIso;
                        movedCount++;
                        continue;
                    }
                    skippedItems.push({ barcode: normBarcode, reason: activeDup.holdForCustomer ? 'Already in a customer hold bag' : 'Duplicate active tag' });
                    continue;
                }

                const posCheck = posChecks.get(normBarcode) || { preSqlCheck: null, verifiedAvailableInPos: false };
                if (posCheck.preSqlCheck) {
                    skippedItems.push({ barcode: normBarcode, reason: `Already billed in POS (Bill #${posCheck.preSqlCheck.billNo})` });
                    continue;
                }

                const guardResult = evaluateDuplicateAndBilledState(tags, normBarcode, posCheck.verifiedAvailableInPos);
                if (guardResult.statusCode !== 200) {
                    skippedItems.push({
                        barcode: normBarcode,
                        reason: guardResult.body?.billed ? 'Already billed tag' : 'Duplicate active tag'
                    });
                    continue;
                }

                const mrp = parseFloat(item.mrp || 0);
                const discountPercent = parseFloat(item.discountPercent !== undefined ? item.discountPercent : (shared.discountPercent !== undefined ? shared.discountPercent : 60));
                const soldPrice = parseFloat(item.soldPrice !== undefined ? item.soldPrice : (mrp > 0 ? Math.round(mrp * (1 - (discountPercent / 100))) : 0));
                const isHold = item.holdForCustomer !== undefined ? Boolean(item.holdForCustomer) : sharedHold;
                const itemBatchId = isHold ? (String(item.holdBatchId || sharedBatchId || '').trim() || ('hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5))) : null;

                const newTag = {
                    id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                    barcode: normBarcode,
                    articleNo: String(item.articleNo || normBarcode).trim().toUpperCase(),
                    articleName: String(item.articleName || item.itemName || 'Apparel Item').trim(),
                    size: String(item.size || 'Free').trim().toUpperCase(),
                    color: String(item.color || 'Standard').trim(),
                    section: String(item.section || item.sectionName || 'Men Apparel').trim(),
                    mrp,
                    discountPercent,
                    soldPrice,
                    savings: Math.max(0, mrp - soldPrice),
                    customerName: String(item.customerName || shared.customerName || '').trim(),
                    customerPhone: String(item.customerPhone || shared.customerPhone || '').replace(/[^0-9]/g, '').slice(-10),
                    salesperson: String(item.salesperson || shared.salesperson || 'Cashier').trim(),
                    notes: String(item.notes || shared.notes || '').trim(),
                    holdForCustomer: isHold,
                    holdCustomerName: isHold ? String(item.holdCustomerName || sharedCustomerName || item.customerName || '').trim() : '',
                    holdCustomerPhone: isHold ? String(item.holdCustomerPhone || sharedCustomerPhone || item.customerPhone || '').replace(/[^0-9]/g, '').slice(-10) : '',
                    holdBagNo: isHold ? String(item.holdBagNo || sharedBagNo || '').trim() : '',
                    holdBatchId: itemBatchId,
                    holdNotes: isHold ? String(item.holdNotes || sharedNotes || item.notes || '').trim() : '',
                    holdCreatedAt: isHold ? (item.holdCreatedAt || sharedHoldCreatedAt || nowIso) : null,
                    status: 'active',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    date: dateStr,
                    billedInBillNo: null,
                    billedAt: null,
                    autoResolved: false
                };

                tags.unshift(newTag);
                addedTags.push(newTag);
                addedCount++;
                appendAuditLog('TAG_BATCH_ADDED', { tagId: newTag.id, barcode: newTag.barcode, mrp: newTag.mrp, soldPrice: newTag.soldPrice, holdBatchId: itemBatchId });
            }

            if (addedCount > 0 || movedCount > 0) {
                writeTags(tags);
                if (sharedHold) {
                    appendAuditLog('HOLD_CREATED', { batchId: sharedBatchId, customerName: sharedCustomerName, count: addedCount + movedCount, bagNo: sharedBagNo });
                }
            }

            return {
                addedCount,
                movedCount,
                skippedCount: skippedItems.length,
                addedTags,
                skippedItems,
                batchId: sharedBatchId
            };
        });

        res.json({
            success: true,
            message: `Batch processed ${outcome.addedCount + outcome.movedCount} tag(s) (${outcome.addedCount} added, ${outcome.movedCount} moved, ${outcome.skippedCount} skipped)`,
            ...outcome
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/batch-update-discount — Bulk update discount % for selected active tags
router.post('/batch-update-discount', async (req, res) => {
    try {
        const { tagIds, discountPercent } = req.body;
        if (!Array.isArray(tagIds) || tagIds.length === 0) {
            return res.status(400).json({ success: false, error: 'tagIds array is required' });
        }
        const numDisc = parseFloat(discountPercent);
        if (isNaN(numDisc) || numDisc < 0 || numDisc > 100) {
            return res.status(400).json({ success: false, error: 'Valid discountPercent between 0 and 100 is required' });
        }

        const outcome = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const nowIso = new Date().toISOString();
            let updatedCount = 0;

            for (const t of tags) {
                if (tagIds.includes(t.id) && t.status === 'active') {
                    t.discountPercent = numDisc;
                    const mrp = parseFloat(t.mrp || 0);
                    if (mrp > 0) {
                        t.soldPrice = Math.round(mrp * (1 - (numDisc / 100)));
                    }
                    t.updatedAt = nowIso;
                    updatedCount++;
                }
            }

            if (updatedCount > 0) {
                writeTags(tags);
                appendAuditLog('BATCH_UPDATE_DISCOUNT', { count: updatedCount, discountPercent: numDisc, tagIds });
            }

            return { updatedCount };
        });

        res.json({
            success: true,
            message: `Updated discount to ${numDisc}% for ${outcome.updatedCount} tag(s)`,
            updatedCount: outcome.updatedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/batch-mark-billed — Bulk mark multiple tags as billed
router.post('/batch-mark-billed', async (req, res) => {
    try {
        const { tagIds, billNo = 'B1G2-BATCH' } = req.body;
        if (!Array.isArray(tagIds) || tagIds.length === 0) {
            return res.status(400).json({ success: false, error: 'tagIds array is required' });
        }

        const outcome = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const nowIso = new Date().toISOString();
            let billedCount = 0;

            for (const t of tags) {
                if (tagIds.includes(t.id) && t.status === 'active') {
                    t.status = 'billed';
                    t.billedInBillNo = String(billNo).trim();
                    t.billedAt = nowIso;
                    t.autoResolved = false;
                    t.resolvedAt = nowIso;
                    t.updatedAt = nowIso;
                    billedCount++;
                }
            }

            if (billedCount > 0) {
                writeTags(tags);
                appendAuditLog('BATCH_MARK_BILLED', { count: billedCount, billNo, tagIds });
            }

            return { billedCount };
        });

        res.json({
            success: true,
            message: `Marked ${outcome.billedCount} tag(s) as billed in ${billNo}`,
            billedCount: outcome.billedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/batch-delete — Bulk void/delete multiple tags
router.post('/batch-delete', async (req, res) => {
    try {
        const { tagIds } = req.body;
        if (!Array.isArray(tagIds) || tagIds.length === 0) {
            return res.status(400).json({ success: false, error: 'tagIds array is required' });
        }

        const outcome = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const nowIso = new Date().toISOString();
            let deletedCount = 0;

            for (const t of tags) {
                if (tagIds.includes(t.id)) {
                    t.status = 'void';
                    t.voidedAt = nowIso;
                    t.updatedAt = nowIso;
                    deletedCount++;
                }
            }

            if (deletedCount > 0) {
                writeTags(tags);
                appendAuditLog('BATCH_TAGS_VOIDED', { count: deletedCount, tagIds });
            }

            return { deletedCount };
        });

        res.json({
            success: true,
            message: `Deleted ${outcome.deletedCount} tag(s)`,
            deletedCount: outcome.deletedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/:id/mark-billed — manual resolution
router.post('/:id/mark-billed', async (req, res) => {
    try {
        const { billNo = 'MANUAL-COMBO', billedAmount } = req.body;
        const result = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const tag = tags.find(t => t.id === req.params.id);
            if (!tag) return null;

            const nowIso = new Date().toISOString();
            tag.status = 'billed';
            tag.billedInBillNo = String(billNo).trim();
            tag.billedAt = nowIso;
            if (billedAmount !== undefined) tag.billedNet = parseFloat(billedAmount);
            tag.autoResolved = false;
            tag.resolvedAt = nowIso;
            tag.updatedAt = nowIso;

            writeTags(tags);
            appendAuditLog('MANUAL_MARK_BILLED', { tagId: tag.id, barcode: tag.barcode, billNo: tag.billedInBillNo });
            return tag;
        });

        if (!result) return res.status(404).json({ success: false, error: 'Tag not found' });
        res.json({ success: true, message: `Tag marked as billed in ${billNo}`, tag: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/:id/restore-active — 1-click failproof safety restore back to Active Pending
router.post('/:id/restore-active', async (req, res) => {
    try {
        const reason = String(req.body?.reason || 'Manually restored to active pending rack').trim();
        const result = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const tag = tags.find(t => t.id === req.params.id);
            if (!tag) return null;

            const prevBill = tag.billedInBillNo;
            const nowIso = new Date().toISOString();
            tag.status = 'active';
            tag.restoredFromBillNo = prevBill || null;
            tag.billedInBillNo = null;
            tag.billedAt = null;
            tag.billedNet = null;
            tag.autoResolved = false;
            tag.resolvedAt = null;
            tag.manualRestoreAt = nowIso;
            tag.updatedAt = nowIso;

            writeTags(tags);
            appendAuditLog('MANUAL_RESTORED_ACTIVE', { tagId: tag.id, barcode: tag.barcode, prevBill, reason });
            return tag;
        });

        if (!result) return res.status(404).json({ success: false, error: 'Tag not found' });
        res.json({ success: true, message: `Restored "${result.articleName || result.barcode}" back to Active Pending!`, tag: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// DELETE /api/pending-tags/:id — remove or void
router.delete('/:id', async (req, res) => {
    try {
        const result = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            const tag = tags.find(t => t.id === req.params.id);
            if (!tag) return null;

            const nowIso = new Date().toISOString();
            tag.status = 'void';
            tag.voidedAt = nowIso;
            tag.updatedAt = nowIso;
            writeTags(tags);
            appendAuditLog('TAG_VOIDED', { tagId: tag.id, barcode: tag.barcode, articleName: tag.articleName });
            return tag;
        });

        if (!result) return res.status(404).json({ success: false, error: 'Tag not found' });
        res.json({ success: true, message: 'Tag removed successfully' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/:id/exchange — Swap unbilled pending tag for a different garment
router.post('/:id/exchange', async (req, res) => {
    try {
        const {
            newBarcode,
            newArticleNo = '',
            newArticleName = '',
            newSize = '',
            newColor = '',
            newSection = '',
            newMrp = 0,
            newSoldPrice = 0,
            newDiscountPercent,
            exchangedBy = 'Cashier'
        } = req.body;

        if (!newBarcode || !String(newBarcode).trim()) {
            return res.status(400).json({ success: false, error: 'New garment barcode is required for exchange' });
        }

        const candidateBarcode = String(newBarcode).trim();

        // Live POS check: new barcode must NOT already be billed with positive net quantity
        const { preSqlCheck } = await verifyPosStockAndNetBilled(candidateBarcode);
        if (preSqlCheck) {
            return res.status(409).json({
                success: false,
                billed: true,
                error: `Cannot exchange to barcode "${candidateBarcode}" — it was already billed in POS (Bill #${preSqlCheck.billNo})!`,
                billedInfo: preSqlCheck
            });
        }

        const result = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);

            const tag = tags.find(t => t.id === req.params.id);
            if (!tag) return { error: 'NOT_FOUND' };
            if (tag.status !== 'active') return { error: 'NOT_ACTIVE', status: tag.status };

            // New barcode must not already be an active duplicate on the rack
            const activeDup = tags.find(t => t.id !== tag.id && t.status === 'active' && isBarcodeDuplicate(t.barcode, candidateBarcode));
            if (activeDup) {
                return { error: 'DUPLICATE_ACTIVE', existingTag: activeDup };
            }

            const nowIso = new Date().toISOString();
            const oldSoldPrice = Number(tag.soldPrice) || 0;
            const resolvedNewSoldPrice = Number(newSoldPrice) || 0;
            const differenceAmount = resolvedNewSoldPrice - oldSoldPrice;
            const differenceType = Math.abs(differenceAmount) < 1 ? 'even' : differenceAmount > 0 ? 'extra' : 'refund';

            const oldSnapshot = {
                exchangedAt: nowIso,
                previousBarcode: tag.barcode,
                previousArticleNo: tag.articleNo,
                previousArticleName: tag.articleName,
                previousSize: tag.size,
                previousColor: tag.color,
                previousMrp: tag.mrp,
                previousSoldPrice: oldSoldPrice,
                previousDiscountPercent: tag.discountPercent,
                newBarcode: candidateBarcode,
                newArticleNo,
                newArticleName,
                newSize,
                newColor,
                newMrp: Number(newMrp) || 0,
                newSoldPrice: resolvedNewSoldPrice,
                differenceAmount,
                differenceType,
                exchangedBy
            };

            // Release old barcode back to store stock
            tag.returnedToStock = true;
            tag.returnedToStockAt = nowIso;

            // Update tag with new garment details
            tag.barcode = candidateBarcode;
            tag.articleNo = newArticleNo || tag.articleNo;
            tag.articleName = newArticleName || tag.articleName;
            tag.size = newSize || tag.size;
            tag.color = newColor || tag.color;
            tag.section = newSection || tag.section;
            tag.mrp = Number(newMrp) || tag.mrp;
            tag.soldPrice = resolvedNewSoldPrice || tag.soldPrice;
            if (newDiscountPercent !== undefined) tag.discountPercent = Number(newDiscountPercent);
            tag.updatedAt = nowIso;

            // Append to exchange history
            if (!Array.isArray(tag.exchangeHistory)) tag.exchangeHistory = [];
            tag.exchangeHistory.push(oldSnapshot);

            writeTags(tags);
            appendAuditLog('TAG_EXCHANGED_UNBILLED', {
                tagId: tag.id,
                ...oldSnapshot
            });
            return { tag, exchangeRecord: oldSnapshot };
        });

        if (result?.error === 'NOT_FOUND') return res.status(404).json({ success: false, error: 'Tag not found' });
        if (result?.error === 'NOT_ACTIVE') return res.status(409).json({ success: false, error: `Tag is not active (status: ${result.status}). Only active pending tags can be exchanged.` });
        if (result?.error === 'DUPLICATE_ACTIVE') return res.status(409).json({ success: false, duplicate: true, error: `Barcode "${candidateBarcode}" is already an active pending tag on the rack!`, existingTag: result.existingTag });

        res.json({
            success: true,
            message: `Tag exchanged successfully! ${result.exchangeRecord.previousArticleName} → ${result.exchangeRecord.newArticleName}`,
            tag: result.tag,
            exchangeRecord: result.exchangeRecord
        });
    } catch (err) {
        console.error('[PendingTags exchange error]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET /api/pending-tags/combos — Smart B1G2 Combo Suggester
// Identifies sets of 3 pending tags in similar categories/MRPs that can be billed together
router.get('/combos', (req, res) => {
    try {
        const tags = readTags();
        // Exclude tags held for specific customer so they do not mix in generic store combos
        const active = tags.filter(t => t.status === 'active' && !t.holdForCustomer);

        // Group by Section / Category or MRP
        const groups = {};
        for (const t of active) {
            const key = t.section || 'General';
            if (!groups[key]) groups[key] = [];
            groups[key].push(t);
        }

        const combos = [];
        for (const [section, list] of Object.entries(groups)) {
            if (list.length >= 3) {
                // Group in triplets
                for (let i = 0; i + 2 < list.length; i += 3) {
                    const triplet = [list[i], list[i + 1], list[i + 2]];
                    const totalMrp = triplet.reduce((s, x) => s + (Number(x.mrp) || 0), 0);
                    const totalCollected = triplet.reduce((s, x) => s + (Number(x.soldPrice) || 0), 0);
                    combos.push({
                        section,
                        tags: triplet,
                        barcodes: triplet.map(x => x.barcode),
                        totalMrp,
                        totalCollected
                    });
                }
            }
        }

        res.json({ success: true, count: combos.length, combos });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.readTags = readTags;
router.writeTags = writeTags;
router.isBarcodeDuplicate = isBarcodeDuplicate;
router.cleanBarcodeDigits = cleanBarcodeDigits;
router.normalizeBarcode = normalizeBarcode;
router.parsePosTimeMs = parsePosTimeMs;
router.mergeTagsList = mergeTagsList;
router.buildCloudTagsPayload = buildCloudTagsPayload;
router.checkAndResolveBilledTags = checkAndResolveBilledTags;
router.verifyPosStockAndNetBilled = verifyPosStockAndNetBilled;
router.evaluateDuplicateAndBilledState = evaluateDuplicateAndBilledState;
router.appendAuditLog = appendAuditLog;


// POST /api/pending-tags/create-customer-hold — Put multiple tags into a dedicated customer hold bag
router.post('/create-customer-hold', async (req, res) => {
    try {
        const { tagIds = [], customerName, customerPhone = '', bagNo = '', notes = '' } = req.body;
        if (!customerName || !customerName.trim()) {
            return res.status(400).json({ success: false, error: 'Customer Name is required for Customer Hold' });
        }
        if (!Array.isArray(tagIds) || tagIds.length === 0) {
            return res.status(400).json({ success: false, error: 'At least one tag must be selected to hold' });
        }

        const batchId = String(req.body.holdBatchId || '').trim() || ('hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5));
        const now = new Date().toISOString();

        const modifiedCount = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            let count = 0;
            for (const tag of tags) {
                if (tagIds.includes(tag.id)) {
                    tag.holdForCustomer = true;
                    tag.holdBatchId = batchId;
                    tag.holdCustomerName = String(customerName).trim();
                    tag.holdCustomerPhone = String(customerPhone).replace(/[^0-9]/g, '').slice(-10);
                    tag.holdBagNo = String(bagNo || '').trim();
                    tag.holdNotes = String(notes || '').trim();
                    tag.holdCreatedAt = now;
                    tag.updatedAt = now;
                    count++;
                }
            }
            writeTags(tags);
            appendAuditLog('HOLD_CREATED', { batchId, customerName, count, tagIds });
            return count;
        });

        res.json({
            success: true,
            message: `Held ${modifiedCount} tag(s) for customer "${customerName}" in ${bagNo ? 'Bag #' + bagNo : 'Dedicated Bag'}!`,
            batchId,
            modifiedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/release-customer-hold — Release tags back to the general pending rack
router.post('/release-customer-hold', async (req, res) => {
    try {
        const { holdBatchId, tagIds } = req.body;
        if (!holdBatchId && (!Array.isArray(tagIds) || tagIds.length === 0)) {
            return res.status(400).json({ success: false, error: 'holdBatchId or tagIds is required' });
        }

        const now = new Date().toISOString();
        const releasedCount = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            let count = 0;
            const isTagSpecific = Array.isArray(tagIds) && tagIds.length > 0;
            for (const tag of tags) {
                const matches = isTagSpecific
                    ? tagIds.includes(tag.id)
                    : (holdBatchId && tag.holdBatchId === holdBatchId);
                if (matches) {
                    tag.holdForCustomer = false;
                    tag.holdBatchId = null;
                    tag.holdCustomerName = null;
                    tag.holdCustomerPhone = null;
                    tag.holdBagNo = null;
                    tag.holdNotes = null;
                    tag.holdCreatedAt = null;
                    tag.updatedAt = now;
                    count++;
                }
            }
            writeTags(tags);
            appendAuditLog('HOLD_RELEASED', { holdBatchId, count });
            return count;
        });

        res.json({
            success: true,
            message: `Released ${releasedCount} tag(s) back to general pending rack.`,
            releasedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/update-customer-hold — Edit customer name, phone, bag #, or notes for a customer hold bag
router.post('/update-customer-hold', async (req, res) => {
    try {
        const { holdBatchId, customerName, customerPhone = '', bagNo = '', notes = '' } = req.body;
        if (!holdBatchId) {
            return res.status(400).json({ success: false, error: 'holdBatchId is required' });
        }
        if (!customerName || !String(customerName).trim()) {
            return res.status(400).json({ success: false, error: 'Customer Name is required' });
        }

        const now = new Date().toISOString();
        const cleanName = String(customerName).trim();
        const cleanPhone = String(customerPhone || '').replace(/[^0-9]/g, '').slice(-10);
        const cleanBagNo = String(bagNo || '').trim();
        const cleanNotes = String(notes || '').trim();

        const updatedCount = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            let count = 0;
            for (const tag of tags) {
                if (tag.holdBatchId === holdBatchId && tag.status === 'active') {
                    tag.holdForCustomer = true;
                    tag.holdCustomerName = cleanName;
                    tag.holdCustomerPhone = cleanPhone;
                    tag.holdBagNo = cleanBagNo;
                    tag.holdNotes = cleanNotes;
                    tag.customerName = cleanName;
                    tag.customerPhone = cleanPhone;
                    tag.notes = cleanNotes;
                    tag.updatedAt = now;
                    count++;
                }
            }
            writeTags(tags);
            appendAuditLog('HOLD_UPDATED', { holdBatchId, customerName: cleanName, bagNo: cleanBagNo, count });
            return count;
        });

        res.json({
            success: true,
            message: `Updated hold bag details for "${cleanName}" (${updatedCount} garment(s)).`,
            updatedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/bill-customer-hold — Mark all tags in a customer hold as billed
router.post('/bill-customer-hold', async (req, res) => {
    try {
        const { holdBatchId, billNo = 'HOLD-COMBO', billedAmount } = req.body;
        if (!holdBatchId) {
            return res.status(400).json({ success: false, error: 'holdBatchId is required' });
        }

        const now = new Date().toISOString();
        const billedCount = await withTagsLock(async () => {
            const localTags = readTags();
            const { tags } = await mergeTagsWithCloud(localTags);
            let count = 0;
            for (const tag of tags) {
                if (tag.holdBatchId === holdBatchId && tag.status === 'active') {
                    tag.status = 'billed';
                    tag.billedInBillNo = String(billNo).trim();
                    tag.billedAt = now;
                    tag.autoResolved = false;
                    tag.resolvedAt = now;
                    tag.updatedAt = now;
                    if (billedAmount !== undefined) tag.billedNet = parseFloat(billedAmount);
                    count++;
                }
            }
            writeTags(tags);
            appendAuditLog('HOLD_BILLED', { holdBatchId, billNo, count });
            return count;
        });

        res.json({
            success: true,
            message: `Billed ${billedCount} tag(s) for customer hold in ${billNo}`,
            billedCount
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ===================================================================
// BACKUP & RESTORE ENDPOINTS (Daily Local + Cloud Firestore Archives)
// ===================================================================

// GET /api/pending-tags/backups — List available local & Cloud daily snapshots
router.get('/backups', async (req, res) => {
    try {
        const snapshots = [];
        const baseDir = path.join(__dirname, '..');
        const backupsRoot = path.join(baseDir, 'backups');

        if (fs.existsSync(backupsRoot)) {
            const entries = fs.readdirSync(backupsRoot, { withFileTypes: true })
                .filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name))
                .sort((a, b) => b.name.localeCompare(a.name))
                .slice(0, 14);

            for (const entry of entries) {
                const file = path.join(backupsRoot, entry.name, 'pending_tags.json');
                if (!fs.existsSync(file)) continue;
                const parsed = readJsonSafe(file, []);
                if (!Array.isArray(parsed)) continue;
                const nonVoid = parsed.filter(t => t && t.status !== 'void');
                const stat = fs.statSync(file);
                snapshots.push({
                    id: `local_${entry.name}`,
                    date: entry.name,
                    source: 'local',
                    totalCount: nonVoid.length,
                    activeCount: nonVoid.filter(t => t.status === 'active').length,
                    createdAt: stat.mtime.toISOString(),
                });
            }
        }

        if (firestoreDb) {
            try {
                const activeStoreId = resolveStoreIdentity().storeId;
                const snapList = await Promise.race([
                    firestoreDb.collection('stores').doc(activeStoreId).collection('data').get(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('Cloud backups list timeout')), 3500))
                ]);
                if (snapList && !snapList.empty) {
                    snapList.forEach(d => {
                        if (!d.id.startsWith('pending_tags_backup_')) return;
                        const data = d.data() || {};
                        const dateKey = data.backupDate || d.id.replace('pending_tags_backup_', '');
                        const tagsArr = Array.isArray(data.tags) ? data.tags : [];
                        snapshots.push({
                            id: `cloud_${dateKey}`,
                            docId: d.id,
                            date: dateKey,
                            source: 'cloud',
                            totalCount: Number(data.totalCount ?? tagsArr.length),
                            activeCount: Number(data.activeCount ?? tagsArr.filter(t => t && t.status === 'active').length),
                            createdAt: data.createdAt || null,
                        });
                    });
                }
            } catch (cloudErr) {
                console.warn('[PENDING TAGS] Cloud backup list note:', cloudErr.message);
            }
        }

        snapshots.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.source === 'local' ? -1 : 1));
        res.json({ success: true, backups: snapshots });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/backups/create — Trigger immediate local + cloud snapshot
router.post('/backups/create', async (req, res) => {
    try {
        const currentTags = await withTagsLock(() => readTags());
        const result = await syncDailyCloudBackup(currentTags, true);
        appendAuditLog('BACKUP_CREATED', { dayKey: result.dayKey, totalCount: currentTags.length, cloudSaved: result.cloudSaved });
        res.json({
            success: true,
            message: `Backup saved for ${result.dayKey} (${currentTags.length} tag records${result.cloudSaved ? ' + Cloud' : ''}).`,
            ...result
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/pending-tags/backups/restore — Owner/Admin safe restore with pre-restore snapshot
router.post('/backups/restore', async (req, res) => {
    try {
        const role = String(req.headers['x-user-role'] || req.body?.userRole || '').toLowerCase().trim();
        if (!['owner', 'admin', 'manager'].includes(role)) {
            return res.status(403).json({
                success: false,
                error: 'Only Owner, Admin, or Manager can restore a Pending Tags backup.'
            });
        }

        const { date, source = 'local' } = req.body || {};
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
            return res.status(400).json({ success: false, error: 'Valid backup date (YYYY-MM-DD) is required.' });
        }

        const baseDir = path.join(__dirname, '..');
        let restoredTags = null;

        if (source === 'cloud') {
            if (!firestoreDb) {
                return res.status(503).json({ success: false, error: 'Cloud Firestore not initialized on backend.' });
            }
            const activeStoreId = resolveStoreIdentity().storeId;
            const docSnap = await firestoreDb
                .collection('stores')
                .doc(activeStoreId)
                .collection('data')
                .doc(`pending_tags_backup_${date}`)
                .get();
            if (!docSnap.exists || !Array.isArray(docSnap.data()?.tags)) {
                return res.status(404).json({ success: false, error: `Cloud backup for ${date} not found.` });
            }
            restoredTags = docSnap.data().tags;
        } else {
            const localFile = path.join(baseDir, 'backups', date, 'pending_tags.json');
            if (!fs.existsSync(localFile)) {
                return res.status(404).json({ success: false, error: `Local backup for ${date} not found.` });
            }
            const parsed = readJsonSafe(localFile, null);
            if (!Array.isArray(parsed)) {
                return res.status(422).json({ success: false, error: `Local backup for ${date} is unreadable.` });
            }
            restoredTags = parsed;
        }

        const summary = await withTagsLock(() => {
            const current = readTags();
            const preRestoreDir = path.join(baseDir, 'backups');
            if (!fs.existsSync(preRestoreDir)) fs.mkdirSync(preRestoreDir, { recursive: true });
            const preRestorePath = path.join(preRestoreDir, `pending_tags.pre_restore_${Date.now()}.json`);
            writeJsonAtomic(preRestorePath, current, { backup: false });

            writeTags(restoredTags);
            appendAuditLog('BACKUP_RESTORED', {
                date,
                source,
                restoredBy: role,
                previousCount: current.length,
                restoredCount: restoredTags.length,
                preRestoreFile: path.basename(preRestorePath),
            });
            return {
                previousCount: current.length,
                restoredCount: restoredTags.length,
                activeCount: restoredTags.filter(t => t && t.status === 'active').length,
                preRestoreFile: path.basename(preRestorePath),
            };
        });

        res.json({
            success: true,
            message: `Restored ${summary.restoredCount} tags (${summary.activeCount} active) from ${source} backup (${date}). Safety copy saved as ${summary.preRestoreFile}.`,
            ...summary
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
