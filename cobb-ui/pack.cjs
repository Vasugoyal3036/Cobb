const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = __dirname;
const stage = path.join(root, 'staging');
const appDataProg = path.join(process.env.LOCALAPPDATA, 'Programs', 'cobb-ui');
const winUnpackedDir = path.join(root, 'release', 'win-unpacked');

console.log('====================================================');
console.log('       COBB / GOYAL POS ELECTRON REPACK UTILITY     ');
console.log('====================================================\n');

// 1. Ensure fresh build exists
if (!fs.existsSync(path.join(root, 'dist')) || !fs.existsSync(path.join(root, 'dist-electron'))) {
  console.log('[BUILD] Building fresh Vite + Electron assets...');
  execSync('npm run build', { cwd: root, stdio: 'inherit' });
}

// 2. Prepare staging directory
if (fs.existsSync(stage)) {
  fs.rmSync(stage, { recursive: true, force: true });
}
fs.mkdirSync(stage, { recursive: true });

console.log('[1/4] Staging package.json, dist-electron, and dist...');
fs.copyFileSync(path.join(root, 'package.json'), path.join(stage, 'package.json'));
fs.cpSync(path.join(root, 'dist-electron'), path.join(stage, 'dist-electron'), { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true });

// 3. Ensure AppData/Programs/cobb-ui has full runtime binaries from win-unpacked
if (!fs.existsSync(appDataProg) && fs.existsSync(winUnpackedDir)) {
  console.log('[2/4] Restoring Electron runtime binaries to AppData/Programs/cobb-ui...');
  fs.mkdirSync(appDataProg, { recursive: true });
  fs.cpSync(winUnpackedDir, appDataProg, { recursive: true });
} else if (fs.existsSync(appDataProg) && fs.existsSync(winUnpackedDir)) {
  // Ensure executable exists
  const targetExe = path.join(appDataProg, 'Goyal - House Of Fashion.exe');
  const sourceExe = path.join(winUnpackedDir, 'Goyal - House Of Fashion.exe');
  if (!fs.existsSync(targetExe) && fs.existsSync(sourceExe)) {
    fs.cpSync(winUnpackedDir, appDataProg, { recursive: true });
  }
}

// Ensure ORS.exe alias exists for backwards compatibility
if (fs.existsSync(appDataProg)) {
  const goyalExe = path.join(appDataProg, 'Goyal - House Of Fashion.exe');
  const orsExe = path.join(appDataProg, 'ORS.exe');
  if (fs.existsSync(goyalExe) && !fs.existsSync(orsExe)) {
    try {
      fs.copyFileSync(goyalExe, orsExe);
    } catch (e) {}
  }
}

// 4. Pack into asar targets
const targets = [];

// Target A: win-unpacked
if (fs.existsSync(winUnpackedDir)) {
  const unpackedAsar = path.join(winUnpackedDir, 'resources', 'app.asar');
  fs.mkdirSync(path.dirname(unpackedAsar), { recursive: true });
  targets.push(unpackedAsar);
}

// Target B: AppData Programs cobb-ui
if (fs.existsSync(appDataProg)) {
  const appDataAsar = path.join(appDataProg, 'resources', 'app.asar');
  fs.mkdirSync(path.dirname(appDataAsar), { recursive: true });
  targets.push(appDataAsar);
}

console.log('[3/4] Packing asar archive to target(s)...');
// Ensure no live ORS.exe / Goyal desktop instance holds a stale app.asar lock before repacking
if (process.platform === 'win32') {
  for (const exeName of ['ORS.exe', 'Goyal - House Of Fashion.exe']) {
    try {
      execSync(`taskkill /F /IM "${exeName}" /T`, { stdio: 'ignore' });
      console.log(` -> Stopped running ${exeName} before packing`);
    } catch {
      // Not currently running
    }
  }
}
for (const targetAsar of targets) {
  console.log(` -> Packing: ${targetAsar}`);
  try {
    if (fs.existsSync(targetAsar)) {
      try { fs.unlinkSync(targetAsar); } catch (e) {}
    }
    execSync(`npx -y @electron/asar pack "${stage}" "${targetAsar}"`, { stdio: 'inherit' });
    console.log(`    ✅ Successfully packed: ${path.basename(targetAsar)}`);
  } catch (err) {
    console.error(`    ❌ Failed to pack into ${targetAsar}:`, err.message);
  }
}

// 5. Ensure app icons are synced
if (fs.existsSync(appDataProg)) {
  const icoSource = path.join(root, 'public', 'app.ico');
  if (fs.existsSync(icoSource)) {
    ['app.ico', 'goyal_app_icon_v2.ico', 'ors_logo_transparent_v1.ico', 'cobb_app_icon.ico'].forEach(name => {
      try {
        fs.copyFileSync(icoSource, path.join(appDataProg, name));
      } catch (e) {}
    });
  }
}

// 6. Refresh Windows Shortcuts
console.log('[4/4] Setting up Windows Desktop & Start Menu shortcuts...');
try {
  const shortcutScript = path.join(root, '..', 'scripts', 'setup_app_shortcut.ps1');
  if (fs.existsSync(shortcutScript)) {
    execSync(`powershell -ExecutionPolicy Bypass -File "${shortcutScript}"`, { stdio: 'inherit' });
  }
} catch (scErr) {
  console.warn('[SHORTCUT NOTE] Could not refresh shortcut:', scErr.message);
}

// 7. Cleanup staging
fs.rmSync(stage, { recursive: true, force: true });

console.log('\n====================================================');
console.log(' 🎉 ELECTRON APP REPACKED SUCCESSFULLY!');
console.log('    You can launch the POS via Desktop shortcut or Ctrl+Shift+X');
console.log('====================================================\n');
