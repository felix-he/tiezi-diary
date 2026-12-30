English | [中文](README.zh.md)

# Tiezi Diary (铁子日记)

Self-hosted AI workout diary and WeChat Mini Program for chat, photo understanding, Markdown training notes, and long-term memory.

Tiezi Diary is a self-hosted AI workout diary. Clients cover WeChat Mini Program and H5. Users chat with Tiezi in text and photos, and when they explicitly ask, Tiezi turns those experiences into Markdown diary entries. Chat, photos, diary entries, and long-term memory are stored per account on the operator's own server.

Project logo: [`docs/logo/铁块小人IP风.png`](docs/logo/铁块小人IP风.png).

## Features

- WeChat Mini Program and H5 clients: chat, photo selection, diary reading, progress, and sharing.
- The server stores original chat, private photos, Markdown diary entries, and correctable long-term memory.
- The model replies, reads images, retrieves context, and drafts diary entries from relevant context; a formal save requires user intent.
- Account tiers limit the number of images recognized per day and the number of diary body rewrites.
- The admin console is used to view users, tiers, feedback, and a call overview.

Product principles: [`docs/prd/日记产品原则.md`](docs/prd/日记产品原则.md). Technical design: [`docs/prd/铁子陪伴技术方案.md`](docs/prd/铁子陪伴技术方案.md). Product principle and technical docs are in Chinese.

## Screenshots

| Today | Chat with Tiezi | Training diary |
| --- | --- | --- |
| ![Today](docs/screenshots/home.png) | ![Chat with Tiezi](docs/screenshots/talk.png) | ![Training diary](docs/screenshots/diary.png) |

| Training book | Share card | Progress |
| --- | --- | --- |
| ![Training book](docs/screenshots/timeline.png) | ![Share card](docs/screenshots/share.png) | ![Progress](docs/screenshots/progress.png) |

## Tech stack

- Client: Vue 3, uni-app, TypeScript
- Server: Node.js 24, Express, TypeScript, SQLite (`node:sqlite`)
- Model: DeepSeek (OpenAI-compatible API); keys stay on the server only

## Repository structure

```
app/       Client source, tests, and config
server/    Server source, tests, admin console, and .env.example
docs/      Product principles, technical design, database notes, tier rules, coding standards
```

The screenshots above and the demo training photos in this repository use the same set of real photos.

## Local startup

Node.js 24 is required.

### Server

```bash
cd server
# Windows: copy .env.example .env
# macOS / Linux: cp .env.example .env
npm install
npm run dev
```

Edit `server/.env`: fill in your own `JWT_SECRET`, `ADMIN_TOKEN`, and the model key `DEEPSEEK_API_KEY`. For local login without WeChat, set `MOCK_WX=1`. Do not commit `.env`.

Health check: `http://127.0.0.1:8787/health`  
Admin console: `http://127.0.0.1:8787/admin`

Share-card generation needs local Chromium:

```bash
npx playwright install chromium
```

### Client environment

Copy `app/src/config/env.example.ts` to `app/src/config/env.local.ts`, and set `apiBaseUrl` to `http://127.0.0.1:8787`. `env.local.ts` is ignored; do not commit it.

In the public repository, `env.example.ts`, `env.pro.ts`, and `manifest.json` use a placeholder AppID. `env.example.ts` has an empty API base URL; `env.pro.ts` defaults to `http://127.0.0.1:8787`. Publishers must change these to their own WeChat AppID and HTTPS backend URL.

### H5

```bash
cd app
npm install
npm run dev:h5 -- --host 127.0.0.1 --port 5173
```

For local mock login, open `http://127.0.0.1:5173/?mockWxLogin=1#/`. This is for development only; the server must also have `MOCK_WX=1` enabled.

### WeChat Mini Program

```bash
cd app
npm install
npm run dev:mp-weixin
```

Open `app/dist/dev/mp-weixin` in WeChat DevTools. Production build:

```bash
npm run build:mp-weixin
```

Output is in `app/dist/build/mp-weixin`. Before release, configure your own allowed request / uploadFile / downloadFile domains on the WeChat public platform.

## Environment variables

See `server/.env.example` for the server. Main items:

| Variable | Purpose |
| --- | --- |
| `HOST` / `PORT` | Listen address. In production, bind to localhost only and serve HTTPS through a reverse proxy |
| `JWT_SECRET` | Login token secret; in production it must be a long random string |
| `WX_APPID` / `WX_SECRET` | WeChat Mini Program credentials |
| `DEEPSEEK_API_KEY` | Model API key |
| `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` | Default DeepSeek official endpoint and model name |
| `DB_PATH` | SQLite file path |
| `MOCK_WX` | When `1`, enables development mock login |
| `ADMIN_TOKEN` | Admin console token; if empty, admin APIs return 503 |

Client: `weixinAppId`, `apiBaseUrl`.

## Self-hosting

This repository provides runnable source. Publishers prepare their own host, domain, HTTPS, WeChat Mini Program account, and model quota. Public default configuration does not point to any existing live service.

In production, change the default `JWT_SECRET` and `ADMIN_TOKEN`, and do not expose port `8787` directly to the public internet. Back up the database and uploaded files yourself.

## Privacy

Chat content, photos sent by users, diary entries, and memory are sent to **the operator's server that deploys the service**. Content needed to complete the current reply, image reading, or diary writing is then provided to **the model provider configured by that operator**. This public repository does not include a hosted service and does not point to any existing live instance.

The in-app user agreement and privacy policy are brief notices, not complete legal texts for publishing.

## Checks

From the repository root:

```bash
cd app && npm install
cd ../server && npm install
cd ..
node project-check.mjs
```

## License

[MIT](LICENSE). Third-party components: [NOTICE](NOTICE).

## Disclaimer

This repository is a source snapshot. The live WeChat Mini Program, operating service instances, and complete legal texts are separate from this repository and are not provided with it.
