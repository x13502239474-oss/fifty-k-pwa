# 部署、联机与 PWA 安装指南

## 1. 本地开发与单机运行

```bash
npm install
npm run build
npm run dev
```

- 前端 Vite 开发服务器：`http://localhost:5173`（已代理 `/api` 与 `/socket.io` 到 `:3001`）
- 后端 Fastify + Socket.IO 服务：`http://localhost:3001`
- 环境变量模板见根目录 [`.env.example`](../.env.example)。

## 2. Docker 一键部署（前后端 + SQLite 持久化）

`Dockerfile` 会构建 `@fifty-k/engine`、`apps/web` 与 `@fifty-k/server`，并由单个 Node 26 容器同时托管静态 PWA、REST API、WebSocket 实时房间及 `/data/fifty-k.db` 持久化数据库。

```bash
docker compose up -d --build
```

验证服务健康：

```bash
curl http://localhost:3001/api/health
```

## 3. 云端后端部署（Render / Fly.io）

> **诚实说明（第三方服务边界）**：由于本地开发环境未预先登录 Render / Fly.io / Railway 等云后端平台账号，本仓库已为你准备好开箱即用的生产级配置文件，实际在线房间后端需部署至以下任一支持 WebSocket + 持久化磁盘的环境：

- **Render**：仓库根目录已包含 [`render.yaml`](../render.yaml)，在 Render Console 选择 *New Blueprint Instance* 连接本 GitHub 仓库即可部署带 1GB 持久化磁盘的 Docker 服务。
- **Fly.io**：仓库根目录已包含 [`fly.toml`](../fly.toml)，安装 `flyctl` 后执行：
  ```bash
  fly launch --copy-config
  fly volumes create fifty_k_data --size 1 --region hkg
  fly deploy
  ```

## 4. 纯静态 PWA 前端发布（GitHub Pages）

- 已通过 GitHub Pages 部署：`https://x13502239474-oss.github.io/fifty-k-pwa/`
- 在 GitHub Pages 静态模式下：
  - **单机模式（1 人打 3 个五级 AI）、战绩记录与对局回放**无需任何网络或后端即可离线运行。
  - 若需在 GitHub Pages 页面直接连接你自己部署的联机后端，可在前端右上角「设置」中填入后端服务器 URL（例如 `https://your-50k-server.onrender.com`），或者直接访问你的后端服务域名。

## 5. PWA 添加到手机/桌面主屏幕

- **iPhone (Safari)**：用 Safari 打开应用链接 → 点击底部「分享」按钮 → 选择「添加到主屏幕」→ 确认添加。支持刘海屏/灵动岛与底部 Home Indicator 安全区。
- **Android (Chrome / Edge)**：打开页面 → 点击右上角菜单 → 选择「安装应用」或「添加到主屏幕」。
- **Windows (Chrome / Edge)**：地址栏右侧点击「安装图标」即可作为独立桌面应用窗口运行。

## 6. 在线房间与微信邀请使用说明

1. 点击「四人在线建房」或「混合对战（2人+2AI / 3人+1AI）」。
2. 若尚未设置昵称，输入任意昵称即可免密码生成持久身份令牌。
3. 在等待大厅点击「复制邀请链接」或「复制微信邀请」，发送给微信好友。
4. 好友在微信内置浏览器或外部浏览器点击链接（或手动输入 6 位房间号）即可加入对应座位；对局中途短暂断线支持 60 秒内保留原座位自动重连恢复（超时后可由 AI 临时托管，本人重连后无缝接回）。
