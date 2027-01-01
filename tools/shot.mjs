// Saves the same frozen moment at any graphics level. The dev server must be running.
// node tools/shot.mjs folder name '{"level":9,"s":300,"time":2,"rain":true,"lights":1,"v":12}' [name json ...]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [folder, ...rest] = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'shot-')), wait = ms => new Promise(r => setTimeout(r, ms)); mkdirSync(folder, { recursive: true });
const p = spawn(process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--hide-scrollbars', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,720', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank']);
try {
  const base = await new Promise((ok, no) => { let s = ''; p.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/([^/]+)\//); if (m) ok(m[1]); }); p.on('exit', () => no(new Error('Chrome closed'))); });
  const tab = (await (await fetch(`http://${base}/json`)).json()).find(t => t.type === 'page'), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let id = 0; const jobs = new Map(), send = (method, params = {}) => new Promise(r => { jobs.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Network.loadingFailed') console.log('FAILED', m.params.type, m.params.errorText, m.params.blockedReason ?? '', JSON.stringify(m.params.corsErrorStatus ?? '')); if (m.id) { jobs.get(m.id)(m.result ?? m.error); jobs.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('ERROR', JSON.stringify(m.params.exceptionDetails).slice(0, 600)); else if (m.method === 'Runtime.consoleAPICalled' && /error|warning/.test(m.params.type)) console.log(m.params.type, m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 1800)); };
  await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const get = async expression => (await send('Runtime.evaluate', { expression })).result?.value;
  console.log(await get(`(g=>g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL))(document.createElement('canvas').getContext('webgl2'))`));
  for (let i = 0; i < rest.length; i += 2) {
    if (i) await get(`pose(${rest[i + 1]})`); else await send('Page.navigate', { url: `http://localhost:5180/?shot=${encodeURIComponent(rest[i + 1])}` }); let ready = false; for (let k = 0; k < 120 && !(ready = await get('document.title') === 'shot ready'); k++) { await wait(250); if (/could not/.test(await get('document.getElementById("load")?.textContent'))) break; }
    await wait(150); writeFileSync(join(folder, rest[i] + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log(rest[i], ready ? 'ok' : 'NOT READY: ' + await get('document.getElementById("load")?.textContent'), await get(`took + ' ms '`));
  }
} finally { p.kill(); await wait(400); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome still closing: the temp folder is cleaned up later */ } }
