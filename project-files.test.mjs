import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { projectFiles } from './project-files.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-project-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, '项目');
  const other = path.join(root, '资料');
  fs.mkdirSync(cwd);
  fs.mkdirSync(other);
  const source = path.join(other, '允许.md');
  const outside = path.join(other, '私有.md');
  fs.writeFileSync(source, '明确列出的资料');
  fs.writeFileSync(outside, '项目外的资料');
  return { cwd, other, source, outside };
}

test('只能读取项目内和授权来源，且可连续读取较长的 UTF-8 文本', (t) => {
  const { cwd, source, outside } = fixture(t);
  const text = 'a'.repeat(65535) + '你好';
  fs.writeFileSync(path.join(cwd, '长文.md'), text);
  const files = projectFiles({ cwd, mode: 'learn', sources: [source] });
  assert.equal(files.call('Read', { path: source }), '明确列出的资料');
  assert.throws(() => files.call('Read', { path: outside }), /资料范围/);
  const first = JSON.parse(files.call('Read', { path: '长文.md' }));
  assert.equal(first.text + files.call('Read', { path: '长文.md', offset: first.nextOffset }), text);
  const wide = projectFiles({ cwd, mode: 'research', sources: [], readAnywhere: true });
  assert.equal(wide.call('Read', { path: outside }), '项目外的资料');
});

test('项目内的链接不会扩大读取或写入权限', (t) => {
  const { cwd, other, outside } = fixture(t);
  const link = path.join(cwd, '链接');
  fs.mkdirSync(path.join(cwd, 'files'));
  fs.symlinkSync(other, link, 'junction');
  fs.symlinkSync(other, path.join(cwd, 'files', '链接'), 'junction');
  const files = projectFiles({ cwd, mode: 'learn', sources: [link] });
  assert.throws(() => files.call('Read', { path: '链接/私有.md' }), /链接/);
  assert.throws(() => files.call('Write', { path: 'files/链接/私有.md', text: '不能覆盖' }), /链接/);
  assert.equal(fs.readFileSync(outside, 'utf8'), '项目外的资料');
});

test('只有答题能在 files 下保存 Markdown', (t) => {
  const { cwd } = fixture(t);
  const args = { path: 'files/复习/笔记.md', text: '第一次' };
  const files = projectFiles({ cwd, mode: 'learn', sources: [] });
  assert.equal(files.call('Write', args), '已保存：files/复习/笔记.md');
  files.call('Write', { ...args, text: '第二次' });
  assert.equal(fs.readFileSync(path.join(cwd, args.path), 'utf8'), '第二次');
  for (const path of ['files/../topic.json', 'files/../../越界.md', 'files/样例.ps1', 'files/笔记.md:流']) {
    assert.throws(() => files.call('Write', { ...args, path }), /路径/);
  }
  const research = projectFiles({ cwd, mode: 'research', sources: [] });
  assert.throws(() => research.call('Write', args), /不能使用/);
  const none = projectFiles({ cwd, mode: 'none', sources: [] });
  assert.deepEqual(none.definitions, []);
  assert.throws(() => none.call('Read', { path: args.path }), /没有资料工具/);
});
