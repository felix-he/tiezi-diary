[English](README.md) | 中文

# 铁子日记

Self-hosted AI workout diary and WeChat Mini Program for chat, photo understanding, Markdown training notes, and long-term memory.

铁子日记是可自托管的 AI 训练日记产品，客户端覆盖微信小程序与 H5。用户用文字和照片与铁子聊天，在明确要求时把经历整理成 Markdown 日记。聊天、照片、日记和长期记忆按账号保存在运营方自己的服务器上。

项目标识见 [`docs/logo/铁块小人IP风.png`](docs/logo/铁块小人IP风.png)。

## 功能

- 微信小程序与 H5 客户端：聊天、选图、日记阅读、进度与分享。
- 服务端保存原始聊天、私有照片、Markdown 日记和可纠正的长期记忆。
- 模型根据相关上下文回复、看图、检索和起草日记；正式保存需要用户意图。
- 账号档位限制每日识图张数和正文重写次数。
- 管理后台用于查看用户、档位、反馈和调用概况。

产品原则见 [`docs/prd/日记产品原则.md`](docs/prd/日记产品原则.md)。技术方案见 [`docs/prd/铁子陪伴技术方案.md`](docs/prd/铁子陪伴技术方案.md)。

## 界面

| 今天 | 和铁子聊天 | 训练日记 |
| --- | --- | --- |
| ![今天](docs/screenshots/home.png) | ![和铁子聊天](docs/screenshots/talk.png) | ![训练日记](docs/screenshots/diary.png) |

| 训练册 | 分享卡 | 进步 |
| --- | --- | --- |
| ![训练册](docs/screenshots/timeline.png) | ![分享卡](docs/screenshots/share.png) | ![进步](docs/screenshots/progress.png) |

## 技术栈

- 客户端：Vue 3、uni-app、TypeScript
- 服务端：Node.js 24、Express、TypeScript、SQLite（`node:sqlite`）
- 模型：DeepSeek（OpenAI 兼容接口），密钥只放在服务端

## 仓库结构

```
app/       客户端源码、测试与配置
server/    服务端源码、测试、管理后台与 .env.example
docs/      产品原则、技术方案、数据库说明、档位规则、编码规范
```

上面的界面截图与仓库内演示训练照片使用同一组真实照片。

## 本地启动

需要 Node.js 24。

### 服务端

```bash
cd server
# Windows: copy .env.example .env
# macOS / Linux: cp .env.example .env
npm install
npm run dev
```

编辑 `server/.env`：填入自己的 `JWT_SECRET`、`ADMIN_TOKEN`，以及模型密钥 `DEEPSEEK_API_KEY`。本地免微信登录可设 `MOCK_WX=1`。不要把 `.env` 提交进仓库。

健康检查：`http://127.0.0.1:8787/health`  
管理后台：`http://127.0.0.1:8787/admin`

分享图生成需要本机 Chromium：

```bash
npx playwright install chromium
```

### 客户端环境

复制 `app/src/config/env.example.ts` 为 `app/src/config/env.local.ts`，把 `apiBaseUrl` 设为 `http://127.0.0.1:8787`。`env.local.ts` 已被忽略，不要提交。

公开仓库中的 `env.example.ts`、`env.pro.ts` 和 `manifest.json` 使用占位 AppID。`env.example.ts` 的接口地址为空；`env.pro.ts` 默认指向 `http://127.0.0.1:8787`。发布者须改成自己的微信 AppID 和 HTTPS 后端地址。

### H5

```bash
cd app
npm install
npm run dev:h5 -- --host 127.0.0.1 --port 5173
```

本地 mock 登录可打开 `http://127.0.0.1:5173/?mockWxLogin=1#/`。这只用于开发，服务端需同时开启 `MOCK_WX=1`。

### 微信小程序

```bash
cd app
npm install
npm run dev:mp-weixin
```

用微信开发者工具打开 `app/dist/dev/mp-weixin`。正式包：

```bash
npm run build:mp-weixin
```

产物在 `app/dist/build/mp-weixin`。上线前在微信公众平台配置自己的 request / uploadFile / downloadFile 合法域名。

## 环境变量

服务端见 `server/.env.example`。主要项：

| 变量 | 作用 |
| --- | --- |
| `HOST` / `PORT` | 监听地址。生产建议只绑本机，由反向代理对外提供 HTTPS |
| `JWT_SECRET` | 登录令牌密钥，生产必须改成长随机串 |
| `WX_APPID` / `WX_SECRET` | 微信小程序凭证 |
| `DEEPSEEK_API_KEY` | 模型密钥 |
| `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` | 默认 DeepSeek 官方地址与型号 |
| `DB_PATH` | SQLite 文件路径 |
| `MOCK_WX` | `1` 时启用开发用假登录 |
| `ADMIN_TOKEN` | 管理后台口令；空则管理接口返回 503 |

客户端：`weixinAppId`、`apiBaseUrl`。

## 自托管说明

本仓库提供可运行源码。发布者自行准备主机、域名、HTTPS、微信小程序账号和模型额度。公开默认配置不指向任何现成线上服务。

生产环境应修改默认 `JWT_SECRET` 与 `ADMIN_TOKEN`，不要把 `8787` 端口直接暴露到公网。数据库与上传文件需自行备份。

## 隐私

聊天内容、用户发送的照片、日记和记忆会发到**部署该服务的运营方服务器**。完成当前回复、看图或写日记所需的相关内容会再提供给该运营方配置的**模型供应商**。本公开仓库不包含托管服务，也不指向任何现成线上实例。

应用内用户协议和隐私政策是简洁说明，不是上架用的完整法律文本。

## 检查

在仓库根目录：

```bash
cd app && npm install
cd ../server && npm install
cd ..
node project-check.mjs
```

## 许可证

[MIT](LICENSE)。第三方组件见 [NOTICE](NOTICE)。

## 声明

本仓库是源代码快照。线上微信小程序、运营中的服务实例和完整法律文本与本仓库分开，不随本仓库一并提供。
