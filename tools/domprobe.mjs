// CDP probe: report how the home page builds its product cards.
import { spawn } from 'node:child_process';
const url = process.argv[2];
// Owner rule (26 Dec 2026): a headless tab on an Amazon page is an automated request.
if (/amazon\.|amzn\./i.test(String(url))) { console.error('domprobe: refusing an Amazon URL - the tag is for people only'); process.exit(3); }
const port = 9600 + Math.floor(Math.random() * 150);
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--disable-dev-shm-usage', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/cdp-${port}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) break; } catch (e) {} await sleep(150); }
const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const cmd = (method, params = {}) => { const i = ++id; return new Promise((res, rej) => { pend.set(i, m => m.error ? rej(new Error(method + JSON.stringify(m.error))) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); }); };
const evalJS = async (e) => (await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url });
await sleep(6000);
const probe = `JSON.stringify({pc:document.querySelectorAll('article.pc').length, amz:document.querySelectorAll('a[href*="amazon.eg/dp/"]').length, sample:(function(){var a=document.querySelector('a[href*="amazon.eg/dp/"]');if(!a)return null;var c=a.closest('[data-card]');return {href:a.getAttribute('href'),card:c?c.getAttribute('data-card'):null,name:c?c.getAttribute('data-name'):null,h3:(c&&c.querySelector('h3'))?c.querySelector('h3').textContent.slice(0,40):null};})()})`;
console.log(await evalJS(probe));
ws.close(); chrome.kill(); process.exit(0);
