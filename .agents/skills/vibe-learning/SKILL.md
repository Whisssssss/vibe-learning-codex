---
name: vibe-learning
description: 在当前仓库打开本机 Vibe Learning 学习页，用一句中文问题创建学习项目，或处理这套学习服务的启动和登录问题。
---

# Vibe Learning

本技能位于仓库的 `.agents/skills/vibe-learning/`。从仓库根目录运行下列命令，用中文告诉学习者浏览器里发生了什么。

## 打开学习页

运行 `node serve.mjs`。它会在后台启动服务并打开浏览器，默认地址为 `http://127.0.0.1:4178/`，终端会打印实际地址。Mac 本地安装使用的独立 Node 在数据目录的 `_node/bin/node`。

## 我想学某个主题

用户明确要开始学时，先启动服务，再确认该地址的 `GET /__vl` 返回 `app: vibe-learning`。向 `POST /api/new` 提交 `{ "q": "学习者原话" }`，用 JSON 序列化原话。请求要带 `Content-Type: application/json` 和与首页同源的 `Origin`。拿到 `slug` 后，用本机浏览器打开 `/<slug>/?ask=<URL 编码后的原话>`。打开这里就会开始回答，用的是学习者自己的 Codex 用量。

## 出问题或维护

- 登录用 `codex login status` 检查，需要时运行 `codex login`。服务日志在数据目录的 `server.log`，默认数据目录是 `~/.vibe-learning/`。
- 讲用法、更新或卸载时，看仓库的 `README.md`。Mac 安装脚本从当前仓库取代码时，设置 `VIBE_LEARNING_SOURCE` 指向仓库根目录。
- 本地资料默认只读项目内和项目明确列出的文本路径。单独增加资料可修改项目的 `topic.json`。想开启整机文本读取，先告诉学习者资料可能会随问题发给 Codex，经同意再给数据目录的 `settings.json` 加上 `"readAnywhere": true`，保留已有设置。
- 修改产品前读仓库的 `AGENTS.md`。
