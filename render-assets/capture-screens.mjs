/**
 * Captures high-DPI (1688x780 @ 2x DPR) real screenshots of QRmote's hero state,
 * all 5 controller presets, Trackball/Gyro modes, and a fully customized /cmd layout
 * directly from public/c.html using headless Chromium/Edge over CDP (zero npm deps).
 *
 * Output: render-assets/screens/{hero,ps,xbox,switch,retro,mini,trackball,gyro,custom}.png
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUT_DIR = path.join(__dirname, 'screens');

fs.mkdirSync(OUT_DIR, { recursive: true });

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Edge/Chrome executable. Set CHROME_PATH env var.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const SHOTS = [
  { name: 'hero', query: 'l=ps', label: 'Your amazing game', color: '#00e5ff' },
  { name: 'ps', query: 'l=ps', label: 'PlayStation layout', color: '#00e5ff' },
  { name: 'xbox', query: 'l=xbox', label: 'Xbox layout', color: '#22c55e' },
  { name: 'switch', query: 'l=switch', label: 'Switch layout', color: '#ff3c28' },
  { name: 'retro', query: 'l=retro', label: 'Retro layout', color: '#a78bfa' },
  { name: 'mini', query: 'l=mini', label: 'Minimal layout', color: '#38bdf8' },
  { name: 'trackball', query: 'l=trackball', label: 'Trackball layout', color: '#00e5ff', spin: true },
  { name: 'gyro', query: 'l=gyro', label: 'Gyro HUD', color: '#38bdf8', gyroTilt: true },
  { name: 'wheel', query: 'l=wheel', label: 'Scroll Wheel', color: '#00e5ff' },
  { name: 'trackpad', query: 'l=trackpad', label: 'Trackpad', color: '#00e5ff' },
  {
    name: 'custom',
    query: 'l=mini',
    label: 'Custom layout',
    color: '#f59e0b',
    cmd: {
      layout: 'mini',
      left: ['stick'],
      center: ['sys'],
      right: ['face', 'stick'],
      buttons: {
        1: '🛡',
        3: '⚡',
        n: '🔍',
        w: 'Scan',
        e: 'Fire',
        s: 'Jump',
        m: '⏯',
        p: '↺',
      },
      color: '#f59e0b',
      label: 'Custom layout',
    },
  },
];

const SHOTS_BY_NAME = Object.fromEntries(SHOTS.map((s) => [s.name, s]));

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    if (rel === '/c') rel = '/c.html';
    const filePath = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });

    if (rel === '/c.html') {
      let html = fs.readFileSync(filePath, 'utf8');
      html = html.replace(/<script[^>]*goatcounter[^>]*><\/script>/gi, '');

      const shotName = url.searchParams.get('shot') || '';
      const shot = SHOTS_BY_NAME[shotName];
      const idx = html.lastIndexOf('connectMqtt();');
      if (shot && idx >= 0) {
        const hookLines = [
          'connectMqtt();',
          'setTimeout(() => {',
          shot.cmd ? `  handleFeedback('demo/cmd', ${JSON.stringify(JSON.stringify(shot.cmd))});` : '',
          `  const dot = document.getElementById('statusDot');`,
          `  const hud = document.getElementById('hudPill');`,
          `  const txt = document.getElementById('hudText');`,
          `  if (dot) dot.dataset.state = 'connected';`,
          `  if (hud) hud.dataset.state = 'connected';`,
          `  if (txt) txt.textContent = ${JSON.stringify(shot.label)};`,
          `  document.body.style.setProperty('--accent', ${JSON.stringify(shot.color)});`,
          `  document.body.style.setProperty('--bar-glow', ${JSON.stringify(shot.color)});`,
          shot.spin ? `  state.trackball.vx = 0.56; state.trackball.vy = 0.30; rotateTrackballSphere(0.65, -0.4); drawTrackball();` : '',
          shot.gyroTilt ? `  state.gyro.x = 0.42; state.gyro.y = 0.26; updateGyroHud();` : '',
          `  window.dispatchEvent(new Event('resize'));`,
          '}, 100);',
        ].filter(Boolean).join('\n');
        html = html.slice(0, idx) + hookLines + html.slice(idx + 'connectMqtt();'.length);
      }

      res.end(html);
      return;
    }

    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function connectCdp(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(150);
  }
  throw new Error('Timed out waiting for Chromium DevTools endpoint');
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = nextId++;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
    ws.addEventListener('error', reject);
  });
}

const server = await startServer();
const httpPort = server.address().port;
const cdpPort = 9222 + Math.floor(Math.random() * 500);
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qrmote-cap-'));
const browserExe = findBrowser();

const proc = spawn(browserExe, [
  '--headless=new',
  `--remote-debugging-port=${cdpPort}`,
  `--user-data-dir=${userDataDir}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--hide-scrollbars',
  '--window-size=844,390',
  'about:blank',
], { stdio: 'ignore' });

try {
  const wsUrl = await connectCdp(cdpPort);
  const cdp = await createCdpClient(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 844,
    height: 390,
    deviceScaleFactor: 2,
    mobile: false,
  });

  for (const shot of SHOTS) {
    const u = `http://127.0.0.1:${httpPort}/c?${shot.query}&shot=${encodeURIComponent(shot.name)}`;
    await cdp.send('Page.navigate', { url: u });
    await sleep(420);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(OUT_DIR, `${shot.name}.png`);
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    console.log(`Captured ${shot.name}.png (${(Buffer.from(data, 'base64').length / 1024).toFixed(1)} KB)`);
  }

  cdp.close();
} finally {
  proc.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
