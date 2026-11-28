// 打开首页，写一句话开新项目，等真实回答写完。用临时数据目录，见 AGENTS.md。
// 用法：node e2e.mjs <服务地址> <一句话> <截图目录> [最多等几秒]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [base, q, outDir, waitSec = '150'] = process.argv.slice(2);
if (!base || !q || !outDir) throw new Error('需要服务地址、问题和截图目录。');
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(path.resolve(outDir), 'prof-'));
const browser = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  '--window-size=1500,950', 'about:blank',
], { stdio: 'ignore', windowsHide: true });
let browserError;
const closed = new Promise((resolve) => {
  browser.once('close', resolve);
  browser.once('error', (e) => { browserError = e; resolve(); });
});
let ws;
let id = 0;
const pending = new Map();

try {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    if (browserError) throw browserError;
    try {
      const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]);
      const tabs = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(500) })).json();
      page = tabs.find((tab) => tab.type === 'page');
    } catch { /* 浏览器还没准备好 */ }
    if (!page) await sleep(200);
  }
  if (!page) throw new Error('浏览器没有打开测试页面。');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (m) => {
    const reply = JSON.parse(m.data);
    const waiter = pending.get(reply.id);
    if (!waiter) return;
    pending.delete(reply.id);
    if (reply.error) waiter.reject(new Error(reply.error.message));
    else waiter.resolve(reply.result);
  });
  ws.addEventListener('close', () => {
    for (const waiter of pending.values()) waiter.reject(new Error('浏览器连接已关闭。'));
    pending.clear();
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: base + '/' });
  await sleep(1500);
  await shot('e2e-1-home');
  await ev(`(()=>{const t=document.getElementById('q');t.value=${JSON.stringify(q)};t.dispatchEvent(new Event('input'));document.getElementById('go').click();return 1})()`);
  await sleep(6000);
  console.log('url after start:', await ev('location.href'));
  await shot('e2e-2-answering');
  const started = Date.now();
  for (;;) {
    await sleep(3000);
    const state = await ev(`(()=>({pending:!!document.getElementById('pending'),qa:document.querySelectorAll('#main .qa').length,status:document.getElementById('ask-status')?.textContent,title:document.title}))()`);
    if (!state.pending && state.qa > 0) {
      console.log('answered in', Math.round((Date.now() - started) / 1000), 's', state);
      break;
    }
    if (Date.now() - started > Number(waitSec) * 1000) throw new Error('等待回答超时 ' + JSON.stringify(state));
  }
  await sleep(4000);
  await shot('e2e-3-done');
  console.log('final:', await ev(`(()=>({title:document.title,crumb:document.getElementById('crumbs').textContent,figs:document.querySelectorAll('#main .view-fig').length,starters:document.querySelectorAll('.fq').length}))()`));
} finally {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
    await Promise.race([closed, sleep(4000, undefined, { ref: false })]);
    ws.close();
  }
  if (browser.exitCode === null && browser.signalCode === null) browser.kill();
  await closed;
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
