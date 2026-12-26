import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '..');
const SERVICE_ACCOUNT_PATH = path.resolve(UI_DIR, '..', 'CobbDashboard', 'firebase-admin.json');

const env = { ...process.env };
if (!env.GOOGLE_APPLICATION_CREDENTIALS && !env.FIREBASE_TOKEN && fs.existsSync(SERVICE_ACCOUNT_PATH)) {
  env.GOOGLE_APPLICATION_CREDENTIALS = SERVICE_ACCOUNT_PATH;
  console.log('[DeployHosting] Using service account:', SERVICE_ACCOUNT_PATH);
}

const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const args = [
  '-y',
  'firebase-tools',
  'deploy',
  '--only',
  'hosting:cobb-store,hosting:cobb-nigdhu,hosting:cobb-hq',
  '--project',
  'cobb-store',
  '--non-interactive',
  '--config',
  'firebase.json'
];

const res = spawnSync(cmd, args, {
  cwd: UI_DIR,
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

process.exit(res.status ?? 1);
