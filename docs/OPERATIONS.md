# ClipBridge 生产运维与故障恢复手册 (Operations Runbook)

适用版本：v1.0.0 GA | 配套基线：PRD v3.0 / TDD v2.0 / AGENTS.md v1.0

---

## 1. 日常观测与预算告警

在 Cloudflare Dashboard 定期核查以下指标（免费额度为**账号级共享**）：

- **Workers & Pages -> clipbridge -> Metrics**：关注 CPU time（Free 10 ms 限制）、请求总数（100,000/日）与 5xx / 1102 错误率。
- **Workers & Pages -> clipbridge -> Logs**：仅记录结构化非敏感字段（`requestId`、状态码、错误码），不采集正文、Cookie、短码或文件名。
- **Storage & Databases -> D1 -> clipbridge**：关注每日行读（500 万/日）、行写（10 万/日）与库体积（500 MB 上限）。
- **R2 Object Storage -> clipbridge-files**：核查实际存储（10 GB-month/月免费）与 Class A（100 万/月）/ Class B（1,000 万/月）操作数，确认 `r2.dev` 与公开域名保持关闭。
- **Billing -> Notifications**：建议配置账号级用量告警（如账号支持）。应用内置的 5 GB / 10 万 A / 100 万 B 为保护性预算，并非账单硬上限。

---

## 2. 主密码轮换（Secret Rotation）

1. 本地生成新版本主密码与验证器（版本号必须与之前不同，例如 `v20261220`）：
   ```bash
   node scripts/init-secret.mjs v20261220
   ```
2. 将输出的新 **Master Password** 存入密码管理器。
3. 在 Cloudflare Dashboard -> **Workers & Pages -> clipbridge -> Settings -> Variables and Secrets** 中更新 `MASTER_VERIFIER` Secret 并部署生效。
4. **验证**：刷新已登录的旧设备浏览器，确认立即返回 `401` 并跳转解锁页；使用新密码解锁成功。

---

## 3. 紧急撤销全部设备会话

- **常规方式**：任意已登录设备打开 **Settings -> Revoke all device sessions（撤销所有设备的会话）**。
- **无设备可用时（控制台紧急方式）**：在 Cloudflare D1 Console 对 `clipbridge` 执行：
  ```sql
  UPDATE settings SET auth_epoch = auth_epoch + 1 WHERE id = 1;
  UPDATE sessions SET revoked_at = unixepoch() WHERE revoked_at IS NULL;
  ```
  所有现有 Cookie 会立即在服务端失效。

---

## 4. 故障排查与 D1 / R2 数据恢复

### 4.1 常见故障处置

- **返回 503 `SERVICE_UNAVAILABLE`**：检查 Worker `MASTER_VERIFIER` Secret 与 `APP_ORIGIN` 变量是否缺失或格式错误（系统默认 fail closed）。
- **返回 403 `INVALID_ORIGIN`**：检查访问域名与 `APP_ORIGIN` 是否完全一致（含 `https://`，无末尾斜杠）。
- **触发 429 `RATE_LIMITED`**：边缘限流（5 次/分钟）或 D1 全局窗口（20 次/10 分钟）触发；等待窗口自然过期即可恢复，不会永久锁定。
- **出现 1102 CPU 超限或清理积压**：先暂停新增上传，检查 Cloudflare Logs 与 Cron 执行记录，必要时在 D1 查看 `items`（`state='deleting'`）与 `uploads`（`state='aborting'`）数量。

### 4.2 D1 恢复与 R2 孤儿对账原则

> **严禁盲目清空 R2 Bucket，严禁用代码回滚代替数据库恢复！**

若发生 D1 时间点恢复（Time Travel）导致元数据回滚：

1. **停止写入 / 轮换凭证**：先轮换 `MASTER_VERIFIER` 版本使旧会话全部失效。
2. **核对 R2 与 D1**：分页列出 R2 `objects/` 前缀对象，与 D1 `items.object_key` 比对：
   - D1 中已不存在、且对象创建时间超过 2 小时（避开活跃上传窗口）的 R2 对象，才可确认作为孤儿删除；
   - D1 中 `state='ready'` 但 R2 已缺失的文件条目，应标记删除并知悉该文件已丢失；
   - 未知未完成 multipart 上传由 R2 1 天 lifecycle 规则自动中止。
3. **重算配额**：仅在确认无活跃 `uploading` 与 `deleting` 条目后，方可核对 `quota` 表与 `items` 汇总字节数。

---

## 5. 升级与兼容回滚

- **正常升级**：向 `main` 分支推送代码，Cloudflare Workers Builds 自动执行 `npm ci && node scripts/prepare-cf-config.mjs && npm run build` 与 `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`。
- **代码回滚**：仅可在确认目标旧版本 Worker 兼容当前 D1 Schema 时，在 Cloudflare Dashboard -> **Deployments** 中回滚至上一个稳定版本（D1 migration 只增量、不自动回滚）。

---

## 6. 安全卸载

执行彻底卸载前，请先确认已备份并下载所有需要保留的个人内容：

1. 在 Cloudflare Dashboard 断开 `clipbridge` Worker 的 GitHub 关联并删除该 Worker；
2. 确认无重要数据后，清空并删除 R2 Bucket `clipbridge-files`；
3. 删除 D1 数据库 `clipbridge`；
4. 清理 DNS 中对应自定义域名的自定义记录（如有残留）。
