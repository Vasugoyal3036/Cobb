import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
    readJsonSafe,
    writeJsonAtomic,
    createDailyBackupSnapshot,
} = require('../CobbDashboard/json_storage.js');

const ROOT_DIR = path.resolve('.');

describe('Suite 11: Schema Contracts, Atomic Storage & Rules Integrity', () => {
    describe('1. Atomic JSON Storage & .bak Auto-Recovery', () => {
        it('recovers automatically from .bak when primary JSON is corrupted', () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobb-json-test-'));
            const targetFile = path.join(tmpDir, 'store_config.json');

            writeJsonAtomic(targetFile, { storeId: 'DEMO_STORE_001', version: 1 });
            writeJsonAtomic(targetFile, { storeId: 'DEMO_STORE_001', version: 2 });
            assert.ok(fs.existsSync(`${targetFile}.bak`), '.bak file should exist after second atomic write');

            // Corrupt primary file simulating sudden power cut mid-write
            fs.writeFileSync(targetFile, '{"storeId": "DEMO_STORE_001", "corrupt": ', 'utf8');

            const recovered = readJsonSafe(targetFile, {});
            assert.equal(recovered.storeId, 'DEMO_STORE_001');
            assert.equal(recovered.version, 1, 'Should recover previous valid .bak version');

            fs.rmSync(tmpDir, { recursive: true, force: true });
        });

        it('creates daily backup snapshots and prunes expired backup folders', () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobb-backup-test-'));
            writeJsonAtomic(path.join(tmpDir, 'khata.json'), { customers: [{ id: 1 }], transactions: [] }, { backup: false });

            // Create an expired backup folder (30 days old)
            const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
            const oldFolder = path.join(tmpDir, 'backups', oldDate);
            fs.mkdirSync(oldFolder, { recursive: true });
            fs.writeFileSync(path.join(oldFolder, 'khata.json'), '{}', 'utf8');

            const res = createDailyBackupSnapshot(tmpDir, ['khata.json'], { retainDays: 14 });
            assert.equal(res.success, true);
            assert.equal(res.copied, 1);
            assert.equal(fs.existsSync(oldFolder), false, 'Expired backup folder should be pruned');
            assert.equal(fs.existsSync(path.join(tmpDir, 'backups', res.dayKey, 'khata.json')), true);

            fs.rmSync(tmpDir, { recursive: true, force: true });
        });
    });

    describe('2. Firestore Rules & Client Path Contracts', () => {
        it('permits ibt_requests, ratings, grievances, and expense_vouchers while protecting SQL snapshots', () => {
            const rules = fs.readFileSync(path.join(ROOT_DIR, 'cobb-ui', 'firestore.rules'), 'utf8');
            assert.ok(rules.includes('match /ibt_requests/{requestId}'), 'Missing ibt_requests rule');
            assert.ok(rules.includes('match /ratings/{ratingId}'), 'Missing ratings rule');
            assert.ok(rules.includes('match /grievances/{grievanceId}'), 'Missing grievances rule');
            assert.ok(rules.includes('match /expense_vouchers/{voucherId}'), 'Missing expense_vouchers rule');
            assert.ok(rules.includes('isBackendSnapshotDoc'), 'Missing backend snapshot read-only guard');
            assert.ok(rules.includes('allow read, write: if false;'), 'Missing default-deny fallback');
        });

        it('uses valid 4-segment expense_vouchers path in PocketKhataTab', () => {
            const pocketKhata = fs.readFileSync(
                path.join(ROOT_DIR, 'cobb-ui', 'src', 'components', 'tabs', 'PocketKhataTab.jsx'),
                'utf8'
            );
            assert.equal(
                pocketKhata.includes('data/expense_vouchers/'),
                false,
                'Invalid 5-segment data/expense_vouchers/ path must not exist'
            );
            assert.ok(
                pocketKhata.includes("'expense_vouchers'") || pocketKhata.includes('"expense_vouchers"'),
                'PocketKhataTab must write to expense_vouchers subcollection'
            );
        });
    });

    describe('3. Backend ↔ Frontend Payload & Heartbeat Contracts', () => {
        it('extracts SQL CurrentStock cleanly in frontend storeTarget helper', async () => {
            const { extractItemStock } = await import('../cobb-ui/src/utils/storeTarget.js');
            assert.equal(extractItemStock({ ItemCode: 'A1', CurrentStock: 4 }), 4);
            assert.equal(extractItemStock({ ItemCode: 'A2', CurrentStock: '7' }), 7);
            assert.equal(extractItemStock({ ItemCode: 'A3', stock: 3 }), 3);
            assert.equal(extractItemStock({ ItemCode: 'A4', ClosingStock: 2 }), 2);
            assert.equal(extractItemStock({ ItemCode: 'A5' }), 0);
        });

        it('publishes enriched SQL & stock telemetry in cloud_sync.js heartbeat', () => {
            const cloudSync = fs.readFileSync(path.join(ROOT_DIR, 'CobbDashboard', 'cloud_sync.js'), 'utf8');
            assert.ok(cloudSync.includes('dbHealthy'), 'cloud_sync.js heartbeat missing dbHealthy');
            assert.ok(cloudSync.includes('waStatus'), 'cloud_sync.js heartbeat missing waStatus');
            assert.ok(cloudSync.includes('totalSkusSynced'), 'cloud_sync.js heartbeat missing totalSkusSynced');
            assert.ok(cloudSync.includes('lastSyncError'), 'cloud_sync.js heartbeat missing lastSyncError');
        });

        it('registers cobb-updater in ecosystem.config.js and auto_updater.js', () => {
            const eco = fs.readFileSync(path.join(ROOT_DIR, 'CobbDashboard', 'ecosystem.config.js'), 'utf8');
            const updater = fs.readFileSync(path.join(ROOT_DIR, 'CobbDashboard', 'auto_updater.js'), 'utf8');
            assert.ok(eco.includes('cobb-updater'), 'ecosystem.config.js must define cobb-updater');
            assert.ok(updater.includes('npm run repack'), 'auto_updater.js must repack Electron when UI changes');
        });
    });
});
