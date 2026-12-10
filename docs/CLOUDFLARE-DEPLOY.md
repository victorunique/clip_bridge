# ClipBridge 云端部署指南（Cloudflare 手工配置一次 + GitHub Push 自动更新）

本指南用于在你的个人 Cloudflare 账号上完成一次性的云端资源与 Git 集成配置。配置完成后，每次向 GitHub 仓库（`https://github.com/victorunique/clip_bridge`）的 `main` 分支执行 `git push`，Cloudflare Workers Builds 会自动构建前端与 Worker、执行增量 D1 迁移并更新线上实例。

---

## 0. 安全与费用前提

- **单所有者私有存储**：不提交 `.dev.vars`、真实 `database_id`、个人域名或 `MASTER_VERIFIER` 到 GitHub 公共仓库。本方案通过 Cloudflare 构建环境变量在云端构建时动态生成 `wrangler.jsonc`。
- **免费额度与 R2 账单说明**：Workers Free、D1 Free、R2 Standard 免费额度均按 **Cloudflare 账号共享**。R2 需开通订阅（免费包含 10 GB-month/月、100 万 Class A、1,000 万 Class B），超出免费额度会产生费用，请在 Cloudflare 控制台定期查看用量与告警。
- **禁止公开访问**：部署后必须确保 `workers.dev`、`preview_urls` 与 R2 `r2.dev` 公共访问全部关闭。

---

## 1. 本地生成高熵主密码与 `MASTER_VERIFIER`

在项目根目录运行：

```bash
node scripts/init-secret.mjs
```

终端会输出两段内容（**仅显示一次，不会写入磁盘**）：

1. **Master Password**（32 位随机 base64url）：请立刻保存到你的密码管理器（1Password / Bitwarden / Apple 密码等），这是你解锁 ClipBridge 的唯一主密码。
2. **`MASTER_VERIFIER` JSON 字符串**（形如 `{"version":"v20261210","salt":"...","hash":"..."}`）：下一步填入 Cloudflare Worker Secret。

---

## 2. 在 Cloudflare 控制台一次性创建 D1 与 R2

### 2.1 创建 D1 数据库

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) -> 左侧 **Storage & Databases** -> **D1 SQL Database** -> **Create**。
2. 数据库名称填写 `clipbridge`，创建后记录其 **Database ID**（UUID 格式）。

### 2.2 创建私有 R2 Bucket（为 Phase 2 文件功能提前绑定好）

1. 左侧 **R2 Object Storage** -> 如未开通先按提示订阅 R2 Standard -> **Create bucket**。
2. Bucket 名称填写 `clipbridge-files`，区域选择 Automatic 或离你最近的区域。
3. 进入该 Bucket 的 **Settings**：
   - 确认 **Public Development URL (`r2.dev`)** 为 **Disabled**；
   - 确认 **Custom Domains** 未绑定任何公开域名；
   - 在 **Object lifecycle rules** 中新增两条兜底规则：
     - 规则 1：Prefix `objects/`，创建 **8 天后删除**（覆盖 7 天最长 TTL + 1 小时上传窗口）；
     - 规则 2：未完成的分片上传（Abort incomplete multipart uploads），**1 天后中止**。

---

## 3. 配置 Cloudflare Workers Git 自动部署（核心步骤）

1. 在 Cloudflare Dashboard 左侧进入 **Compute (Workers)** -> **Workers & Pages** -> **Create** -> **Workers** -> 选择 **Continue with GitHub**。
2. 授权并选择仓库：`victorunique/clip_bridge`。
3. 填写项目配置：

   - **Project name**：`clipbridge`
   - **Production branch**：`main`
   - **Build command**（构建命令，Cloudflare 会先自动执行 `npm clean-install`，无需重复 `npm ci`）：
     ```bash
     node scripts/prepare-cf-config.mjs && npm run build
     ```
   - **Deploy command**（部署命令）：
     ```bash
     npx wrangler d1 migrations apply DB --remote && npx wrangler deploy
     ```
   - **Non-production branch deploy command**（预览分支）：建议留空或关闭非主分支自动部署（与 `preview_urls: false` 一致）。

4. 在 **Build variables and secrets**（构建期环境变量）中添加：

   | 变量名                | 示例值                                 | 说明                                                  |
   | --------------------- | -------------------------------------- | ----------------------------------------------------- |
   | `NODE_VERSION`        | `22`                                   | 固定使用 Node.js 22 LTS                               |
   | `CF_D1_DATABASE_ID`   | `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` | 第 2.1 步记录的 D1 Database ID                        |
   | `CF_D1_DATABASE_NAME` | `clipbridge`                           | D1 数据库名                                           |
   | `CF_R2_BUCKET_NAME`   | `clipbridge-files`                     | R2 Bucket 名                                          |
   | `CF_CUSTOM_DOMAIN`    | `clip.yourdomain.com`                  | 你托管在 Cloudflare DNS 的自定义域名                  |
   | `CF_APP_ORIGIN`       | `https://clip.yourdomain.com`          | 必须与自定义域名完全一致（含 `https://`，无末尾斜杠） |

5. 点击 **Save and Deploy** 完成首次部署。

6. 首次部署完成后，进入该 Worker 的 **Settings** -> **Variables and Secrets**，添加运行时 Secret：

   - 点击 **Add** -> Type 选择 **Secret**
   - Name：`MASTER_VERIFIER`
   - Value：粘贴第 1 步生成的 JSON 字符串
   - 点击 **Deploy** 使 Secret 生效。

7. 检查 **Settings** -> **Domains & Routes**：
   - 确认 Custom Domain `clip.yourdomain.com` 状态为 **Active**；
   - 确认 `workers.dev` 开关为 **Disabled**；
   - 确认 **Preview URLs** 为 **Disabled**。

---

## 4. 后续自动更新工作流

完成上述一次性配置后：

- 以后你只需要在本地或合并 PR 后执行 `git push origin main`；
- Cloudflare Workers Builds 会自动拉取最新代码 -> 生成 `wrangler.jsonc` -> 构建前端和 Worker -> 自动应用新增的 D1 migration -> 无缝更新线上自定义域名；
- 你的 `MASTER_VERIFIER` Secret 与构建环境变量会安全保留在 Cloudflare 平台内，无需重复配置。

---

## 5. 部署后核验清单（Smoke Test）

访问 `https://clip.yourdomain.com`，按顺序验证：

1. **匿名拒绝（F01）**：
   - 未登录访问首页，仅显示「解锁私人空间」，不出现任何私人列表或容量；
   - 浏览器无痕窗口访问 `https://clip.yourdomain.com/api/items`，确认返回 HTTP `401` JSON；
   - 确认 `clipbridge.<your-subdomain>.workers.dev` 无法访问。
2. **解锁与跨设备文本收发（F02 / F04 / F07）**：
   - 在设备 A 输入主密码解锁，发送一段含中文、Emoji 和换行的文字，确认出现「已发送」提示并生成 6 位取件码；
   - 在另一台设备（或手机 4G/5G 网络）打开域名并解锁，通过收件箱及 6 位取件码均能查看到原文并复制；
   - 删除该测试条目，点击「退出」后刷新页面，确认回到解锁页。

---

## 6. 主密码轮换方式（需要时）

1. 本地运行 `node scripts/init-secret.mjs v2`（版本号与之前不同，例如 `v2`、`v20261220`）。
2. 在 Cloudflare Worker **Settings -> Variables and Secrets** 中更新 `MASTER_VERIFIER` 并保存部署。
3. 由于版本号变更，所有旧设备会话会自动失效，仅新密码可解锁。
