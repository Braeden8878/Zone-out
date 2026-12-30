// Small Chrome DevTools driver (no packages). Own temp profile; only kills the Chrome it started.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
export async function launch({ url, width = 1280, height = 720, dpr = 1, uncapped = false, extra = [] }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zo-gfx-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--hide-scrollbars', `--window-size=${width},${height}`, ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []), ...extra, 'about:blank'];
  const proc = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', args, { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 200));
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(); const errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') {const x=m.params.exceptionDetails;errors.push((x.exception?.description||x.text)+' @ '+(x.url||'')+':'+x.lineNumber+' '+(x.stackTrace?.callFrames||[]).slice(0,8).map(f=>f.functionName+':'+(f.lineNumber+1)).join(' < '))}
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise(r => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 1800));
  const evaluate = async src => {
    const m = await send('Runtime.evaluate', { expression: `(async()=>{${src}})()`, awaitPromise: true, returnByValue: true });
    if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text);
    return m.result.result.value;
  };
  const shot = async (file, q = 88) => { const m = await send('Page.captureScreenshot', { format: 'jpeg', quality: q }); fs.writeFileSync(file, Buffer.from(m.result.data, 'base64')); };
  const close = async () => { await send('Browser.close').catch(() => {}); await new Promise(r => setTimeout(r, 600)); proc.kill(); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} };
  return { evaluate, shot, close, errors, send };
}
// Same map (seed), same spot, same people around, every time.
export const SCENE = `
window.scene = async (theme, night, opts = {}) => {
  const g = window.__game; const wait = ms => new Promise(r => setTimeout(r, ms));
  let s = 12345; const real = Math.random; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.clearTransientState(); g.forceMode = 'solo'; g.forceBoss = false; g.forceModifier = night ? 'night' : 'none';
  g.settings.quality = opts.quality || 'high'; g.resize();
  g.setupMatch(theme, 'normal', false, 4242); g.beginDrop();
  if (night) g.modifier = 'night';
  g.flight = null; g.banner = null; g.toasts.length = 0;
  const p = g.player; const m = g.map;
  let at;
  const pool = m.hazards.filter(h => h.shape !== 'rect')[0];
  if (pool) at = nearestWalkable(m, pool.x + pool.rx + 110, pool.y + 40);
  else { const b = m.buildings.filter(b => b.x > 900 && b.y > 900 && b.x < 7000 && b.y < 7000 && !m.decals.some(d => d.type === 'compound' && b.x > d.x - 700 && b.x < d.x + d.w + 700 && b.y > d.y - 500 && b.y < d.y + d.h + 500))[2]; at = nearestWalkable(m, b.x + b.w + 170, b.y + b.h + 40); }
  g.characters.forEach((c, i) => { c.dropState = null; c.altitude = 0; c.landedTime = 0;
    const q = c === p ? at : i < 7 ? nearestWalkable(m, at.x + Math.cos(i) * 300, at.y + Math.sin(i) * 230) : nearestWalkable(m, 600 + (i * 977) % 6800, 600 + (i * 1777) % 6800); c.x = q.x; c.y = q.y; });
  p.devGod = true; g.camera.setZoom(1, true); g.camera.snapTo(p.x, p.y); g.focus = p;
  Math.random = real;
  await wait(opts.settle || 1200);
};`;
export const THEMES = ['forest', 'desert', 'village', 'workshop', 'island', 'city', 'volcano', 'gingerbread'];
