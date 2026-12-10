# 中国扑克牌「五十K（50K）」PWA

一款遵循中国民间地方规则的隐藏身份四人扑克 Progressive Web App（PWA），包含独立的纯 TypeScript 规则引擎、五级无作弊博弈 AI、本地离线单机对战与回放，以及基于 Fastify + Socket.IO + SQLite（Node 26 内置 `node:sqlite`）的权威实时多人联机服务端。

## 核心特性

- **统一规则引擎（`@fifty-k/engine`）**：单机离线、AI 压测、在线服务端裁判共用同一套规则模块，保证逻辑完全一致。
- **隐藏身份与心理博弈**：大小王决定真实 2 打 2 或双王 1 打 3 阵营；双王持有者可选择静默伪装，任何玩家均可主动宣战 1 打 3（净胜分 ×2）。
- **五级 AI 对战系统**：Lv.1（新手）至 Lv.5（顶级业余玩家），物理上仅能读取脱敏后的 `PlayerObservation`，严禁偷看暗牌与未公开阵营，经 300 局配对复式压测验证梯度。
- **多人实时联机（`@fifty-k/server`）**：支持 `4人真人`、`3真人+1AI`、`2真人+2AI` 私人房间、微信一键复制邀请链接、断线保护与 AI 临时托管、重连回原座位、对局回放持久化。
- **移动端优先 PWA（`@fifty-k/web`）**：适配 iPhone 刘海屏 / 灵动岛 / Home Indicator 安全区与 Android 手机竖屏，支持滑动连选牌、添加到主屏幕及完全离线单机运行。

## 项目目录结构

```text
fifty-k-pwa/
├── packages/
│   └── engine/              # 纯规则引擎与五级 AI（CardEngine, HandEvaluator, ScoreEngine, AIEngine...）
│       ├── src/
│       ├── scripts/         # 五级 AI 配对复式基准脚本
│       └── tests/           # 规则、身份隔离、计分、AI 自动化测试
├── apps/
│   ├── server/              # Fastify + Socket.IO + node:sqlite 权威联机后端
│   │   ├── migrations/      # SQLite 迁移脚本 (001_init.sql)
│   │   ├── src/
│   │   └── tests/           # 联机集成测试
│   └── web/                 # React + TypeScript + Vite PWA 前端
│       ├── public/          # PWA PNG 图标、favicon、GitHub Pages 404 SPA 重定向
│       └── src/
├── docs/
│   ├── RULES.md             # 完整规则手册与可配置项 (RuleConfig)
│   ├── DEPLOYMENT.md        # 本地开发、Docker、云端后端与 GitHub Pages 部署说明
│   └── TEST_REPORT.md       # 自动化测试与五级 AI 压测报告
├── Dockerfile
├── docker-compose.yml
├── render.yaml
├── fly.toml
└── .env.example
```

## 快速开始

前置要求：**Node.js >= 24**（推荐 Node 26，内置 `node:sqlite` 无需 C++ 编译工具链）。

```bash
# 1. 安装依赖
npm install

# 2. 运行全部自动化测试（规则引擎 + AI + 联机后端）
npm run test

# 3. 构建全部工作区
npm run build

# 4. 启动本地开发（同时启动后端 :3001 与前端 :5173）
npm run dev

# 5. 或以生产模式单进程启动（同时托管 API、WebSocket 与已构建的 PWA 前端）
node apps/server/dist/index.js
```

更多说明请参阅：
- [完整规则文档](docs/RULES.md)
- [部署与 PWA 安装指南](docs/DEPLOYMENT.md)
- [自动化测试与 AI 压测报告](docs/TEST_REPORT.md)
