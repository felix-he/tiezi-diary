# 贡献说明

## 安装

需要 Node.js 24。

```bash
cd app
npm install
cd ../server
npm install
```

客户端本地配置从 `app/src/config/env.example.ts` 复制为 `env.local.ts`。服务端从 `server/.env.example` 复制为 `.env`。

## 检查

在仓库根目录运行：

```bash
node project-check.mjs
```

该命令依次执行客户端类型检查与测试、服务端构建与测试。

编码约定见 [`docs/编码规范.md`](docs/编码规范.md)。产品行为见 [`docs/prd/`](docs/prd/)。

## 提交

提交说明使用 Conventional Commits：`type(scope): subject`。常用类型：`feat`、`fix`、`refactor`、`docs`、`test`、`chore`。

## 不要提交的内容

- `.env`、`env.local.ts`、密钥、令牌、证书
- 数据库文件、上传目录、日志、构建产物、`node_modules`
- 本机绝对路径和真实微信 AppID、生产接口地址

发现问题请按 [`SECURITY.md`](SECURITY.md) 报告安全相关事项。
