import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const localUrl = !process.env.GCC_COMMUNICATION_URL ||
  /^http:\/\/(127\.0\.0\.1|localhost):47832\/?$/.test(process.env.GCC_COMMUNICATION_URL);
let localServiceReady = false;
if (process.platform === 'win32' && localUrl) {
  try {
    const response = await fetch('http://127.0.0.1:47832/v1/health', { signal: AbortSignal.timeout(1500) });
    localServiceReady = response.ok && (await response.json()).status === 'ok';
  } catch { /* The local service has not started yet. */ }
}
if (process.platform === 'win32' && localUrl && !localServiceReady) {
  const runtime = 'node_modules/@embedded-postgres/windows-x64/native/bin/initdb.exe';
  const available = [
    join(root, 'tmp/gcc-postgres-runtime', runtime),
    join(process.env.LOCALAPPDATA ?? '', 'Gaming-OCD/communication-dev/runtime', runtime),
  ].some(existsSync);
  if (available) {
    const setup = spawnSync('powershell', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'scripts/Start-LocalCommunication.ps1'),
    ], { cwd: root, stdio: 'inherit' });
    if (setup.status !== 0) process.exit(setup.status ?? 1);
  } else {
    console.warn('Local accounts need the communication service. Run pnpm communication:dev to set it up.');
  }
}

const app = spawn('pnpm', ['--filter', 'desktop', 'tauri', 'dev', ...process.argv.slice(2)], {
  cwd: root, stdio: 'inherit', shell: process.platform === 'win32',
});
app.on('error', error => { console.error(error.message); process.exitCode = 1; });
app.on('exit', code => { process.exitCode = code ?? 1; });
