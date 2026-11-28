#!/usr/bin/env node
// 装好以后做的事：install.sh 最后运行它。图标坏了、程序挪了地方，也可以单独运行：node setup.mjs
//   1. 检查 Codex 登录
//   2. 在 Mac 上制作应用图标和桌面快捷方式
//   3. 启动后台服务，打开浏览器首页
//   4. 打印几句用法
// 测试用的环境变量：VIBE_LEARNING_APP_DIR（图标放哪）、VIBE_LEARNING_DESKTOP（快捷方式放哪）、VIBE_LEARNING_NO_OPEN（不打开）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codexCommand } from './codex-agent.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'Vibe Learning';
const DATA = process.env.VIBE_LEARNING_HOME || process.env.VISUAL_LEARNING_HOME || path.join(os.homedir(), '.vibe-learning');
const PORT = Number(process.env.VIBE_LEARNING_PORT || process.env.VISUAL_LEARNING_PORT) || 4178;
const mac = process.platform === 'darwin';
const notes = [];

try {
  execFileSync(codexCommand(), ['login', 'status'], { stdio: 'ignore', windowsHide: true, timeout: 20000 });
} catch (e) {
  if (e.code === 'ENOENT') {
    console.error('找不到 codex 命令。装好 Codex 后再运行一次。');
    process.exit(1);
  }
  notes.push('请在终端运行 codex login status 检查登录。需要登录时，运行 codex login。');
}

fs.mkdirSync(DATA, { recursive: true });
const app = mac ? makeMacApp() : '';

let up = false;
if (!process.env.VIBE_LEARNING_NO_OPEN) {
  try {
    if (app) execFileSync('/usr/bin/open', [app]);
    else execFileSync(process.execPath, [path.join(HERE, 'serve.mjs')], { stdio: 'inherit' });
    for (let i = 0; i < 60 && !up; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try { up = (await (await fetch(`http://127.0.0.1:${PORT}/__vl`, { signal: AbortSignal.timeout(500) })).json()).app === 'vibe-learning'; } catch { /* 还没起来 */ }
    }
  } catch { /* 下面说 */ }
  if (!up) notes.push(`首页没能自动打开。在项目目录运行 node serve.mjs，或者查看日志 ${path.join(DATA, 'server.log')}。`);
}

console.log(`
✓ Vibe Learning 装好了。${up ? `首页地址是 http://127.0.0.1:${PORT}/。` : ''}

以后怎么打开
  · 在项目目录运行 node serve.mjs，或在 Codex 里用 $vibe-learning${mac ? '\n  · 也可以点桌面上的「Vibe Learning」' : ''}

怎么用
  1. 在首页写一句想学的东西，按回车。AI 一边讲一边画图；有先后的事，图会分几页，点「下一步」往下翻。
  2. 哪一段没看懂，用鼠标选中它，点「问 Codex」，问答会挂在旁边。
  3. 想看看自己懂没懂：鼠标移到回答上，点右上角的复述图标，用自己的话讲一遍，AI 会把你讲的画出来，帮你改对。

要知道的
  · 用你自己的 Codex 登录和用量。
  · 学习记录只存在这台电脑上（${DATA.replace(os.homedir(), '~')}）。
  · 默认可读项目里的文本资料和这个项目列出的资料路径。
${notes.length ? '\n还要注意\n' + notes.map((n) => '  · ' + n).join('\n') + '\n' : ''}`);

function makeMacApp() {
  const appDir = process.env.VIBE_LEARNING_APP_DIR || (writable('/Applications') ? '/Applications' : path.join(os.homedir(), 'Applications'));
  const desktop = process.env.VIBE_LEARNING_DESKTOP || path.join(os.homedir(), 'Desktop');
  const app = path.join(appDir, NAME + '.app');
  fs.mkdirSync(appDir, { recursive: true });
  execFileSync(process.execPath, [path.join(HERE, 'mac', 'make-app.mjs'), appDir], { stdio: 'inherit' });
  const link = path.join(desktop, NAME);
  try {
    let st = null;
    try { st = fs.lstatSync(link); } catch { /* 没有 */ }
    if (st && !st.isSymbolicLink()) console.log(`桌面上已经有一个「${NAME}」，没有动它。`);
    else {
      if (st) fs.unlinkSync(link);
      fs.symlinkSync(app, link);
      console.log(`桌面上放了快捷方式：${link}`);
    }
  } catch {
    notes.push(`桌面上的快捷方式没放上。可以在「应用程序」里找到 ${NAME}，把它拖到桌面或程序坞。`);
  }
  return app;
}

function writable(dir) {
  try { fs.accessSync(dir, fs.constants.W_OK); return true; } catch { return false; }
}
