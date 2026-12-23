// CDP screenshot: node tools/shot.mjs <url> <width> <height> <clip> <out> [dsf]
//   clip: <px> | auto:SELECTOR (page top -> selector bottom) | box:SELECTOR (selector top -> bottom)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [url, wS, hS, clipS, out, dsfS] = process.argv.slice(2);
const W = +wS, H = +hS, DSF = +(dsfS || 2);
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new','--no-sandbox','--disable-gpu',
  '--hide-scrollbars','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,
  `--user-data-dir=/tmp/cdp-${port}`,'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) break; } catch (e) {} await sleep(150); }
const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const cmd = (method, params = {}) => { const i = ++id; return new Promise((res, rej) => { pend.set(i, m => m.error ? rej(new Error(method + ' ' + JSON.stringify(m.error))) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); }); };
const evalJS = async (expression) => (await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: W < 600 });
await cmd('Page.navigate', { url });
await sleep(1500);
await evalJS(`(async()=>{const h=document.body.scrollHeight;for(let y=0;y<h;y+=350){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,70));}window.scrollTo(0,0);await new Promise(r=>setTimeout(r,250));return h})()`);
await evalJS(`(async()=>{document.querySelectorAll('img[loading="lazy"]').forEach(i=>{i.loading='eager'});const imgs=[...document.images];await Promise.all(imgs.map(i=>i.decode().catch(()=>{})));return imgs.length})()`);
await evalJS(`new Promise(r=>{let n=0;const t=setInterval(()=>{if([...document.images].every(i=>i.complete)||++n>100){clearInterval(t);r()}},80)})`);
await sleep(500);
const info = await evalJS(`JSON.stringify({iw:innerWidth,ih:innerHeight,sh:document.body.scrollHeight,
  broken:[...document.images].filter(i=>!i.naturalWidth).map(i=>i.currentSrc||i.src)})`);
console.log('INFO', info);
let clip;
if (clipS.startsWith('auto:') || clipS.startsWith('box:')) {
  const fromTop = clipS.startsWith('auto:');
  const sel = clipS.slice(fromTop ? 5 : 4);
  const r = await evalJS(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const b=e.getBoundingClientRect();return {top:Math.floor(b.top+window.scrollY),bottom:Math.ceil(b.bottom+window.scrollY)}})()`);
  if (!r) throw new Error('selector not found: ' + sel);
  const y = fromTop ? 0 : Math.max(0, r.top - 8);
  clip = { x: 0, y, width: W, height: Math.min(r.bottom + 8 - y, 12000), scale: 1 };
  console.log('CLIP', sel, 'y', clip.y, 'height', clip.height);
} else if (clipS.startsWith('max:')) {
  const sels = clipS.slice(4).split(',');
  const bottom = await evalJS(`Math.max(...${JSON.stringify(sels)}.map(s=>{const e=document.querySelector(s);return e?e.getBoundingClientRect().bottom+window.scrollY:0}))`);
  if (!bottom) throw new Error('no selector found in ' + clipS);
  clip = { x: 0, y: 0, width: W, height: Math.min(Math.ceil(bottom + 12), 12000), scale: 1 };
  console.log('CLIP max height', clip.height);
} else {
  clip = { x: 0, y: 0, width: W, height: +clipS, scale: 1 };
}
const shot = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('WROTE', out, (fs.statSync(out).size / 1048576).toFixed(2) + ' MB');
ws.close(); chrome.kill(); process.exit(0);
