const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const ROOT_DIR = path.resolve(__dirname, '..');
const UI_DIR = path.join(ROOT_DIR, 'cobb-ui');
const BACKEND_DIR = __dirname;
const CHECK_INTERVAL_MS = Number(process.env.AUTO_UPDATE_INTERVAL_MS) || 10 * 60 * 1000;
const INITIAL_DELAY_MS = 30 * 1000;

let isUpdating = false;

function runGit(args, timeoutMs = 20000) {
  return execFileSync('git', args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
  }).trim();
}

function runShellCmd(command, cwd, timeoutMs = 180000) {
  return execFileSync(process.platform === 'win32' ? 'cmd.exe' : 'sh', [
    process.platform === 'win32' ? '/c' : '-c',
    command,
  ], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
  });
}

function isElectronRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq ORS.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    return out.toLowerCase().includes('ors.exe');
  } catch {
    return false;
  }
}

function isSourceElectronRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq electron.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    return out.toLowerCase().includes('electron.exe');
  } catch {
    return false;
  }
}

function relaunchSourceElectron() {
  if (process.platform !== 'win32') return;
  const electronExe = path.join(UI_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!fs.existsSync(electronExe)) return;
  try {
    try {
      execFileSync('taskkill', ['/F', '/IM', 'electron.exe'], { windowsHide: true, timeout: 5000 });
    } catch (_) {}
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronExe, ['.'], {
      cwd: UI_DIR,
      detached: true,
      stdio: 'ignore',
      env: cleanEnv,
    });
    child.unref();
    console.log('[AUTO-UPDATER] Relaunched source Electron desktop window with fresh build.');
  } catch (err) {
    console.warn('[AUTO-UPDATER] Could not relaunch source Electron:', err.message);
  }
}

function relaunchElectronIfInstalled() {
  if (process.platform !== 'win32') return;
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'cobb-ui', 'ORS.exe'),
    path.join(UI_DIR, 'release', 'win-unpacked', 'Goyal - House Of Fashion.exe'),
  ];
  const exePath = candidates.find((p) => p && fs.existsSync(p));
  if (!exePath) return;
  try {
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(exePath, [], {
      detached: true,
      stdio: 'ignore',
      env: cleanEnv,
    });
    child.unref();
    console.log(`[AUTO-UPDATER] Relaunched desktop app: ${exePath}`);
  } catch (e) {
    console.warn('[AUTO-UPDATER] Could not relaunch Electron app:', e.message);
  }
}

function resolveUpstreamTarget() {
  if (process.env.AUTO_UPDATE_REMOTE && process.env.AUTO_UPDATE_BRANCH) {
    return {
      remote: process.env.AUTO_UPDATE_REMOTE,
      branch: process.env.AUTO_UPDATE_BRANCH,
    };
  }
  try {
    const upstream = runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    const [remote, ...branchParts] = upstream.split('/');
    if (remote && branchParts.length > 0) {
      return { remote, branch: branchParts.join('/') };
    }
  } catch {
    // Fallback below
  }
  return {
    remote: process.env.AUTO_UPDATE_REMOTE || 'origin',
    branch: process.env.AUTO_UPDATE_BRANCH || 'main',
  };
}

async function checkAndApplyUpdates(options = {}) {
  if (String(process.env.AUTO_UPDATE_ENABLED || 'true').toLowerCase() === 'false') {
    return { skipped: true, reason: 'disabled' };
  }
  if (isUpdating) return { skipped: true, reason: 'in_progress' };

  isUpdating = true;
  try {
    const { remote, branch } = resolveUpstreamTarget();
    runGit(['fetch', remote, branch], 25000);

    const localSha = runGit(['rev-parse', 'HEAD']);
    const remoteSha = runGit(['rev-parse', `${remote}/${branch}`]);
    if (localSha === remoteSha) {
      return { updated: false, sha: localSha };
    }

    const dirty = runGit(['status', '--porcelain', '--untracked-files=no']);
    if (dirty) {
      console.warn('[AUTO-UPDATER] Skipping auto-update: tracked local changes exist.');
      return { updated: false, skipped: true, reason: 'dirty_working_tree' };
    }

    const changedFilesRaw = runGit(['diff', '--name-only', `${localSha}..${remoteSha}`]);
    const changedFiles = changedFilesRaw.split(/\r?\n/).filter(Boolean);

    console.log(`[AUTO-UPDATER] New update detected (${localSha.slice(0, 7)} -> ${remoteSha.slice(0, 7)}). Pulling ${remote}/${branch}...`);
    runGit(['pull', '--ff-only', remote, branch], 30000);

    const backendDepsChanged = changedFiles.some((f) => f === 'CobbDashboard/package.json' || f === 'CobbDashboard/package-lock.json');
    const uiDepsChanged = changedFiles.some((f) => f === 'cobb-ui/package.json' || f === 'cobb-ui/package-lock.json');
    const backendChanged = changedFiles.some((f) => f.startsWith('CobbDashboard/'));
    const gatewayChanged = changedFiles.some((f) => f.startsWith('whatsapp_gateway/'));
    const cloudSyncChanged = changedFiles.some((f) => f === 'CobbDashboard/cloud_sync.js' || f === 'CobbDashboard/store_identity.js' || f === 'CobbDashboard/firebase_compat.js');
    const serverRestartNeeded = changedFiles.some((f) =>
      f === 'CobbDashboard/server.js' ||
      f === 'CobbDashboard/config_manager.js' ||
      f === 'CobbDashboard/db.js' ||
      f === 'CobbDashboard/auto_updater.js' ||
      f.startsWith('CobbDashboard/routes/')
    );
    const uiChanged = changedFiles.some((f) => f.startsWith('cobb-ui/'));

    if (backendDepsChanged) {
      console.log('[AUTO-UPDATER] Installing CobbDashboard dependencies...');
      runShellCmd('npm install --omit=dev', BACKEND_DIR, 180000);
    }

    const hasUiSource = fs.existsSync(path.join(UI_DIR, 'package.json')) && fs.existsSync(path.join(UI_DIR, 'src'));

    if (uiDepsChanged && hasUiSource) {
      console.log('[AUTO-UPDATER] Installing cobb-ui dependencies...');
      runShellCmd('npm install', UI_DIR, 180000);
    }

    if (uiChanged && hasUiSource) {
      const wasInstalledRunning = isElectronRunning();
      const wasSourceRunning = isSourceElectronRunning();
      const electronExeCandidates = [
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'cobb-ui', 'ORS.exe'),
        path.join(UI_DIR, 'release', 'win-unpacked', 'Goyal - House Of Fashion.exe'),
      ];
      const hasElectronInstalled = electronExeCandidates.some((p) => p && fs.existsSync(p));
      console.log('[AUTO-UPDATER] Rebuilding frontend UI bundle (cobb-ui/dist)...');
      runShellCmd('npm run build', UI_DIR, 180000);
      if (hasElectronInstalled && wasInstalledRunning) {
        console.log('[AUTO-UPDATER] Repacking & relaunching Electron desktop app...');
        runShellCmd('npm run repack', UI_DIR, 180000);
        relaunchElectronIfInstalled();
      } else if (wasSourceRunning) {
        relaunchSourceElectron();
      }

      if (String(process.env.AUTO_DEPLOY_HOSTING || '').toLowerCase() === 'true') {
        try {
          console.log('[AUTO-UPDATER] Auto-deploying Phone Link (cobb-store, cobb-nigdhu, cobb-hq)...');
          runShellCmd('npm run deploy:hosting', UI_DIR, 180000);
          console.log('[AUTO-UPDATER] Phone Link Firebase Hosting deploy complete.');
        } catch (deployErr) {
          console.warn('[AUTO-UPDATER] Phone Link auto-deploy warning:', deployErr.message);
        }
      }
    } else if (uiChanged) {
      console.log('[AUTO-UPDATER] Pre-built cobb-ui/dist updated via Git (no source rebuild needed).');
    }

    const useCallbacks = typeof options?.onGatewayChanged === 'function' ||
      typeof options?.onCloudSyncChanged === 'function' ||
      typeof options?.onServerRestartNeeded === 'function';

    if (useCallbacks) {
      if (gatewayChanged && typeof options.onGatewayChanged === 'function') {
        await options.onGatewayChanged(changedFiles);
      }
      if (serverRestartNeeded && typeof options.onServerRestartNeeded === 'function') {
        await options.onServerRestartNeeded(changedFiles);
      } else if ((cloudSyncChanged || backendChanged) && typeof options.onCloudSyncChanged === 'function') {
        await options.onCloudSyncChanged(changedFiles);
      }
    } else {
      if (gatewayChanged) {
        try {
          await fetch('http://127.0.0.1:5000/api/gateway/restart', { method: 'POST', signal: AbortSignal.timeout(5000) });
        } catch (_) {}
      }
      if (backendChanged || gatewayChanged) {
        console.log('[AUTO-UPDATER] Restarting PM2 backend & sync services...');
        try {
          runShellCmd('npx pm2 restart cobb-backend cobb-sync --update-env', BACKEND_DIR, 30000);
        } catch (pm2Err) {
          console.warn('[AUTO-UPDATER] PM2 restart warning:', pm2Err.message);
        }
      }
    }

    console.log(`[AUTO-UPDATER] Successfully updated to ${remoteSha.slice(0, 7)}.`);
    return {
      updated: true,
      from: localSha,
      to: remoteSha,
      backendChanged,
      gatewayChanged,
      cloudSyncChanged,
      serverRestartNeeded,
      uiChanged,
    };
  } catch (err) {
    console.error('[AUTO-UPDATER] Update check failed:', err.message);
    return { updated: false, error: err.message };
  } finally {
    isUpdating = false;
  }
}

if (require.main === module) {
  console.log(`[AUTO-UPDATER] Started. Polling every ${Math.round(CHECK_INTERVAL_MS / 60000)} minute(s).`);
  setTimeout(() => {
    checkAndApplyUpdates().catch(() => {});
  }, INITIAL_DELAY_MS);
  setInterval(() => {
    checkAndApplyUpdates().catch(() => {});
  }, CHECK_INTERVAL_MS);
}

module.exports = {
  checkAndApplyUpdates,
  resolveUpstreamTarget,
};
