# ClipBridge｜技术设计文档

**TDD v2.0 · Version 1.0 GA 工程实施基线 · 2026-12-09**  
依据：ClipBridge PRD v3.0（F01–F10）；替代 TDD v1.0。产品目标：v1.0.0 GA（正式发布）。当前为设计基线，尚未实际实现或发布。Phase 1–4 为同一生产级版本的开发阶段；每阶段的工程测试是正式交付的一部分。

## 01 架构决策与约束

### 1.1 目标与边界

单所有者、个人自托管、公开入口而私有数据。所有操作经 HTTPS 异步完成；发送端提交成功后可离线。支持文字、代码、URL、图片、音视频及任意普通文件；500 MiB/文件，默认 24 小时，最长 7 天，取件不删除。双语、多文件、位图预览均为 v1.0 GA 必交付功能。无账号注册、公共分享、实时通信、端到端加密、PWA、音视频在线播放或跨页面续传。

### 1.2 组件与信任边界

```mermaid
flowchart LR
  A[浏览器 A] -->|HTTPS| W[Worker / Custom Domain]
  B[浏览器 B] -->|HTTPS| W
  W --> S[Static Assets / React]
  W --> D[(D1: 内容与状态)]
  W --> R[(R2 Standard: 私有文件)]
  C[Cron] --> D
  C --> R
```

| 层     | 技术与职责                                                                        |
| ------ | --------------------------------------------------------------------------------- |
| Web    | React、TypeScript、Vite、Tailwind CSS、i18next；同域 fetch，上传使用 XHR 进度事件 |
| Worker | TypeScript、原生 Fetch API、小型路由（Hono 可选）；认证、校验、业务服务、流式下载 |
| D1     | SQLite，参数化 SQL；会话、正文、索引、上传状态、配额与幂等记录；不启用读副本      |
| R2     | Standard 私有 bucket；原始字节、multipart；仅通过绑定访问                         |
| Cron   | 每小时执行有限批次清理；重复执行安全                                              |
| 工程   | npm workspaces、Wrangler、Vitest、Playwright；Node.js 受支持 LTS，锁定依赖        |

### 1.3 ADR（架构决策记录）

- ADR-01：同一 Worker 同域静态资源和 API；无传统后端服务器，不引入 KV、DO、WebRTC 或外部身份服务。
- ADR-02：D1 作为状态权威；R2 作为文件权威。跨服务写入使用状态机、补偿、对账，不假设分布式事务。
- ADR-03：主密码默认由部署脚本生成高熵随机值；避免在 10 ms CPU 预算中强行运行低安全参数 KDF。任意自选低熵密码不属于 v1.0 GA。
- ADR-04：所有文件经同域 Worker 转发，不签发匿名预签名 URL；保留授权检查与流量控制。
- ADR-05：不使用 E2EE；Cloudflare 及账号管理员可能读取内容。免费优先不等于绝对零账单。

## 02 工程结构与运行配置

### 2.1 仓库布局

```text
clipbridge/
  web/src/{app,components,features,api,i18n}/
  worker/src/{index,middleware,routes,services,repositories}/
  worker/src/jobs/cleanup.ts
  shared/src/{contracts,errors,limits}.ts
  migrations/0001_initial.sql
  scripts/{init-secret,deploy,verify}.mjs
  tests/{unit,integration,e2e,fixtures}/
  docs/{PRD,TDD,OPERATIONS,RELEASE-CHECKLIST}.md
  CHANGELOG.md
  wrangler.example.jsonc
  package.json / package-lock.json / tsconfig.json
  README.md / README.zh-CN.md / LICENSE / .gitignore
```

依赖方向：routes → services → repositories → bindings；shared 仅放公共 DTO、枚举、约束，不导入 secrets、数据库访问或 Worker 专属对象。前端不得访问 D1/R2 直接凭证。所有 DTO 在服务端运行时重新校验；TypeScript 类型不能代替校验。

### 2.2 Wrangler 配置示例（需替换占位符）

```jsonc
{
  "name": "clipbridge",
  "main": "worker/src/index.ts",
  "compatibility_date": "2026-12-09",
  "workers_dev": false,
  "preview_urls": false,
  "assets": {
    "directory": "./web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api", "/api/*"],
  },
  "routes": [{ "pattern": "clip.example.com", "custom_domain": true }],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "clipbridge",
      "database_id": "REPLACE_WITH_D1_ID",
      "migrations_dir": "migrations",
    },
  ],
  "r2_buckets": [{ "binding": "FILES", "bucket_name": "clipbridge-files" }],
  "triggers": { "crons": ["0 * * * *"] },
  "vars": { "APP_ORIGIN": "https://clip.example.com" },
}
```

Secrets：MASTER_VERIFIER（版本、随机盐、摘要）；配置缺失或格式错误时私人 API 返回 503。静态资源只包含公开壳和构建产物；使用 \_headers 设置安全头。API 未匹配路径返回 JSON 404，绝不落入 SPA 回退。生产关闭备用域名和版本 URL，验证所有路由。开发环境使用独立本地 bindings 与临时凭证；禁止把生产资源 ID、域名、.dev.vars、wrangler 本地配置提交到公共仓库。

## 03 认证、授权与隐私设计

### 3.1 主密码与会话

部署脚本用 Node crypto.randomBytes(24) 生成 192-bit 随机主密码，base64url 编码（32 字符），本地仅显示一次；生成独立随机盐，计算 SHA-256(salt || UTF8(password))，将版本、盐、摘要写入 MASTER_VERIFIER Secret。禁止人为选短密码；若未来允许自选密码，应单独评估 Argon2id/PBKDF2 和 CPU 限额，不直接沿用快速摘要。密码不 trim、不记录、不回显；请求体上限 2 KiB，常量时间比较固定长度摘要。凭证版本每次轮换必须变更。

解锁成功用 crypto.getRandomValues 生成 32 字节随机令牌，D1 存 SHA-256(token) 与 verifier_version、auth_epoch、过期时间；Cookie 只存原始 token。正常会话 12 小时绝对期限、浏览器会话 Cookie；记住设备 30 天 Max-Age=2592000。两者服务端均检查 expiry，无滑动续期。Cookie：\_\_Host-clipbridge_session; Secure; HttpOnly; SameSite=Strict; Path=/；不设置 Domain。无 token 放入 URL 或 localStorage。退出撤销当前记录；撤销全部会话原子增加 auth_epoch 并清 Cookie；密码轮换 Secret 版本使旧会话失效，部署后验证所有边缘节点更新。

### 3.2 请求处理顺序

1. 校验 canonical host、HTTPS、方法和请求体类型；所有修改请求（含 unlock）要求 Origin 精确匹配 APP_ORIGIN，拒绝缺失或跨站 Origin；不配置跨域 CORS。
2. unlock 使用边缘按来源限流（建议 5 次/分钟；Wrangler 增加 ratelimits binding，命名 LOGIN_LIMITER，period=60、limit=5、独立 namespace_id）和 D1 全局原子窗口（建议 20 次/10 分钟），先记尝试再验证。限流为临时窗口，不永久锁定；边缘计数仅辅助且非全局一致，D1 不可用则拒绝。IP 用于防滥用，不作为访问白名单。
3. 私人 API 查询 D1 primary，验证 token hash、epoch、版本、撤销、expiry；失败统一 401，不查询资源。授权通过后才允许操作；已开始的下载不能保证被撤销即时中断。
4. 变更操作校验 CSRF：严格 Origin + SameSite；拒绝 GET 写入；JSON API 限定 application/json，二进制限 application/octet-stream。响应 no-store。

### 3.3 威胁及控制

| 风险                  | 控制                                                                             |
| --------------------- | -------------------------------------------------------------------------------- |
| 暴力破解、D1 请求耗尽 | 高熵凭证、边缘限流、全局窗口；仍可能遭拒绝服务，控制台可恢复                     |
| XSS、恶意附件         | React 文本渲染、不用 innerHTML；CSP、nosniff、默认 attachment；SVG/HTML 永不内联 |
| IDOR、短码猜测        | 全部 API 验证会话；短码仅 locator；对象 key 不由用户提供                         |
| 缓存、日志泄露        | 私人响应 no-store、缓存规则绕过 /api；不记录正文、Cookie、URL 短码、文件名       |
| 云端可见、备份残留    | 私有 bucket、HTTPS、托管静态加密；不宣称 E2EE 或即时物理擦除                     |

CSP：default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'。另设 Referrer-Policy: no-referrer、X-Content-Type-Options: nosniff；生产开启 HTTPS 强制跳转。不得为便利放宽 unsafe-inline；生产构建实测。

## 04 数据模型与原子配额

### 4.1 D1 Schema（逻辑定义，迁移实现契约）

所有时间为 Unix 秒 UTC（INTEGER），所有容量为字节（INTEGER），ID 为 crypto.randomUUID()；字段非空除明确可空者。SQLite CHECK、UNIQUE、FK 约束须落实到 migration；不使用 ORM 自动同步生产库。

| 表                 | 字段、主键与约束                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| settings           | id=1 PK；auth_epoch；schema_version                                                                                                                                                                                                                                                                                |
| sessions           | token_hash PK；verifier_version；auth_epoch；created_at；expires_at；revoked_at nullable                                                                                                                                                                                                                           |
| auth_windows       | bucket_key PK；window_start；attempts；过期索引；不存原始 IP                                                                                                                                                                                                                                                       |
| items              | id PK；kind text/file；state uploading/ready/deleting；name nullable；mime nullable；text_body nullable；size_bytes >=0；accounting_bucket reserved/used/text；object_key nullable UNIQUE；code nullable UNIQUE；created_at；ready_at nullable；expires_at nullable；ttl_seconds；request_key UNIQUE；request_hash |
| uploads            | id PK（与 item_id 相同）；item_id UNIQUE FK；r2_upload_id nullable；mode single/multipart；state initializing/open/completing/aborting；deadline_at；lease_token nullable；lease_until nullable；part_size；updated_at                                                                                             |
| upload_parts       | (upload_id,part_no) PK/FK；size_bytes；etag nullable；state writing/done；lease_token；lease_until                                                                                                                                                                                                                 |
| quota              | id=1 PK；file_used；file_reserved；text_used；CHECK 非负且 used+reserved ≤ cap；cap_bytes；text_cap_bytes                                                                                                                                                                                                          |
| operation_budget   | (month_utc, class) PK；attempted；limit_count；CHECK 非负                                                                                                                                                                                                                                                          |
| request_tombstones | request_key PK；request_hash；result_id；expires_at；保留 24 小时防重复创建                                                                                                                                                                                                                                        |

索引：items(state,created_at DESC,id DESC)、items(state,expires_at)、uploads(state,deadline_at)、sessions(expires_at)、request_tombstones(expires_at)。正文不参与列表查询；索引数需结合 D1 行写入成本。D1 未启用读副本；认证、配额、状态均读主库。

### 4.2 原子预算与幂等性

使用 D1 batch 事务，而非 Worker 中 BEGIN/COMMIT。建议用 SQLite 触发器保证 item 插入/状态转换/删除自动维护 quota：uploading 文件增加 reserved，ready 文件从 reserved 转 used，deleting 继续计入原类别（accounting_bucket 保持原值），物理清理确认后删除 item 释放预算；文本 ready 增加 text_used。CHECK 失败回滚整个事务。禁止先 SELECT 余额再独立 UPDATE。触发器与索引写入计入成本；Phase 1/2 集成测试验证 D1 支持性及事务行为。

幂等创建使用客户端 UUID Idempotency-Key，按 endpoint + canonical request hash 比对；相同键和参数返回已有结果，不同参数 409。item 删除时同事务保存 tombstone；重复旧请求返回 410，不重建。并发创建用 UNIQUE + batch 解决；回滚不得留下额度。所有 R2 操作前原子增加月度预算（按尝试保守计数），失败不退款；删除/abort 不被新增预算拦截，已存在文件下载尽力允许；达到 B 预算提示所有者，必要时明确暂停下载以降低计费。

默认 cap=5,000,000,000；text_cap=104,857,600；单文件 524,288,000；单文本 262,144 UTF-8 bytes。配置下降不得破坏现存数据：低于已用量时拒绝新增，待清理后应用新 cap。对账失败时暂停新增而不是盲目归零。

## 05 文件上传协议与状态机

### 5.1 上传端到端流程

1. 前端选择/拖放/粘贴文件，每批最多 20 个，并发文件 2 个，每文件分块串行。创建请求提交 name、size、mime、ttlSeconds 与幂等键。后端验证大小、保留期、元数据长度；先事务创建 uploading item、initializing upload 并预留全部字节，生成独立 object_key = objects/{itemId}。0 字节允许单次上传。
2. size ≤ 8 MiB 使用 single；更大使用 multipart。创建 R2 multipart 后保存 uploadId 并转 open；外部调用失败或响应丢失保留 initializing 记录，清理重试或生命周期 abort；不直接向客户端暴露 R2 uploadId。
3. 浏览器 File.slice 切块，固定 8 MiB，末块为余量；500 MiB 共 63 块。每次 PUT 原始二进制，n 从 1 开始。Worker 校验 n、预期块长、Content-Length（如有）及实际字节数；有界读取不超过 8 MiB + 1 byte，超限取消读取且不写 R2。可选优化为 FixedLengthStream，须通过 Phase 2 真实云端集成测试。严禁整文件缓冲或 Base64。
4. 对同一分块使用 D1 条件写入取得独占 writing lease；已有 done 返回持久 ETag，不重复写；忙返回 409 + Retry-After。调用 R2 uploadPart 后保存返回 ETag、实际长度为 done。若 R2 成功但 D1 失败，客户端原块重试；不得同时重写同一 part。若租约超时且无法确认旧调用终止，取消整个 upload 并重新建，不冒险继续覆盖。
5. single 使用相同 part 接口 n=1，R2.put 写入固定 key；完成后 HEAD 核对长度。multipart complete 仅从服务端 done 记录构造有序 parts，不信任客户端提交 ETag；验证所有 part 齐全及大小总和，CAS open→completing，阻止新 part 或 cancel。调用 complete，再 HEAD 验证对象存在且 size 相等。
6. 最终 D1 batch 将 item 转 ready，设置 ready_at=now、expires_at=now+ttl，reserved→used，删除 upload/parts 状态；只有提交成功后返回 success。完成接口重复调用时用 uploadId（等于 itemId）直接返回已 ready 的 item；失败不显示“可以关闭页面”。

### 5.2 状态转换与补偿

```text
item: uploading --> ready --> deleting --> removed
          |                     ^
          +---------------------+
upload: initializing --> open --> completing --> removed
                          |             |
                          +--> aborting <-+ (确定失败后)
```

完成与取消互斥：只有 open 可转 completing/aborting；part 未结束不可 complete 或实际 abort。取消请求可标记 pending，待 in-flight 请求停止；过期租约后进入回收，不恢复旧上传。R2 complete 成功但 D1 失败：重试 HEAD，检查唯一 key、size，确认 multipart 已完成后继续提交。对象不明或长度不符则进入删除补偿，保持 reservation。R2 操作失败时不释放配额。删除确认成功且 HEAD 不存在、multipart 已 abort 或不存在后，事务移除记录与预留。若创建 multipart 返回前 Worker 崩溃，未知 uploadId 由 bucket abort lifecycle 兜底，保留保守预留到清理窗口并提醒人工核查。

上传会话最长 1 小时（须通过 Phase 2/3 弱网测试；若实测不满足 500 MiB 的合理传输需求则调整期限及 lifecycle 安全余量）；超时不能延长已完成数据 TTL。重试网络错误、408、429、部分 5xx（最多 3 次，1/2/4 秒加 jitter，遵循 Retry-After）；认证失败暂停队列并解锁后重试；客户端保留同一 File 对象及幂等键。页面重启后不承诺恢复。进度以确认分块字节 + 当前 XHR 进度计算，最终成功以 complete 为准。

## 06 REST API 契约

### 6.1 统一规范

同域 /api，JSON UTF-8；成功返回 {data: ...}，错误返回 {error:{code,messageKey,requestId}}；不返回内部异常或堆栈。二进制下载例外。所有路径除 unlock 外需有效会话（session 探测返回 401）；未知路径 404。状态码 400 参数错、401 未授权、403 Origin 不符、404 不存在、409 冲突、410 已过期或已回收、413 超容量、416 无效 Range、429 限流/操作预算、503 依赖不可用。客户端使用 messageKey 本地化，不能直接渲染后端 HTML。

| 方法 / 路径                    | 请求 → 返回                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| POST /api/auth/unlock          | {password,remember} → 200 {expiresAt} + Cookie                                                      |
| GET /api/auth/session          | → {expiresAt,remember}；401 时回解锁                                                                |
| POST /api/auth/logout          | → 204，撤销当前并清 Cookie                                                                          |
| POST /api/auth/revoke-all      | → 204，增加 epoch 并清 Cookie                                                                       |
| GET /api/items                 | kind,limit=30,cursor → {items,nextCursor}                                                           |
| POST /api/items/text           | {text,ttlSeconds} + Idempotency-Key → 201 Item                                                      |
| GET /api/items/:id             | → Item；文字含原始 text                                                                             |
| POST /api/items/:id/code       | → {code}；重复生成返回原码                                                                          |
| GET /api/items/by-code/:code   | → Item；仅登录后查询                                                                                |
| POST /api/uploads              | {name,mime,sizeBytes,ttlSeconds} + Idempotency-Key → 201 {uploadId,itemId,mode,partSize,deadlineAt} |
| PUT /api/uploads/:id/parts/:n  | octet-stream → {partNo,sizeBytes,etag}                                                              |
| GET /api/uploads/:id           | → {state,doneParts,deadlineAt}；同页恢复                                                            |
| POST /api/uploads/:id/complete | 空 JSON → 200 Item；未齐 409                                                                        |
| DELETE /api/uploads/:id        | → 202/204；取消或已取消                                                                             |
| GET /api/items/:id/file        | → 200/206 文件流；可 Range                                                                          |
| GET /api/items/:id/preview     | → 安全位图流；不支持 415                                                                            |
| DELETE /api/items/:id          | → 202/204；软不可见后异步清理                                                                       |
| GET /api/quota                 | → {fileUsed,fileReserved,fileCap,textUsed,textCap,operationBudget}                                  |

### 6.2 DTO 与请求示例

```json
{ "text": "docker compose up -d\n", "ttlSeconds": 86400 }
```

Item：id、kind、name（文本标题取前 80 字符）、mime、sizeBytes、createdAt、expiresAt、code（可空）；详情额外 text（仅文本），不返回 object_key 或 R2 uploadId。时间为 UTC 秒；界面转换本地时间。列表按 created_at DESC,id DESC 游标分页，limit 1–50；不返回正文；过滤 text/image/file（file 包括全部文件，可细分）。游标仅为编码后的排序键，严格校验；无需签名但不得用于授权。短码以密码学随机数均匀生成 000000–999999（保留前导零），唯一冲突有限重试；过期项清理后可复用。私有链接 /?item=<uuid> 只定位，不含 token。

## 07 下载、预览与前端设计

### 7.1 文件取件

下载先确认 item ready 且 now < expires_at。通过 R2.get 读取流，直接 Response(body)，不在 Worker 或浏览器 JS 中聚合大文件。使用 Content-Disposition: attachment；filename 使用安全 ASCII 回退及 RFC 5987 filename* UTF-8；去除 CR/LF、路径分隔符和控制字符。默认 Content-Type: application/octet-stream；Content-Length、Accept-Ranges: bytes、nosniff、no-store。支持单 Range（start-end、start-、suffix），非法/不满足返回 416 与 Content-Range: bytes */size；206 正确设置范围及长度。不支持多段 Range，按 416 处理并记录契约。原始字节不压缩、不转码；测试工具 SHA-256 比较源文件和下载文件，R2 ETag 不视为整文件哈希。生产不承诺密码学端到端完整性。

### 7.2 安全图片预览

仅 JPEG、PNG、GIF、WebP；后端读取有界头部解析 magic 与尺寸（不信任扩展名/MIME），超过 10 MiB 或 2500 万像素拒绝，无法安全解析亦拒绝。解析库选择须过 Phase 3 模糊测试与 Free CPU 实测；尤其 JPEG marker、WebP chunk、GIF canvas 与异常长度。拒绝 SVG/HTML 等主动内容，响应仅指定确认的 image/\*、nosniff、no-store。浏览器用 img 加载，失败降级为下载；不使用 iframe 或 innerHTML。动画 GIF 可限制为下载以避免资源攻击（若无法安全校验帧，记录为实现限制）。

### 7.3 页面与前端状态

| 页面/组件            | 行为                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| UnlockPage           | 密码、记住设备、语言切换；错误统一，不保留口令；提交时禁用重复点击                                 |
| Workspace / Composer | 文本 textarea 保留换行；多文件 picker、drop zone、paste image；选择 1h/24h/7d                      |
| UploadQueue          | 每文件状态 queued/uploading/finalizing/success/error/cancelled；进度、重试、取消；部分成功独立可见 |
| Inbox                | 最新优先，类型过滤、分页、短码查找、点击私有链接；刷新按钮；无实时连接                             |
| ItemDetail / Preview | 文本用纯文本呈现、复制（Clipboard API 失败时选择文本）；文件同域下载、位图预览、生成短码           |
| Settings             | 额度、语言、当前会话到期、退出、撤销全部；删除二次确认                                             |

React 使用 hooks/reducer 管理队列；查询状态可用轻量缓存但仅内存保存，logout/401 清空并取消请求，多个标签页通过 BroadcastChannel 通知退出（不传用户数据）。登录或回到前台重新取列表；不做后台轮询。localStorage 只存语言和非敏感 UI 偏好。文案 zh-CN/en-GB，浏览器语言 zh\*→中文，其他→英文；Intl 格式化时间、数值；用户内容不翻译。移动端最小 320 CSS px，键盘可操作、焦点可见、ARIA 状态提示；上传按钮防重复，离开有未完成任务时提示（浏览器不保证触发）。

## 08 生命周期、配额及运维

### 8.1 清理与恢复

任何读取先按服务端时间检查 expires_at，到期立即拒绝新读取；已开始流无法保证立即停止。手动删除 CAS ready→deleting 后立即隐藏；异步清理 R2，成功确认后 D1 事务删除及释放计量，文本可直接同事务删除。普通取件不修改状态、不自动删除。清理任务按索引找最早过期/删除中/超时 upload，初始每次 5 条，分阶段执行，每小时重试；也可在已授权手动删除时尝试一小批。Cron 受 Free 10 ms CPU 限制，限制 SQL/R2 调用及对象数，禁止无限循环；清理延迟不影响访问权限。过期 session、auth_windows、tombstone 分批删。

R2 lifecycle：objects/ 前缀对象 8 天兜底，未完成 multipart 设 1 天（需核实平台支持粒度和对象年龄语义）；1 小时上传截止 + 7 天最长 TTL 留出余量。定期对账 R2 list 分页、D1 item/key 与 size，只有超过安全窗口且无活跃上传的孤儿才可删；R2 缺失的 ready 项标记 deleting 并提示数据丢失。未知 multipart 需通过生命周期或管理员 S3/控制台对账确认。不能通过重算 ready 大小直接释放仍未清理的 reservation。D1 恢复会导致旧索引/会话状态回滚：先停写、轮换凭证、对账并重建 quota，再恢复服务。

### 8.2 免费额度及容量预算

| 约束（官方核验 2026-12-09）                                 | 设计预算                                               |
| ----------------------------------------------------------- | ------------------------------------------------------ |
| Workers Free 100,000 请求/日，10 ms CPU；请求体 100 MB      | 8 MiB 分块，静态资源直出；各阶段实测 CPU、子请求与内存 |
| D1 Free 500 万行读/日、10 万行写/日；单库 500 MB、账号 5 GB | 正文 100 MiB，索引、会话、状态留余量；索引查询         |
| R2 Standard 10 GB-month、100 万 Class A、1000 万 Class B/月 | 实例 5 GB（含预留）；A 10 万、B 100 万尝试预算         |
| R2 出站免费                                                 | 不保证其他 Cloudflare 产品免费；不自动开通 Paid        |

500 MiB 文件 63 个 part，约 65 次 Class A（create+parts+complete），另有 HEAD/read、重试、清理；每天 10 个此类文件、30 天约 19,500 次 A（不含重试）。按 5 GB 日峰值上限估算本实例约 5 GB-month，但未知 multipart、其他项目和平台计量可使实际更高。D1 行计量包含索引、触发器及扫描；不能用 API 次数直接等同计费行数。免费额度账号共享，D1 达日限额会拒绝查询（包括登录/删除），待重置或通过控制台处理；不得声称可保证继续取件。R2 需订阅、超额可计费，应用预算不是账单硬上限。控制台检查真实用量和告警。

### 8.3 观测与故障处理

结构化日志仅 requestId、route template、status、duration、error code、操作计数；不开正文/请求头采集。查看 Workers CPU/错误、D1 行读写、R2 实际存储及操作数。出现 1102/503、额度不足或清理积压时停止新增；管理员先查账单和资源绑定，按 item 状态与 R2 key 对账，切勿盲目清空 bucket。无永久备份承诺；重要原件应在本地保留。

## 09 部署、测试与发布门槛

### 9.1 部署步骤（命令为实施示例）

```bash
npm ci
npx wrangler login
npx wrangler d1 create clipbridge
npx wrangler r2 bucket create clipbridge-files
# Copy example config and fill resource IDs / custom domain
npm run build
npx wrangler d1 migrations apply DB --local
npm test
npx wrangler d1 migrations apply DB --remote
npx wrangler secret put MASTER_VERIFIER
npx wrangler deploy
```

先开通 R2 Standard（确认计费），在自有 Cloudflare zone 配置 custom domain；本地脚本安全生成 verifier 并通过 stdin 交给 secret 命令，不把原始密码放 shell history。实际首次 secret 写入可能触发 Worker 创建，必须先确保默认拒绝、无公开 API；生产部署后关闭 r2.dev、bucket custom domain、workers.dev 和 preview URLs，设 lifecycle、HTTPS、缓存绕过、预算告警。开发/预发布/生产资源分离；CI 使用最小权限 token 与 GitHub Secrets，仅通过人工批准部署生产。

数据库迁移只增量、先兼容旧代码，发布前备份（备份本身敏感）；代码回滚不能自动回滚 D1 schema 或 R2。发布后 smoke test 登录、文字上传、文件上传/下载、退出、匿名拒绝、cron。README 中英文说明安装、升级、密码轮换、清理与卸载（先确认备份，删除资源前显式确认）。许可证建议 MIT，未替用户最终决定。

### 9.2 测试矩阵与 PRD 追踪

| PRD     | 自动化/人工验收                                                                               |
| ------- | --------------------------------------------------------------------------------------------- |
| F01/F07 | 全 API 未登录、伪造/过期 Cookie、CSRF、限流、跨标签退出、轮换、备用域名；确保无泄露           |
| F02     | Unicode/Emoji/CRLF、空文本、256 KiB 边界，复制与手动回退                                      |
| F03/F09 | 0 字节、8 MiB、8 MiB+1、500 MiB、超限；多文件部分失败；断网重试、重复 part、取消、完成并发    |
| F04     | A 上传完成关机，B 不同网络登录取件；短码撞码、过期短码、私有链接；Range 206/416；SHA-256 一致 |
| F05     | 模拟时钟 1h/24h/7d、到期拒读、删除重试、Cron 失败、孤儿回收；普通下载不删                     |
| F06     | 两设备并发竞争最后空间、失败补偿、配额不负数、D1 失败、R2 完成但 D1 失败、重复幂等键          |
| F08     | JPEG/PNG/GIF/WebP，伪 MIME、SVG/HTML、超大尺寸、截断或恶意头部，安全降级                      |
| F10     | zh-CN/en-GB 全文案、移动 320px、Safari/Chrome/Firefox、键盘与屏幕阅读器                       |

单元测试：校验器、范围解析、UTF-8 字节、状态机、时间、短码、国际化 key。集成：Wrangler/Miniflare 本地真实 SQLite 与模拟 R2、并发与故障注入。E2E：Playwright 两独立 browser contexts；真实 Cloudflare 预发布必须实测 R2、D1、Cookie、CPU 和 Cron（本地模拟不等价）。

## 10 分阶段实施与 GA 发布验收

### 10.1 Phase 1–4 工程实施计划（供 AI Coding Agent）

各阶段实现同一个产品版本 v1.0 GA，使用真实生产代码、共享契约及同一迁移历史；不得建立一次性实现作为最终交付。阶段结束须通过其退出条件，交付可复现的代码、自动化测试、更新后的文档及验收证据。只有 Phase 4 全部通过后才发布 v1.0.0。

| 阶段                           | 工程任务及退出条件                                                                                                                                                                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 1 — 工程基础、认证与文本 | workspaces、shared contracts、CI、Wrangler、D1 migration、R2 私有绑定、双语框架；高熵主密码脚本、会话、限流、文本 CRUD、短码及文本预算/过期。F01/F02/F07 与 F04/F05/F06 文本部分通过；真实 Free CPU、Cookie、D1 事务及跨网文本测试有记录。    |
| Phase 2 — 完整文件交换         | multipart、单次上传、并发预留、队列、下载/Range、状态机、幂等、取消、补偿、Cron、孤儿清理、对账。F03/F04/F05/F06/F09 全部通过；真实 R2 500 MiB 文件 SHA-256 一致，边界、断网、并发、故障注入和预算测试通过。                                  |
| Phase 3 — 完整体验与质量强化   | 安全位图预览、完整双语、移动布局、可访问性、错误/额度提示；F08/F10 全部通过；F01–F10 全量回归、恶意输入、资源限制及弱网测试；无已知高危缺陷。                                                                                                 |
| Phase 4 — GA 发布与运营交接    | 隔离预发布环境按双语文档全新部署，演练升级、回滚、恢复及密钥轮换；确认监控、费用和清理；完成发布报告、README、运维手册、CHANGELOG、版本化迁移与发布候选；经所有者 Go/No-Go 后部署正式实例，通过生产 smoke test 后发布 GitHub v1.0.0 Release。 |

每阶段先写测试与契约，按可维护的增量实现；不要擅自加公共分享、OAuth、WebRTC、付费服务或永久存储。修改已确认需求必须同步 PRD/TDD 并记录 ADR。CI：typecheck、lint、unit、integration、build、E2E、依赖与 secret 扫描；生产部署单独审批。建议提交 Conventional Commits，锁定依赖。

### 10.2 GA 工程验收与发布阻断项

| 项目       | 通过条件 / 失败处置                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| CPU 与内存 | 认证、8 MiB 上传、图片头解析、Cron 在 Free 实测无资源超限；失败优化有界流/分批，不自动升级                          |
| 原子预算   | D1 触发器、CHECK、batch 在并发和故障下无超额与重复释放；失败改用单事务等价策略                                      |
| R2 一致性  | 重复 complete、cancel、租约超时、未知 uploadId、孤儿 lifecycle 验证；无法确认时保守冻结预算                         |
| 网络       | 两台 MacBook、手机在不同网络上传后离线取件；中国大陆可获得测试环境时记录运营商及失败率，不保证可达                  |
| 安全       | 未授权 API 零数据泄露；验证 CSP、Origin、Cookie、日志与缓存；完成安全评审并记录结果；独立第三方审计非已确认强制要求 |

上述工程验证属于 v1.0 GA 正式发布门槛，而非独立交付目标或重新确认产品需求。技术默认值（192-bit 密码、会话时长、8 MiB 块、1 小时上传截止、预算与租约、预览阈值、库及许可证）是实施决策，可通过测试调整但不得改变 500 MiB、24 小时默认、7 天上限等确认需求。当前仅交付 TDD，未生成代码库或实际部署，未运行任何云端负载/安全测试。

### 10.3 GA 发布清单与运维交接

下列清单与 PRD v3.0 的发布判定一致。测试结果、资源使用、构建 commit、环境、日期及问题记录写入 docs/RELEASE-CHECKLIST.md。所有项目初始为未验收；不得把设计文档当作已经通过的测试报告。

| 门槛       | 工程证据及通过判定                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 功能与质量 | F01–F10 全部通过；CI 全绿，生产构建成功；无占位接口、演示数据或未实现的已承诺功能。                                                                                      |
| 安全与权限 | 全私人 API 未授权、过期、伪造会话、CSRF、IDOR、XSS、缓存、公开 R2/备用域名、密钥轮换测试通过；依赖及 secret 扫描无未解决严重/高危项。                                    |
| 数据可靠性 | 真实云端 500 MiB 上传/下载 SHA-256 一致；并发额度、故障注入、重复提交、取消、过期、孤儿清理及恢复通过；无已知数据丢失或超额计量缺陷。                                    |
| 兼容与弱网 | 两台 MacBook 与至少一台移动设备跨网络验收，Safari/Chrome 及目标浏览器记录版本；双语、键盘、移动端、重试及降级通过；中国大陆可获得环境时实测，否则记未验证。              |
| 资源与运维 | 真实 Free 计划 CPU/内存、D1/R2 及 Cron 指标；建议连续 24 小时预发布运行并验证默认过期清理，7 天上限通过可控时钟及真实 lifecycle 配置验证；无未解释的资源超限或清理积压。 |
| 部署与恢复 | 独立实例全新安装、升级兼容性、代码回滚及数据恢复/对账演练通过；备份敏感数据并设置访问限制；回滚不得盲目删除或覆盖数据。                                                  |
| 发布审批   | 无未解决阻断/严重缺陷或高危安全项；低风险已知问题须有影响、规避及所有者接受记录；锁定 commit、tag v1.0.0、发布说明、双语 README 与运维手册；所有者批准生产发布。         |

发布流程：冻结候选 commit → CI 与预发布全量验收 → 保存测试证据、备份及回滚方案 → 所有者批准 → 将已验收候选 commit 部署至所有者 Cloudflare → 执行 smoke test、检查 CPU/错误率/存储/清理 → 确认通过后创建 v1.0.0 tag 与 GitHub Release。若上线后出现越权、数据损坏、资源异常或关键路径失败，停止新增写入或进入维护状态，必要时回滚兼容 Worker 版本；D1/R2 先对账和备份，恢复后重新验收。不得未经审批自动升级付费计划。

运营交接：记录 Cloudflare 控制台指标位置、预算告警设置方式（以账号支持能力为准）、日志查询、孤儿清理、密码轮换、会话撤销、数据恢复、升级和卸载流程；发布后由实例所有者维护，安全修复按补丁版本发布。v1.0 GA 不意味着永久无故障、所有网络可达或绝对零账单，不新增公共 SaaS SLA 承诺。

### 10.4 官方技术参考（核验日期 2026-12-09）

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Wrangler: https://developers.cloudflare.com/workers/wrangler/configuration/
- Web Crypto: https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- Rate Limiting: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- D1 batch: https://developers.cloudflare.com/d1/worker-api/d1-database/
- D1 limits/pricing: https://developers.cloudflare.com/d1/platform/limits/ ; https://developers.cloudflare.com/d1/platform/pricing/
- R2 API: https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
- R2 multipart: https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/
- R2 pricing/lifecycle: https://developers.cloudflare.com/r2/pricing/ ; https://developers.cloudflare.com/r2/buckets/object-lifecycles/
