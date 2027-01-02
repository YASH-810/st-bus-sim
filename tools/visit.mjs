// A first visit in a real browser: menu, Solo, choose a road, drive. Fails on any page error. Run after a build: node tools/visit.mjs
import { spawn } from 'node:child_process'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { preview } from 'vite';
const site = await preview({ preview: { port: 5190, strictPort: true } }), wait = ms => new Promise(r => setTimeout(r, ms)), t0 = Date.now(), errors = [];
const chrome = spawn(process.env.CHROME || 'google-chrome', ['--headless=new', '--no-sandbox', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=640,360', '--remote-debugging-port=9377', '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'visit-')), 'about:blank'], { stdio: 'ignore' });
let code = 1;
try {
  let tab; for (let i = 0; i < 60 && !tab; i++) { await wait(500); tab = await fetch('http://127.0.0.1:9377/json').then(r => r.json()).then(l => l.find(q => q.type === 'page')).catch(() => null); } if (!tab) throw new Error('the browser did not start');
  const ws = new WebSocket(tab.webSocketDebuggerUrl), calls = new Map(); let id = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) calls.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise(r => { calls.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async text => { const m = await send('Runtime.evaluate', { expression: text, returnByValue: true }); if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description); return m.result?.result?.value; };
  const until = async (what, text, s) => { const end = Date.now() + s * 1000; while (Date.now() < end) { if (await js(text)) return console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s: ${what}`); await wait(500); } throw new Error(`${what}: not after ${s} s. Stage: ${await js('document.getElementById("stage")?.textContent')}`); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: 'http://localhost:5190/' });
  await until('menu', `document.getElementById('menu')?.dataset.page === 'home' && !document.getElementById('menu').hidden && document.readyState === 'complete' && !!document.querySelector('[data-map="wai-panchgani"]')?.onclick`, 60);
  const early = await js(`performance.getEntriesByType('resource').map(r => r.name).filter(n => /\\/(map|models)\\//.test(n)).join()`); if (early) throw new Error('the menu loaded the game: ' + early);
  await js(`document.querySelector('[data-go=solo]').click()`); await js(`document.querySelector('[data-map="wai-panchgani"]').click()`);
  await until('loading screen', `!document.getElementById('loading').hidden`, 20); await until('driving', `document.getElementById('loading').hidden && !document.getElementById('hud').hidden`, 600);
  await wait(5000); if (errors.length) throw new Error(errors.join('\n')); code = 0;
} catch (e) { console.error(e.message, errors.join('\n')); } finally { chrome.kill(); await site.close(); process.exit(code); }
