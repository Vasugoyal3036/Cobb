const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const UI_DIR = path.join(ROOT_DIR, 'cobb-ui');
const BACKEND_DIR = path.join(ROOT_DIR, 'CobbDashboard');
const GATEWAY_DIR = path.join(ROOT_DIR, 'whatsapp_gateway');
const OUTPUT_DIR = path.join(ROOT_DIR, 'CobbLite_Package');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyDirRecursive(src, dest) {
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

console.log('============================================================');
console.log('  Building WhatsApp + Dashboard Lite Distribution Package');
console.log('============================================================\n');

if (fs.existsSync(OUTPUT_DIR)) {
  console.log('Cleaning previous CobbLite_Package...');
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
}
ensureDir(OUTPUT_DIR);

console.log('[1/7] Building Frontend UI in whatsapp_lite mode...');
execSync('npm run build', {
  cwd: UI_DIR,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_APP_EDITION: 'whatsapp_lite',
    VITE_FIREBASE_API_KEY: '',
    VITE_FIREBASE_AUTH_DOMAIN: '',
    VITE_FIREBASE_PROJECT_ID: '',
    VITE_FIREBASE_STORAGE_BUCKET: '',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '',
    VITE_FIREBASE_APP_ID: '',
    VITE_FIREBASE_MEASUREMENT_ID: '',
    VITE_LOCKED_STORE_ID: '',
  },
});

console.log('[2/7] Copying Compiled Frontend (cobb-ui/dist) & Firebase Hosting templates...');
const outUiDir = path.join(OUTPUT_DIR, 'cobb-ui');
const outDistDir = path.join(outUiDir, 'dist');
copyDirRecursive(path.join(UI_DIR, 'dist'), outDistDir);
fs.copyFileSync(path.join(UI_DIR, 'firestore.rules'), path.join(outUiDir, 'firestore.rules'));

const runtimeConfigTemplate = `(typeof window !== 'undefined' ? window : self).__COBB_RUNTIME_CONFIG__ = {
  appEdition: "whatsapp_lite",
  storeId: "PARTNER_STORE_001",
  storeName: "Partner Store",
  shortName: "Partner Store",
  code: "STORE01",
  city: "City",
  phoneLink: "",
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: ""
  }
};
`;
fs.writeFileSync(path.join(outDistDir, 'runtime-config.example.js'), runtimeConfigTemplate, 'utf8');
fs.writeFileSync(path.join(outDistDir, 'runtime-config.js'), runtimeConfigTemplate, 'utf8');

fs.writeFileSync(
  path.join(outDistDir, 'firebase-messaging-sw.js'),
  `importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
try { importScripts('/runtime-config.js'); } catch (e) {}

const rc = self.__COBB_RUNTIME_CONFIG__ || {};
const fb = rc.firebase || {};
if (fb.apiKey && fb.projectId && fb.appId) {
  firebase.initializeApp({
    apiKey: fb.apiKey,
    authDomain: fb.authDomain || '',
    projectId: fb.projectId,
    storageBucket: fb.storageBucket || '',
    messagingSenderId: fb.messagingSenderId || '',
    appId: fb.appId
  });
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const notif = payload.notification || {};
    self.registration.showNotification(notif.title || (rc.storeName || 'Store Update'), {
      body: notif.body || '',
      icon: '/cobb-icon-192.png'
    });
  });
}
`,
  'utf8'
);

fs.writeFileSync(
  path.join(outUiDir, 'firebase.json'),
  JSON.stringify(
    {
      firestore: {
        rules: 'firestore.rules',
      },
      hosting: {
        public: 'dist',
        ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
        headers: [
          {
            source: '**',
            headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
          },
          {
            source: '/assets/**',
            headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
          },
        ],
        rewrites: [{ source: '**', destination: '/index.html' }],
      },
    },
    null,
    2
  ) + '\n',
  'utf8'
);

fs.writeFileSync(
  path.join(outUiDir, '.firebaserc.example'),
  JSON.stringify({ projects: { default: 'YOUR_STORE_FIREBASE_PROJECT_ID' } }, null, 2) + '\n',
  'utf8'
);

console.log('[3/6] Copying Backend (CobbDashboard)...');
const outBackendDir = path.join(OUTPUT_DIR, 'CobbDashboard');
ensureDir(outBackendDir);
ensureDir(path.join(outBackendDir, 'uploads'));

for (const entry of fs.readdirSync(BACKEND_DIR, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') && entry.name !== 'seed_pundri_admin.js') {
    fs.copyFileSync(path.join(BACKEND_DIR, entry.name), path.join(outBackendDir, entry.name));
  }
}
fs.copyFileSync(path.join(BACKEND_DIR, 'package.json'), path.join(outBackendDir, 'package.json'));
fs.copyFileSync(path.join(BACKEND_DIR, 'package-lock.json'), path.join(outBackendDir, 'package-lock.json'));
fs.copyFileSync(path.join(BACKEND_DIR, '.env.lite.example'), path.join(outBackendDir, '.env.example'));
fs.copyFileSync(path.join(BACKEND_DIR, 'store_config.template.json'), path.join(outBackendDir, 'store_config.template.json'));

const outRoutesDir = path.join(outBackendDir, 'routes');
ensureDir(outRoutesDir);
for (const entry of fs.readdirSync(path.join(BACKEND_DIR, 'routes'), { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) {
    fs.copyFileSync(path.join(BACKEND_DIR, 'routes', entry.name), path.join(outRoutesDir, entry.name));
  }
}

console.log('[4/6] Copying WhatsApp Gateway...');
const outGatewayDir = path.join(OUTPUT_DIR, 'whatsapp_gateway');
ensureDir(outGatewayDir);
for (const entry of fs.readdirSync(GATEWAY_DIR, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.js')) {
    fs.copyFileSync(path.join(GATEWAY_DIR, entry.name), path.join(outGatewayDir, entry.name));
  }
}
fs.copyFileSync(path.join(GATEWAY_DIR, 'package.json'), path.join(outGatewayDir, 'package.json'));
fs.copyFileSync(path.join(GATEWAY_DIR, 'package-lock.json'), path.join(outGatewayDir, 'package-lock.json'));

console.log('[5/6] Writing .gitignore, SETUP.bat, and start_lite.bat...');
fs.writeFileSync(
  path.join(OUTPUT_DIR, '.gitignore'),
  `node_modules/
.env
*.log
CobbDashboard/firebase-admin.json
CobbDashboard/store_config.json
CobbDashboard/sent_bills.txt
CobbDashboard/customer_numbers.txt
CobbDashboard/automation_dispatches.json
CobbDashboard/*.bak
CobbDashboard/backups/
CobbDashboard/*.jsonl
whatsapp_gateway/.wwebjs_auth/
whatsapp_gateway/.wwebjs_cache/
whatsapp_gateway/dispatch_ledger.json
whatsapp_gateway/review_sessions.json
whatsapp_gateway/nps_queue.json
cobb-ui/.firebase/
cobb-ui/.firebaserc
cobb-ui/dist/runtime-config.js
`,
  'utf8'
);

fs.writeFileSync(
  path.join(OUTPUT_DIR, 'SETUP.bat'),
  `@echo off
title Partner Store - First Time Setup
echo ============================================================
echo   WhatsApp + Dashboard Lite - Installing Dependencies
echo ============================================================
echo.
echo [1/2] Installing Backend dependencies...
cd CobbDashboard
call npm install --omit=dev
echo.
echo [2/2] Installing WhatsApp Gateway dependencies...
cd ..\\whatsapp_gateway
call npm install --omit=dev
cd ..
echo.
echo ============================================================
echo   Dependencies Installed!
echo   Next: Configure CobbDashboard\\.env, firebase-admin.json,
echo   and cobb-ui\\dist\\runtime-config.js, then run start_lite.bat
echo ============================================================
pause
`,
  'utf8'
);

fs.writeFileSync(
  path.join(OUTPUT_DIR, 'start_lite.bat'),
  `@echo off
if exist "%LOCALAPPDATA%\\Programs\\nodejs" set "PATH=%LOCALAPPDATA%\\Programs\\nodejs;%PATH%"
if exist "C:\\Program Files\\nodejs" set "PATH=C:\\Program Files\\nodejs;%PATH%"
title Store Dashboard & WhatsApp Lite Launcher
echo ========================================================
echo Starting WhatsApp Gateway + Dashboard Server
echo ========================================================
echo.

del /q "%~dp0whatsapp_gateway\\.wwebjs_auth\\session-cobb-pos-session\\*Singleton*" >nul 2>&1
del /q "%~dp0whatsapp_gateway\\.wwebjs_auth\\session-cobb-pos-session\\DevToolsActivePort" >nul 2>&1
del /q "%~dp0whatsapp_gateway\\.wwebjs_auth\\session-cobb-pos-session\\.parentlock" >nul 2>&1

echo [1/2] Starting Backend + Compiled Dashboard on Port 5000...
start "Store Dashboard Backend" cmd /c "cd CobbDashboard && node server.js"
timeout /t 3 /nobreak >nul

echo [2/2] Opening Dashboard in Browser (http://localhost:5000)...
start http://localhost:5000

echo.
echo Running! Backend supervises WhatsApp Gateway, POS Listener, and Cloud Sync automatically.
pause
`,
  'utf8'
);

console.log('[6/7] Writing README_SETUP.md...');
fs.writeFileSync(
  path.join(OUTPUT_DIR, 'README_SETUP.md'),
  `# Store Dashboard & WhatsApp Lite - Setup Guide

## Included Modules
- **Today's Sales KPI Strip** (Revenue, Cash / UPI / Card Split, Bills count, Average Order Value, Week & Month totals)
- **Live Store Pulse / Transactions & Bills** (real-time POS bill stream & search)
- **Automation Engine** (Auto WhatsApp bill receipts on POS checkout + Gateway QR pairing + Test WhatsApp message)
- **Cloud Phone Link** (isolated Firebase Hosting + Firestore sync for your store only)

## Quick Setup Steps
1. Run \`SETUP.bat\` to install Node.js dependencies for \`CobbDashboard\` and \`whatsapp_gateway\`.
2. Copy \`CobbDashboard\\.env.example\` to \`CobbDashboard\\.env\` and fill in SQL Server, Store Name / Address / Helpline / Manager, and Firebase details.
3. Place your Firebase Admin SDK key at \`CobbDashboard\\firebase-admin.json\`.
4. Edit \`cobb-ui\\dist\\runtime-config.js\` with your store details and Firebase Web App config.
5. To deploy Phone Link, copy \`cobb-ui\\.firebaserc.example\` to \`cobb-ui\\.firebaserc\` with your Firebase Project ID and run \`npx -y firebase-tools deploy --only hosting,firestore:rules\` inside \`cobb-ui\\\`.
6. Run \`start_lite.bat\`, open \`http://localhost:5000\`, go to **Automation Engine**, and scan the WhatsApp QR code.
`,
  'utf8'
);

console.log('[7/7] Restoring full-edition cobb-ui/dist for main workspace...');
const fullEnv = { ...process.env };
delete fullEnv.VITE_APP_EDITION;
execSync('npm run build', {
  cwd: UI_DIR,
  stdio: 'inherit',
  env: fullEnv,
});

console.log('\n============================================================');
console.log('  Package ready at:', OUTPUT_DIR);
console.log('============================================================\n');
