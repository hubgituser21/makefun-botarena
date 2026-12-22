// Takes the four screenshots from the running app in headless Microsoft Edge, unedited:
//   node tools/capture.mjs [output directory]
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'screenshots'));
const edge = process.env.EDGE ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 8417;
const shots = [['01-arena.png', 'arena'], ['02-replay.png', 'replay'], ['03-leaderboard.png', 'leaderboard'], ['04-compare.png', 'compare']];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const server = spawn(process.execPath, [join(root, 'serve.ts'), '--port', String(port)], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'botarena-edge-'));
const browser = spawn(edge, ['--headless=new', '--use-angle=d3d11', '--force_high_performance_gpu', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--no-first-run', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });

try {
  const debuggerUrl = await new Promise((found, failed) => {
    let text = '';
    const timer = setTimeout(() => failed(new Error(`Edge did not start: ${text}`)), 20000);
    browser.stderr.on('data', (chunk) => {
      text += chunk;
      const match = /DevTools listening on (ws:\S+)/.exec(text);
      if (match) { clearTimeout(timer); found(match[1]); }
    });
  });
  const pages = await (await fetch(`http://${new URL(debuggerUrl).host}/json/list`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((opened, failed) => { socket.onopen = opened; socket.onerror = failed; });
  let id = 0;
  const waiting = new Map();
  const problems = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { waiting.get(message.id)(message.result ?? message.error); waiting.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Log.entryAdded') problems.push(message.params.entry.text);
  };
  const send = (method, params = {}) => new Promise((done) => { waiting.set(++id, done); socket.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  mkdirSync(out, { recursive: true });
  for (const [file, shot] of shots) {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/?shot=${shot}` });
    for (let tries = 0; tries < 50; tries++) {
      await wait(100);
      const { result } = await send('Runtime.evaluate', { expression: "document.readyState === 'complete' && location.search.includes('view=') && document.querySelector('main > div') !== null" });
      if (result?.value) break;
    }
    await wait(300);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const bytes = Buffer.from(data, 'base64');
    writeFileSync(join(out, file), bytes);
    const { result } = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollWidth' });
    console.log(file, bytes.length, 'bytes', bytes.length > 262144 ? 'TOO LARGE' : 'ok', 'page width', result.value);
  }
  socket.close();
  if (problems.length) { console.error('Page errors:', problems); process.exitCode = 1; }
} finally {
  spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore' });
  server.kill();
  await wait(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { console.warn('Temporary profile left at', profile); }
}
