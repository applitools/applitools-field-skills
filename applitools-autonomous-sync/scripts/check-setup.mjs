#!/usr/bin/env node
// Check this folder is ready for the skill: Node, the API key, the .env read guard, and (optional) local runs.
// Read-only. No dependencies. Never prints the key.
//
//   node check-setup.mjs [--env .env]
//
// Key: $APPLITOOLS_API_KEY, else ./.env (or --env FILE), the same order every script uses. The key is proven with
// one read (GET /api/testsuite-defs?limit=1). Exit 0 = ready (warnings allowed); 1 = the key was rejected or the
// API could not be reached; 2 = no key found.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const i = args.indexOf('--env');
const envFile = i >= 0 ? args[i + 1] : '.env';
const shown = /^\.{1,2}\//.test(envFile) || path.isAbsolute(envFile) ? envFile : `./${envFile}`;
const line = (label, text) => console.log(`  ${label.padEnd(11)} ${text}`);

console.log('Autonomous setup check');

// Node
const [major, minor] = process.versions.node.split('.').map(Number);
line('node', `${process.versions.node}${major > 20 || (major === 20 && minor >= 6) ? '' : ' (local runs with node --env-file need 20.6+)'}`);

// Key
const fromFile = fs.existsSync(envFile)
  ? fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1]
  : undefined;
const fromEnv = process.env.APPLITOOLS_API_KEY || undefined;
const key = fromEnv ?? fromFile;
if (!key) {
  line('key', 'NOT FOUND');
  console.log(`
Set the key one of two ways, then run this check again:
  - a file ${shown} in this folder with the line   APPLITOOLS_API_KEY=<your key>
  - or an environment variable:                     export APPLITOOLS_API_KEY=<your key>
Never paste the key into the chat.`);
  process.exit(2);
}
line('key', fromEnv ? 'found in the APPLITOOLS_API_KEY environment variable' : `found in ${shown}`);
if (fromEnv && fromFile && fromEnv !== fromFile) {
  line('', `note: it differs from ${shown}; the environment variable wins. Unset it to use the file.`);
}

const redact = (s) => s.split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
let ok = false;
try {
  const res = await fetch(`${server}/api/testsuite-defs?limit=1&apiKey=${encodeURIComponent(key)}`);
  if (res.ok) { ok = true; line('', 'accepted by the Autonomous API'); }
  else line('', `REJECTED by the Autonomous API (HTTP ${res.status}): ${redact(await res.text()).slice(0, 200)}`);
} catch (e) {
  line('', `could not reach ${server}: ${redact(String(e.message ?? e))}`);
}

// The .env read guard: Claude Code should not open the key file itself.
let deny = [];
try { deny = JSON.parse(fs.readFileSync('.claude/settings.json', 'utf8')).permissions?.deny ?? []; } catch { /* none */ }
if (deny.some((r) => /^Read\((\.\/)?\.env\)$/.test(r))) line('guard', 'ok: Read(./.env) is denied in .claude/settings.json');
else line('guard', 'MISSING: add "Read(./.env)" to permissions.deny in .claude/settings.json so Claude never opens the key file');

// Optional local runs.
const local = fs.existsSync('node_modules/@applitools/eyes-playwright') && fs.existsSync('node_modules/@playwright/test');
line('local runs', local ? 'ready (@playwright/test and @applitools/eyes-playwright installed)' : 'not set up (optional)');

process.exit(ok ? 0 : 1);
