import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_READ = 64 * 1024;
const MAX_WRITE = 512 * 1024;
export const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
};

export function localPath(name) {
  if (typeof name !== 'string' || !name.trim() || name.includes('\0')) throw new Error('需要填写文件路径。');
  const expanded = name.replace(/^~(?=[/\\]|$)/, os.homedir());
  if (process.platform === 'win32') {
    if (/^[/\\]{2}[?.][/\\]|^[A-Za-z]:(?![/\\])/.test(expanded) ||
        expanded.slice(path.parse(expanded).root.length).includes(':')) throw new Error('需要使用普通的文件路径。');
  }
  return expanded;
}

function tool(name, description, properties, required) {
  return { type: 'function', name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}

const PATH_ARG = { type: 'string', description: '项目内的相对路径，或资料的绝对路径' };
const READ = tool('Read', '读取 UTF-8 文本资料。文件较大时，可从返回的 nextOffset 继续读。', {
  path: PATH_ARG,
  offset: { type: 'integer', minimum: 0, description: '开始读取的字节位置，默认从头读' },
}, ['path']);
const LIST = tool('List', '列出一个资料目录里的文件和子目录。', { path: PATH_ARG }, ['path']);
const WRITE = tool('Write', '把学习者要保存的 Markdown 资料写进本项目的 files/ 目录。', {
  path: { type: 'string', description: '以 files/ 开头、以 .md 结尾的项目内相对路径' },
  text: { type: 'string', description: '完整的 Markdown 内容' },
}, ['path', 'text']);

export function projectFiles({ cwd, mode, sources, readAnywhere }) {
  if (mode === 'none') return { definitions: [], call: () => { throw new Error('这次回答没有资料工具。'); } };
  const realProject = fs.realpathSync(cwd);
  const roots = [{ logical: cwd, real: realProject }, ...sources.flatMap((entry) => {
    try {
      const logical = path.resolve(localPath(entry));
      if (inside(cwd, logical)) return []; // 项目内登记的资料继续受项目真实路径约束
      return [{ logical, real: fs.realpathSync(logical) }];
    } catch { return []; }
  })];
  // 同时检查原路径和真实路径，避免目录里的链接把读取范围扩大到别处。
  function readable(name) {
    const logical = path.resolve(cwd, localPath(name));
    const matches = roots.filter((root) => inside(root.logical, logical));
    if (!readAnywhere && !matches.length) throw new Error('这个路径不在本项目的资料范围内。');
    const real = fs.realpathSync(logical);
    if (!readAnywhere && !matches.some((root) => inside(root.real, real))) throw new Error('这个链接指向资料范围之外。');
    return real;
  }

  function read(name, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('读取位置无效。');
    const from = readable(name);
    if (!fs.statSync(from).isFile()) throw new Error('请选择一个文本文件。');
    const fd = fs.openSync(from, 'r');
    try {
      const buf = Buffer.alloc(MAX_READ + 1);
      const count = fs.readSync(fd, buf, 0, buf.length, offset);
      let end = Math.min(count, MAX_READ);
      if (count > MAX_READ) while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
      const bytes = buf.subarray(0, end);
      if (bytes.includes(0)) throw new Error('这个文件不是 UTF-8 文本。');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return count > MAX_READ ? JSON.stringify({ text, nextOffset: offset + end }) : text;
    } finally { fs.closeSync(fd); }
  }

  function write(name, text) {
    const segments = localPath(name).split(/[\\/]/);
    if (segments.shift() !== 'files' || !/\.md$/i.test(segments.at(-1) ?? '') ||
        segments.some((s) => !s || s.startsWith('.') || /[<>:"|?*\x00-\x1f]|[ .]$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(s))) {
      throw new Error('请提供 files/ 下的 Markdown 路径。');
    }
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_WRITE) throw new Error('资料太大或内容无效。');
    let parent = realProject;
    const file = segments.pop();
    for (const segment of ['files', ...segments]) {
      parent = path.join(parent, segment);
      try { fs.mkdirSync(parent); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const stat = fs.lstatSync(parent);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('资料目录不能经过链接。');
    }
    // 临时文件和目标在同一目录；替换目标时不会跟随同名文件的链接。
    const dest = path.join(parent, file);
    const temp = path.join(parent, '.' + randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temp, text, { flag: 'wx' });
      fs.renameSync(temp, dest);
    } finally { fs.rmSync(temp, { force: true }); }
    return '已保存：files/' + [...segments, file].join('/');
  }

  return {
    definitions: mode === 'learn' ? [READ, LIST, WRITE] : [READ, LIST],
    call(name, args) {
      if (name === 'Read') return read(args?.path, args?.offset);
      if (name === 'List') {
        const names = fs.readdirSync(readable(args?.path), { withFileTypes: true });
        return JSON.stringify(names.slice(0, 200).map((e) => e.name + (e.isDirectory() ? '/' : '')));
      }
      if (name === 'Write' && mode === 'learn') return write(args?.path, args?.text);
      throw new Error('这次回答不能使用这个工具。');
    },
  };
}
