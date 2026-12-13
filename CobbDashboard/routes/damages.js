const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

const DAMAGES_FILE = path.join(__dirname, '..', 'damage_records.json');
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_for_local_dev';
const ADMIN_ROLES = ['admin', 'owner', 'manager'];

/**
 * RBAC Middleware: Protects defect resolution, deletion, restock, and RTV dispatch.
 * Floor staff can ONLY report/quarantine defects. Only Admin, Owner, or Manager
 * have authority to release, restock, settle, or remove defect records.
 */
function requireAdminRole(req, res, next) {
    let role = (
        req.headers['x-user-role'] ||
        req.body?.userRole ||
        req.query?.userRole ||
        ''
    ).toString().toLowerCase().trim();

    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            if (decoded && decoded.role) {
                role = decoded.role.toLowerCase().trim();
                req.user = decoded;
            }
        } catch (e) {
            // Token verification failed or expired
        }
    }

    if (ADMIN_ROLES.includes(role)) {
        return next();
    }

    return res.status(403).json({
        success: false,
        error: 'Access Denied: Floor staff cannot remove or resolve items from quarantine. Only Store Admin, Owner, or Manager can release, repair, or delete defect records from the Admin Panel.'
    });
}

const { resolveStoreIdentity } = require('../store_identity');
const { readJsonSafe, writeJsonAtomic } = require('../json_storage');
const { sql, createRequest } = require('../db');

// --- Firestore Cloud Sync Initialization (for Phone Link) ---
let firestoreDb = null;
try {
    firestoreDb = require('../firebase_compat').getFirebaseClient().db;
} catch (e) {
    console.warn('[DAMAGES] Firestore init warning:', e.message);
}

// --- Atomic File Read / Write Helpers ---
function readDamages() {
    const parsed = readJsonSafe(DAMAGES_FILE, []);
    return Array.isArray(parsed) ? parsed : [];
}

function writeDamages(damages) {
    try {
        writeJsonAtomic(DAMAGES_FILE, damages);

        // Sync to Cloud Firestore for Phone Link
        if (firestoreDb) {
            try {
                const activeStoreId = resolveStoreIdentity().storeId;
                firestoreDb.collection('stores').doc(activeStoreId).collection('data').doc('damage_records').set({
                    damages: damages.slice(-500),
                    quarantinedCount: damages.filter(d => d.status === 'quarantine').length,
                    lastUpdated: new Date().toISOString()
                }, { merge: true }).catch(() => {});
            } catch (e) {}
        }
    } catch (err) {
        console.error('[DAMAGES] Error saving damage records:', err.message);
    }
}

async function mergeDamagesWithCloud(localDamages) {
    if (!firestoreDb) return { damages: localDamages, mergedCount: 0 };
    try {
        const activeStoreId = resolveStoreIdentity().storeId;
        const snap = await Promise.race([
            firestoreDb.collection('stores').doc(activeStoreId).collection('data').doc('damage_records').get(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore damage sync timeout')), 4000))
        ]);
        const cloudDamages = (snap && snap.exists && Array.isArray(snap.data()?.damages)) ? snap.data().damages : [];
        if (cloudDamages.length === 0) return { damages: localDamages, mergedCount: 0 };

        const byId = new Map();
        for (const d of localDamages) {
            if (d && d.id) byId.set(d.id, d);
        }
        let mergedCount = 0;
        for (const cd of cloudDamages) {
            if (!cd || !cd.id) continue;
            const existing = byId.get(cd.id);
            if (!existing) {
                byId.set(cd.id, cd);
                mergedCount++;
            } else {
                const cTs = new Date(cd.settledAt || cd.dispatchedAt || cd.repairedAt || cd.updatedAt || cd.reportedAt || 0).getTime();
                const lTs = new Date(existing.settledAt || existing.dispatchedAt || existing.repairedAt || existing.updatedAt || existing.reportedAt || 0).getTime();
                if (cTs > lTs) {
                    byId.set(cd.id, { ...existing, ...cd });
                    mergedCount++;
                }
            }
        }
        return { damages: Array.from(byId.values()), mergedCount };
    } catch (e) {
        console.warn('[DAMAGES] Cloud merge warning:', e.message);
        return { damages: localDamages, mergedCount: 0 };
    }
}

function generateId() {
    return 'dmg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

function normalizeBarcode(val) {
    if (!val) return '';
    return String(val).trim().toUpperCase();
}

/**
 * GET /api/damages
 * Query: status ('quarantine' | 'dispatched_rtv' | 'settled' | 'repaired' | 'all')
 */
async function reconcileDamagesWithPosStock(damages) {
    const quarantined = damages.filter(d => d && d.status === 'quarantine' && d.barcode);
    if (quarantined.length === 0) return { damages, clearedCount: 0 };

    try {
        const uniqueBarcodes = [...new Set(quarantined.map(d => String(d.barcode).trim()).filter(Boolean))];
        const request = createRequest();
        const placeholders = uniqueBarcodes.map((bc, idx) => {
            const p = `dmgBc${idx}`;
            request.input(p, sql.NVarChar, bc);
            return `@${p}`;
        });

        const res = await Promise.race([
            request.query(`
                SELECT LTRIM(RTRIM(product_code)) AS Barcode, SUM(quantity_in_stock) AS Stock
                FROM PMT01106 WITH (NOLOCK)
                WHERE LTRIM(RTRIM(product_code)) IN (${placeholders.join(',')})
                GROUP BY LTRIM(RTRIM(product_code))
            `),
            new Promise((_, reject) => setTimeout(() => reject(new Error('POS damage stock query timeout')), 4500))
        ]);

        const stockMap = new Map((res.recordset || []).map(r => [String(r.Barcode).trim().toUpperCase(), Number(r.Stock || 0)]));
        const nowIso = new Date().toISOString();
        let clearedCount = 0;

        const updated = damages.map(d => {
            if (!d || d.status !== 'quarantine' || !d.barcode) return d;
            const key = String(d.barcode).trim().toUpperCase();
            const posStock = stockMap.has(key) ? stockMap.get(key) : 0;
            if (posStock <= 0) {
                clearedCount++;
                return {
                    ...d,
                    status: 'dispatched_rtv',
                    dispatchedAt: d.dispatchedAt || nowIso,
                    updatedAt: nowIso,
                    autoResolvedFromPos: true,
                    resolutionNote: d.resolutionNote || 'Auto-cleared on Sync Damages: POS stock is 0'
                };
            }
            return d;
        });

        return { damages: updated, clearedCount };
    } catch (e) {
        console.warn('[DAMAGES] POS stock check warning:', e.message);
        return { damages, clearedCount: 0 };
    }
}

router.get('/', async (req, res) => {
    try {
        const statusFilter = req.query.status || 'all';
        const forceSync = req.query.sync === 'true';
        let all = readDamages();
        let mergedFromCloudCount = 0;
        let autoClearedCount = 0;

        if (forceSync) {
            const mergedRes = await mergeDamagesWithCloud(all);
            all = mergedRes.damages;
            mergedFromCloudCount = mergedRes.mergedCount;

            const posRes = await reconcileDamagesWithPosStock(all);
            all = posRes.damages;
            autoClearedCount = posRes.clearedCount;

            writeDamages(all);
        }

        let filtered = all;
        if (statusFilter !== 'all') {
            filtered = all.filter(d => d.status === statusFilter);
        }

        const quarantined = all.filter(d => d.status === 'quarantine');
        const quarantinedMrp = quarantined.reduce((sum, d) => sum + (Number(d.mrp) || 0), 0);
        const dispatchedRtv = all.filter(d => d.status === 'dispatched_rtv');
        const settled = all.filter(d => d.status === 'settled');
        const repaired = all.filter(d => d.status === 'repaired');

        res.json({
            success: true,
            damages: filtered,
            mergedFromCloudCount,
            autoClearedCount,
            summary: {
                totalCount: all.length,
                quarantinedCount: quarantined.length,
                quarantinedMrp,
                dispatchedCount: dispatchedRtv.length,
                settledCount: settled.length,
                repairedCount: repaired.length
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /api/damages/check/:barcode
 * Quick lookup to check if an item is quarantined (used by POS & scanner)
 */
router.get('/check/:barcode', (req, res) => {
    try {
        const barcode = normalizeBarcode(req.params.barcode);
        if (!barcode) {
            return res.json({ success: true, isQuarantined: false });
        }

        const all = readDamages();
        const found = all.find(d => d.status === 'quarantine' && normalizeBarcode(d.barcode) === barcode);

        if (found) {
            return res.json({
                success: true,
                isQuarantined: true,
                damage: found
            });
        }

        res.json({ success: true, isQuarantined: false });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/damages/report
 * Staff reports a defect/damage on phone or desktop
 */
router.post('/report', (req, res) => {
    try {
        const {
            barcode,
            articleNo,
            articleName,
            category,
            size,
            color,
            section,
            mrp,
            defectType,
            defectDesc,
            severity,
            photo,
            reportedBy,
            source,
            actionPlan
        } = req.body;

        const cleanBarcode = normalizeBarcode(barcode);
        if (!cleanBarcode && !articleNo) {
            return res.status(400).json({
                success: false,
                error: 'Barcode or Article Number is required to quarantine a damaged garment'
            });
        }

        const all = readDamages();

        // Check if barcode already quarantined
        if (cleanBarcode) {
            const existing = all.find(d => d.status === 'quarantine' && normalizeBarcode(d.barcode) === cleanBarcode);
            if (existing) {
                return res.status(409).json({
                    success: false,
                    duplicate: true,
                    error: `Item with barcode ${cleanBarcode} is ALREADY quarantined in Damage Bin (#${existing.id})`,
                    damage: existing
                });
            }
        }

        const now = new Date();
        const newRecord = {
            id: generateId(),
            barcode: cleanBarcode,
            articleNo: (articleNo || cleanBarcode || 'COBB-ART').toUpperCase(),
            articleName: articleName || category || 'Cobb Apparel',
            category: (category || 'APPAREL').toUpperCase(),
            size: (size || 'FREE').toUpperCase(),
            color: (color || 'STANDARD').toUpperCase(),
            section: section || 'MENSWEAR',
            mrp: Number(mrp) || 0,
            defectType: defectType || 'STITCH_TEAR', // ZIPPER, STITCH_TEAR, STAIN, MISSING_BUTTON, TRANSIT_DAMAGE, OTHER
            defectDesc: defectDesc || '',
            severity: severity || 'major', // minor (tailor repairable) | major (RTV)
            actionPlan: actionPlan || (severity === 'minor' ? 'local_repair' : 'rtv_vendor'),
            photo: photo || null,
            reportedBy: reportedBy || 'Floor Staff',
            source: source || 'Floor Mobile Camera Scan',
            status: 'quarantine', // quarantine | dispatched_rtv | settled | repaired
            reportedAt: now.toISOString(),
            date: now.toISOString().split('T')[0]
        };

        const updated = [newRecord, ...all];
        writeDamages(updated);

        res.json({
            success: true,
            message: `Garment ${newRecord.articleNo} successfully quarantined!`,
            damage: newRecord
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/damages/repair-restock
 * Store tailor repaired item (e.g. replaced button) -> restore to active rack inventory
 * [ADMIN/OWNER ONLY] Floor staff cannot resolve or un-quarantine
 */
router.post('/repair-restock', requireAdminRole, (req, res) => {
    try {
        const { id, repairNotes, repairedBy } = req.body;
        if (!id) return res.status(400).json({ success: false, error: 'Damage ID required' });

        const all = readDamages();
        const idx = all.findIndex(d => d.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: 'Record not found' });

        all[idx].status = 'repaired';
        all[idx].repairedAt = new Date().toISOString();
        all[idx].repairNotes = repairNotes || 'Repaired in-store and restored to sales rack';
        all[idx].repairedBy = repairedBy || (req.user ? req.user.name : 'Store Admin');

        writeDamages(all);
        res.json({ success: true, message: 'Garment repaired and cleared for sales rack', damage: all[idx] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/damages/create-rtv-batch
 * Groups selected quarantined pieces into an RTV dispatch parcel for Cobb HO
 * [ADMIN/OWNER ONLY] Floor staff cannot dispatch RTV batches
 */
router.post('/create-rtv-batch', requireAdminRole, (req, res) => {
    try {
        const { itemIds, transportName, destination } = req.body;
        if (!Array.isArray(itemIds) || itemIds.length === 0) {
            return res.status(400).json({ success: false, error: 'No items selected for RTV dispatch' });
        }

        const rtvBatchNo = 'RTV-' + Date.now().toString().slice(-6);
        const nowIso = new Date().toISOString();

        const all = readDamages();
        let updatedCount = 0;

        all.forEach(d => {
            if (itemIds.includes(d.id) && d.status === 'quarantine') {
                d.status = 'dispatched_rtv';
                d.rtvBatchNo = rtvBatchNo;
                d.dispatchedAt = nowIso;
                d.transportName = transportName || 'Self / Courier';
                d.destination = destination || 'Cobb Head Office / Factory';
                d.dispatchedBy = req.user ? req.user.name : 'Store Admin';
                updatedCount++;
            }
        });

        writeDamages(all);
        res.json({
            success: true,
            rtvBatchNo,
            updatedCount,
            message: `RTV Batch ${rtvBatchNo} created for ${updatedCount} damaged pieces`
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/damages/settle
 * Cobb HO issued Credit Note
 * [ADMIN/OWNER ONLY] Floor staff cannot settle claims
 */
router.post('/settle', requireAdminRole, (req, res) => {
    try {
        const { id, creditNoteNo, settledAmount, notes } = req.body;
        if (!id) return res.status(400).json({ success: false, error: 'Damage ID required' });

        const all = readDamages();
        const idx = all.findIndex(d => d.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: 'Record not found' });

        all[idx].status = 'settled';
        all[idx].settledAt = new Date().toISOString();
        all[idx].creditNoteNo = creditNoteNo || 'CN-DIRECT';
        all[idx].settledAmount = Number(settledAmount) || all[idx].mrp;
        all[idx].settleNotes = notes || '';
        all[idx].settledBy = req.user ? req.user.name : 'Store Admin';

        writeDamages(all);
        res.json({ success: true, message: 'Damage claim settled via Credit Note', damage: all[idx] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * DELETE /api/damages/:id
 * [ADMIN/OWNER ONLY] Floor staff cannot delete defect records
 */
router.delete('/:id', requireAdminRole, (req, res) => {
    try {
        const { id } = req.params;
        const all = readDamages();
        const filtered = all.filter(d => d.id !== id);
        writeDamages(filtered);
        res.json({ success: true, message: 'Damage record removed by Store Admin' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;

