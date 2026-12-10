# ClipBridge

**简体中文** | [English (UK)](README.md)

ClipBridge 是一款开源、个人自托管、单所有者的异步跨设备内容交换工具，基于 **Cloudflare Workers Static Assets**、**D1** 与 **R2 Standard** 构建。

在任意设备通过浏览器上传文字、代码、链接、图片或最大 **500 MiB** 的文件，提交成功后即可离线，稍后在另一台不同网络的设备解锁私有空间完整取件 - 无需安装客户端、无需公共分享、无需维护传统服务器。

## 核心功能（v1.0.0 GA）

- **单所有者主密码与安全会话（F01 / F07）**：本地脚本生成 192-bit 高熵随机主密码，以带版本和独立盐的 SHA-256 摘要保存于 Cloudflare Worker Secret；会话采用 `__Host-clipbridge_session`（`Secure; HttpOnly; SameSite=Strict; Path=/`），支持 12 小时普通会话与 30 天「记住此设备」，具备边缘 + D1 全局限流、精确 `Origin` CSRF 校验、退出与一键撤销所有设备会话。
- **原样文本收发（F02）**：支持普通文本、代码、URL、中文、Emoji 与 CRLF 换行，单条上限 **256 KiB UTF-8**；一键复制并在剪贴板权限受限时提供手动复制回退。
- **500 MiB 多文件分块传输（F03 / F04 / F09）**：支持选择文件、拖放与粘贴图片（每批最多 20 文件、跨文件并发 2、单文件 **8 MiB** 串行分块，500 MiB 共 63 块）；支持弱网指数退避重试（遵循 `Retry-After`）、取消、同页状态恢复、同域流式下载、RFC 5987 安全文件名与 HTTP `Range`（`206`/`416`）。
- **私有收件箱与可选 6 位取件码（F04）**：游标分页与类型筛选（全部 / 文字 / 图片 / 文件），按需生成保留前导零的 6 位短码（仅用于定位，绝非授权凭证）与私有链接（`/?item=<uuid>`）。
- **生命周期与原子配额（F05 / F06）**：默认保留 **24 小时**（可选 1 小时 / 24 小时 / 7 天），普通复制/下载不自动删除，删除与「取件完成并删除」均需二次确认；到期立即拒读（`410`），每小时 Cron 有界清理，D1 触发器原子维护 5 GB R2 / 100 MiB 文本配额及月度 Class A/B 操作预算。
- **安全位图预览（F08）**：纯 TypeScript 有界头部解析器校验前 64 KiB 魔数与像素（`<= 10 MiB`、`<= 2500 万`像素），仅允许 JPEG / PNG / GIF / WebP 预览；SVG、HTML 与脚本仅作附件下载，绝不内联执行。
- **双语、响应式与无障碍（F10 / UX01-UX14）**：完整 `zh-CN` / `en-GB` 双语、浅色/深色/跟随系统主题、320px-1920px 自适应布局、模态焦点陷阱与 WCAG 2.2 AA 自动化校验，零第三方运行时请求。

## 非目标与安全/费用边界

- **非端到端加密（E2EE）**：采用 HTTPS 与私有 Cloudflare 存储，Cloudflare 账号管理员可访问存储数据。
- **不做公共分享与实时同步**：无匿名分享链接、无账号注册、无 WebRTC/WebSocket、无音视频在线播放、无跨页面刷新断点续传。
- **费用说明**：Workers Free、D1 Free、R2 Standard 免费额度均按 **Cloudflare 账号共享**。应用内配额为保护性预算，并非 Cloudflare 账单硬上限。

## 本地开发与测试

需要 **Node.js 22 LTS**（见 `.nvmrc`）。

```bash
npm ci
node scripts/init-secret.mjs          # 生成 192-bit 随机主密码与 MASTER_VERIFIER
npm run typecheck                     # 全 workspace 严格 TypeScript 检查
npm run lint                          # ESLint（零警告、复杂度 <= 9）
npm run format:check                  # Prettier 格式检查
npm test                              # Vitest 单元、模糊测试与真实 SQLite D1 集成测试
npm run test:mutation                 # StrykerJS 变异测试（>= 85% 门槛）
npm run build                         # 生产前端构建 + Worker dry-run 检查
npm run test:e2e                      # Playwright 全量 8-project 跨引擎/多设备矩阵
```

## 云端部署（Cloudflare 手工配置一次 + GitHub Push 自动更新）

请按 [docs/CLOUDFLARE-DEPLOY.md](docs/CLOUDFLARE-DEPLOY.md) 完成一次性 Cloudflare Dashboard 与 GitHub 仓库关联配置。配置完成后，每次向 `main` 分支执行 `git push`，Cloudflare 会自动构建、执行 D1 迁移并更新线上实例。

部署完成后，可对你的自定义域名运行一次非破坏性线上核验：

```bash
CLIPBRIDGE_URL=https://clip.yourdomain.com \
CLIPBRIDGE_ALLOWED_HOSTS=clip.yourdomain.com \
npm run test:e2e:staging
```

## 运维、密钥轮换与故障恢复

详见 [docs/OPERATIONS.md](docs/OPERATIONS.md)，包含控制台指标与预算告警、主密码轮换、全设备紧急撤销、D1/R2 孤儿对账恢复、版本回滚与安全卸载指引。

## 许可证

[MIT](LICENSE)
