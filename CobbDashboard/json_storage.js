const fs = require('fs');
const path = require('path');

function cloneDefault(defaultValue) {
    if (defaultValue === undefined || defaultValue === null) return defaultValue;
    try {
        return JSON.parse(JSON.stringify(defaultValue));
    } catch {
        return defaultValue;
    }
}

function tryParseJsonFile(targetPath) {
    if (!fs.existsSync(targetPath)) return { ok: false, reason: 'missing' };
    const raw = fs.readFileSync(targetPath, 'utf8');
    if (!raw || !raw.trim()) return { ok: false, reason: 'empty' };
    return { ok: true, data: JSON.parse(raw) };
}

/**
 * Safely reads a JSON file with automatic fallback to `<file>.bak` if primary is missing/corrupt.
 */
function readJsonSafe(filePath, defaultValue = {}) {
    try {
        const primary = tryParseJsonFile(filePath);
        if (primary.ok) return primary.data;
    } catch (err) {
        console.error(`[JsonStorage] Primary parse failed for ${path.basename(filePath)}:`, err.message);
    }

    const bakPath = `${filePath}.bak`;
    try {
        const backup = tryParseJsonFile(bakPath);
        if (backup.ok) {
            console.warn(`[JsonStorage] Recovered ${path.basename(filePath)} from .bak backup.`);
            try {
                writeJsonAtomic(filePath, backup.data, { backup: false });
            } catch {}
            return backup.data;
        }
    } catch (bakErr) {
        console.error(`[JsonStorage] Backup parse failed for ${path.basename(bakPath)}:`, bakErr.message);
    }

    return cloneDefault(defaultValue);
}

/**
 * Atomically writes JSON data via a unique temp file + rename, keeping a `.bak` copy of the last valid file.
 */
function writeJsonAtomic(filePath, data, { backup = true, indent = 2 } = {}) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    if (backup && fs.existsSync(filePath)) {
        try {
            const existing = tryParseJsonFile(filePath);
            if (existing.ok) {
                fs.copyFileSync(filePath, `${filePath}.bak`);
            }
        } catch {
            // Never overwrite a valid .bak with a corrupt primary
        }
    }

    const payload = JSON.stringify(data, null, indent);
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, payload, 'utf8');

    try {
        fs.renameSync(tempPath, filePath);
    } catch (err) {
        // Windows antivirus/indexer can transiently lock target file during renameSync
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
            try {
                fs.copyFileSync(tempPath, filePath);
                fs.unlinkSync(tempPath);
            } catch (copyErr) {
                try { fs.unlinkSync(tempPath); } catch {}
                throw copyErr;
            }
        } else {
            try { fs.unlinkSync(tempPath); } catch {}
            throw err;
        }
    }
    return true;
}

/**
 * Atomically writes plain text (e.g., sent_eod_date.txt) via temp file + rename.
 */
function writeTextAtomic(filePath, content) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, String(content), 'utf8');
    try {
        fs.renameSync(tempPath, filePath);
    } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
            fs.copyFileSync(tempPath, filePath);
            fs.unlinkSync(tempPath);
        } else {
            try { fs.unlinkSync(tempPath); } catch {}
            throw err;
        }
    }
    return true;
}

/**
 * Creates a daily rotating snapshot of critical JSON files inside `<baseDir>/backups/YYYY-MM-DD/`.
 */
function createDailyBackupSnapshot(baseDir, fileNames = [], { retainDays = 14 } = {}) {
    try {
        const now = new Date();
        const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
        const dayKey = local.toISOString().split('T')[0];
        const backupsRoot = path.join(baseDir, 'backups');
        const dayDir = path.join(backupsRoot, dayKey);

        if (!fs.existsSync(dayDir)) {
            fs.mkdirSync(dayDir, { recursive: true });
        }

        let copied = 0;
        for (const name of fileNames) {
            const src = path.join(baseDir, name);
            if (!fs.existsSync(src)) continue;
            if (name.endsWith('.json')) {
                const parsed = tryParseJsonFile(src);
                if (!parsed.ok) continue;
            } else {
                const stat = fs.statSync(src);
                if (!stat || stat.size === 0) continue;
            }
            const dest = path.join(dayDir, name);
            fs.copyFileSync(src, dest);
            copied++;
        }

        // Prune old daily snapshot folders
        if (fs.existsSync(backupsRoot) && retainDays > 0) {
            const cutoff = Date.now() - retainDays * 24 * 60 * 60 * 1000;
            for (const entry of fs.readdirSync(backupsRoot, { withFileTypes: true })) {
                if (!entry.isDirectory()) continue;
                const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(entry.name);
                if (!match) continue;
                const folderTime = new Date(entry.name + 'T00:00:00Z').getTime();
                if (!Number.isNaN(folderTime) && folderTime < cutoff) {
                    fs.rmSync(path.join(backupsRoot, entry.name), { recursive: true, force: true });
                }
            }
        }

        return { success: true, dayKey, copied };
    } catch (err) {
        console.warn('[JsonStorage] Daily snapshot error:', err.message);
        return { success: false, error: err.message };
    }
}

module.exports = {
    readJsonSafe,
    writeJsonAtomic,
    writeTextAtomic,
    createDailyBackupSnapshot,
};
