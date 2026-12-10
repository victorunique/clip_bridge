# ClipBridge｜UI/UX 界面与交互设计规范

**文档 v1.0 · 产品 v1.0.0 GA · 2026-12-09**  
配套基线：PRD v3.0 / TDD v2.0。状态：设计基线，待实现及正式验收。

## 01 设计目标与边界

ClipBridge 是个人自托管异步内容交换工作台。无需安装、注册、IP 白名单或第三方身份服务。所有私人操作均须主密码认证；可信设备可保持会话。桌面电脑、笔记本、平板、手机使用同一 Web 应用与全部 GA 功能，不开发独立原生客户端，不依据设备类型限制文件容量。

核心体验：A 设备上传成功后可以离线；B 设备在不同网络打开域名、解锁、找到并复制或下载内容。普通取件不删除；默认保留 24 小时，最长 7 天。只有服务端确认提交完成才允许显示「已发送」。不暗示实时同步、端到端加密或所有网络均可访问。

设计原则：任务优先、少步骤、状态真实、可恢复、隐私默认、渐进增强、触屏与键盘等价、同一套语义组件。无需主页营销横幅、复杂侧边导航、公共分享、账号体系、二维码、PWA、实时通信、音视频播放或跨页面断点续传；以上不属于已确认 GA 范围。

## 02 调研与设计决策

以下为公开规范调研，不是可用性实验或竞品实测。参考来源编号见第 13 节。

| 参考                             | 可借鉴                             | ClipBridge 取舍                                                     |
| -------------------------------- | ---------------------------------- | ------------------------------------------------------------------- |
| shadcn/ui [1]                    | 中性配色、可组合组件、简洁布局     | 采用其视觉语言，优先语义 HTML；不复制大型管理后台或默认引入整套依赖 |
| Material 3 [2]                   | 按窗口宽度切换布局和面板           | 采用单栏/双栏自适应，断点为本项目选择，不照搬原生 Android 控件      |
| Carbon [3]                       | 文件选择、逐文件状态及行内错误     | 多文件队列、重试、取消、部分成功；不使用笼统的全局成功提示          |
| GOV.UK [4][5]                    | 明确标签、密码显隐、定位错误       | 保持错误简短、可操作、不依赖颜色；避免泄露认证细节                  |
| web.dev [6] / WCAG 2.2 [7]       | 流式排版、输入方式、重排和可访问性 | 320 CSS px 起，支持缩放及键盘，AA 为发布目标                        |
| copy-paste.online 等（PRD 竞品） | 快速粘贴、低摩擦取件               | 取件码仅定位私有记录；不采用公共匿名短码访问                        |

视觉方向：Minimalist Productivity UI（极简生产力工具）。浅色与深色主题共用语义 token，默认跟随系统；手动设置为非敏感本地偏好。深浅色为设计建议，纳入本设计的验收，若开发取舍需记录，不影响已确认核心功能。

## 03 信息架构与导航

| 视图              | 内容与入口                                                         |
| ----------------- | ------------------------------------------------------------------ |
| UnlockPage        | 公开品牌、说明、访问密码、记住设备、语言切换；不显示私人内容或容量 |
| Workspace / Send  | 文本输入、文件选择与拖放、保留期、上传队列、发送                   |
| Workspace / Inbox | 最新优先、全部/文字/图片/文件筛选、短码定位、刷新、分页            |
| ItemDetail        | 完整正文或文件元数据、复制/下载、预览、生成短码、私有链接、删除    |
| Settings          | 语言、主题、R2/D1 预算、会话到期、退出、撤销全部会话、安全说明     |

保持同域 SPA；工作台为根路径，详情私有链接遵循 TDD 的 `/?item=<uuid>`。未认证时仅保存内存中的合法定位意图；成功解锁后再请求详情，不在 URL 保存口令、会话或内容。通过浏览器返回键退出详情，返回列表时恢复筛选、滚动与触发元素焦点。设置和发送/收件箱切换可采用内部状态或安全的 URL fragment；不得引入需要新后端路由的要求。跨布局切换保留草稿和同页队列。

导航不依赖悬停。宽屏顶部提供品牌、刷新（收件箱内）、设置、退出；窄屏顶部品牌及设置，发送/收件箱作为文字标签切换。语言切换在解锁页和设置均可达。移动默认打开收件箱，发送标签一触可达；首次空收件箱提供发送入口。宽屏同时显示两区。键盘 Tab 顺序与 DOM 一致。

## 04 响应式布局与页面线框

以下断点为设计决策，依据 CSS viewport，而非 UA、物理像素或设备型号。所有区间均保持相同功能和 500 MiB 单文件上限。

| 窗口宽度（CSS px） | 目标布局              | 边距 / 行为                                  |
| ------------------ | --------------------- | -------------------------------------------- |
| 320–599            | 手机/窄窗口，单栏标签 | 16px；详情为全屏视图；主按钮全宽             |
| 600–899            | 平板竖屏/分屏，单栏   | 24px；内容最大 720px，详情对话框或全屏       |
| 900–1199           | 平板横屏/笔记本，双栏 | 24px；发送约 40%，收件箱约 60%；不足时回单栏 |
| 1200 及以上        | 桌面/笔记本，双栏     | 32px；工作台最大 1440px；发送宽 360–480px    |

使用 CSS Grid/Flex、min-width:0、minmax(0,1fr)、容器宽度自适应；不设置固定屏幕高度。窄屏保留原始代码换行，长 URL/文件名允许换行或在详情完整查看；代码区域可单独横向滚动，不能使全页横向溢出。横竖屏自由切换，适配安全区域 env(safe-area-inset-\*)，软键盘打开时输入和提交可滚动到可见区域。100dvh 仅作为渐进增强；不阻止系统缩放。不要使用 UA 判断是否支持拖放，触摸设备始终提供文件选择按钮。

### 4.1 宽屏工作台（示意，非实现截图）

```text
┌──────────────────────────────────────────────────────────┐
│ ClipBridge     Private workspace          Settings  Exit │
├──────────────────────┬───────────────────────────────────┤
│ Send content         │ My inbox                 Refresh  │
│ [ Text input       ] │ [All] [Text] [Images] [Files]       │
│ [ 0 / 256 KiB      ] │ [ Pickup code     ] [Find]        │
│ [ Choose files     ] │ ┌───────────────────────────────┐ │
│ [ Drop / paste     ] │ │ script.txt      Copy   More   │ │
│ Keep for [24 hours]  │ │ Created / expires / size      │ │
│ [ Send ]             │ ├───────────────────────────────┤ │
│ Upload queue         │ │ photo.png       View   More   │ │
│ video.mp4    48%     │ │ video.mp4       Download      │ │
│ [Cancel]             │ └───────────────────────────────┘ │
│                      │ [Load more]                       │
├──────────────────────┴───────────────────────────────────┤
│ Storage used / reserved / budget                         │
└──────────────────────────────────────────────────────────┘
```

### 4.2 手机工作台（发送与收件箱为同一应用的两种视图）

```text
┌──────────────────────┐     ┌──────────────────────┐
│ ClipBridge  Settings │     │ ClipBridge  Settings │
│ [Send] [Inbox]       │     │ [Send] [Inbox]       │
│ Text / files         │     │ My inbox     Refresh │
│ [ Paste text       ] │     │ [All] [Text] [Images]│
│ [ Choose files     ] │     │ [Code     ] [Find]   │
│ Keep for [24 hours]  │     │ photo.png            │
│ [ Send ]             │     │ 2 MiB / expires ...  │
│ Upload queue         │     │ [View] [Download] …  │
│ video.mp4   48%      │     │ script.txt           │
│ [Cancel]             │     │ [Copy] [Details] …   │
└──────────────────────┘     └──────────────────────┘
```

在收件箱标签显示同页上传任务数量及进度摘要（例如「2 个上传中」），点击返回发送区；不在每个视图复制队列。上传过程中切换标签不取消任务；页面刷新/关闭可能中断，必须提前提示。平板分屏宽度低于断点时自动重排，不牺牲操作。

### 4.3 解锁与详情

解锁卡片宽度上限 420px，窄屏自然充满容器。顺序：品牌、私人空间标题、说明、访问密码（显隐按钮）、记住此设备、解锁、错误提示、语言。无注册链接。详情在宽屏使用可滚动 dialog（max-width 720px，预览图可达 960px），窄屏使用全屏视图；顶部返回/关闭，文件名及大小、创建/到期、正文/图片、主操作、短码及删除。删除确认是单独对话框，不在危险操作上默认聚焦。

## 05 视觉系统与组件契约

### 5.1 色彩与排版

| Token            | Light   | Dark    | 用途                     |
| ---------------- | ------- | ------- | ------------------------ |
| background       | #F6F8FA | #10171C | 页面背景                 |
| surface          | #FFFFFF | #182329 | 卡片、输入框             |
| foreground       | #17252B | #F2F6F7 | 主文字                   |
| muted-foreground | #52646E | #B5C4CB | 次要文字                 |
| border           | #CFD8DE | #40525D | 分隔线（非唯一控件边界） |
| control-border   | #71838C | #8397A0 | 输入框边界               |
| primary          | #176D74 | #77CED0 | 主操作、链接             |
| on-primary       | #FFFFFF | #10282B | 主按钮文字               |
| success          | #166534 | #86EFAC | 成功文字与图标           |
| warning          | #92400E | #FCD34D | 预算/弱网提示            |
| danger           | #B42318 | #FCA5A5 | 错误、删除               |
| focus            | #176D74 | #77CED0 | 2px 焦点环，2px offset   |

字体使用系统字体栈：system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif；代码使用 ui-monospace, SFMono-Regular, Consolas, monospace。无远程字体依赖。正文 16px/1.5，辅助 14px/1.5，页面标题 24px/1.3，区块标题 18px/1.4。时间和字节使用 tabular-nums。使用 rem，允许浏览器字号变化。间距 4/8/12/16/24/32/48px；圆角 8px（控件）、12px（卡片）；避免大阴影与装饰性渐变。图标采用本地打包 Lucide 或等价 SVG，16–20px，独立图标按钮需可访问名称。色彩仅用于辅助表达，正式实现须测量所有状态的对比度。

### 5.2 组件规范

| 组件                    | 状态 / 交互 / 约束                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Button / IconButton     | 默认、hover、focus、active、disabled、busy；触控区域至少 44×44 CSS px（项目目标）；忙时保留标签，防重复提交 |
| PasswordField           | label、显隐、允许粘贴及密码管理器；autocomplete=current-password；禁自动纠错；不记录输入                    |
| TextComposer            | textarea、字符原样、UTF-8 字节计数、超限行内错误；不自动修剪有效空格/换行                                   |
| FilePicker / DropZone   | 原生 input type=file multiple；选择、拖放、主动粘贴图片；不限制通用扩展名，不自动上传                       |
| UploadQueue / UploadRow | 文件名、大小、进度、状态、取消/重试；部分失败独立显示；队列内键盘操作                                       |
| TTLSelect               | 原生 select 或可访问等价实现；1h/24h/7d，默认24h，发送后成功时间起算                                        |
| InboxList / InboxRow    | 语义 list；文件名、类型、大小、创建/到期；主操作直接可达，次操作菜单；分页加载                              |
| CodeLookup              | 字符串输入，inputmode=numeric，保留前导零；6 位校验；已登录才能提交                                         |
| Preview / Dialog        | 安全位图、加载/失败/降级；Esc 关闭，焦点管理，图片原始比例 contain                                          |
| QuotaMeter              | 已用、预留、可用及上限分开显示；R2/D1 不混合，标注应用预算非账单硬限制                                      |
| Alert / Toast           | 行内持久错误、非阻塞成功提示；aria-live polite；关键失败可见且可重试                                        |
| ConfirmDialog           | 显示删除对象、不可逆后果；取消为安全默认；请求中禁止重复删除                                                |

触摸、鼠标、键盘均可完成所有功能。菜单不隐藏唯一关键入口；所有图标按钮提供 tooltip 与 aria-label，但不得依赖 tooltip 才理解主操作。使用 prefers-reduced-motion 禁用非必要动画；动画建议 120–180ms，不模拟进度。

## 06 用户流程与页面行为

### 6.1 解锁和会话（F01/F07）

启动 → 请求 session → 200 显示工作台并加载列表；401 显示解锁；网络/503 显示服务暂不可用及重试，不误判密码。会话探测期间仅显示公开壳和加载状态，禁止闪现缓存的私人内容。密码默认隐藏，允许显示、粘贴和密码管理器；记住设备默认不勾选，建议可信个人设备才选择。普通 12 小时、记住最长 30 天。解锁时按钮显示「正在解锁」，成功清空密码。失败使用通用提示；429 遵循 Retry-After，不提供绕过限流入口。

退出、撤销所有会话须明确影响；有任务时提醒上传会中断。401 立即隐藏私人页面、清空查询缓存、撤销对象 URL、停止网络任务并返回解锁；同页上传 File 与幂等键仅在明确的会话过期恢复流程中留在内存，隐藏于锁定页面且主动退出/撤销时彻底清除。若安全实现无法可靠区分过期与撤销，应清空队列，要求重选，需与 TDD 的同页恢复约束协调。跨标签退出通过 BroadcastChannel 通知，不传用户数据。新登录后重新获取列表；无后台实时轮询。受管浏览器禁用 Cookie 时提示检查设置，不绕开权限控制。

### 6.2 发送文本及文件（F02/F03/F09）

进入发送 → 粘贴文本或选择文件（可混合）→ 校验 → 选择 TTL → 明确点击发送 → 文本与每个文件分别提交 → 返回逐项结果。所有内容原样保存，不转码、不压缩。禁止只有空内容的请求；用户输入有意义空白字符时不主动改写。单条文本 256 KiB UTF-8；单文件 500 MiB（524288000 bytes）；每批最多20个文件、同时上传2个，超限逐项指出而非丢弃整个批次。允许0字节文件。文本与文件各自独立成功，失败不回滚已完成内容。发送成功清除对应草稿，不清除失败项。上传队列保留当前页状态，用户可移除已完成的显示行（不删除收件箱记录）。

文件选择不立即上传；重名文件可分别作为独立内容，重复选取提示避免误操作但不按文件名擅自去重。粘贴图片由用户主动触发，文本输入中的普通粘贴保持默认行为；混合剪贴板或浏览器不提供图片时允许原生文件选择。手机可从文件或照片选择器选取，实际权限由操作系统控制，不承诺所有文件来源可访问。拖入网页外区域不触发浏览器误导航（仅在明确的文件拖放场景拦截）。

### 6.3 上传状态与弱网恢复

| 状态                   | 展示与允许操作                                                                    |
| ---------------------- | --------------------------------------------------------------------------------- |
| queued                 | 等待上传；可移除；未占用服务器预算前标明等待                                      |
| uploading              | 已确认字节 + 当前请求进度；显示百分比、大小；取消                                 |
| retrying（前端子状态） | 当前分块重试次数、可读提示；按 TDD 退避及 Retry-After；允许取消                   |
| finalizing             | 正在确认文件；100% 传输不等于提交完成；不显示可关页                               |
| success                | 服务端 ready 后显示已发送、到期时间、查看收件箱；可安全关闭页面（全部任务终止后） |
| error                  | 具体可恢复原因；保留同页 File/幂等键，允许重试或取消；已成功项独立可取            |
| cancelled              | 已取消或已提交取消请求；清理未确认时明确「空间释放中」                            |

使用 8 MiB 分块（由服务端返回模式与大小），串行 part、跨文件并发 2；XHR 进度，重试网络错误/408/429/可恢复5xx 最多3次，1/2/4秒退避加随机抖动。服务端 deadline 默认1小时，界面显示接近截止的提示；超过期限需重新开始，不承诺跨页面恢复。网络在线状态仅提示，实际请求为准。断网后不无限自动重试；恢复后通过同页 status API 对账已确认分块再重试。避免将客户端发送字节视为已持久化；重试时进度可能回退并提示。finalizing 结果不明时查询状态/幂等完成，不盲目重复创建。取消与完成竞争以服务端结果为准，若已完成提供正常删除而非假称取消。

手机上传时明确「请保持此页面打开，直到全部上传完成」；后台切换、休眠、系统内存回收可能中断，离开提示仅尽力提供。不得以浏览器后台任务、Service Worker 或永久缓存保证续传。刷新后收件箱只呈现 ready 内容，不恢复未经确认的客户端队列。

### 6.4 收件箱与取件（F04）

解锁、回到前台、手动刷新或成功发送后请求列表；默认倒序、每页30条（服务端 limit 1–50），游标分页。刷新从首屏开始，去重并保持合理滚动；加载更多失败保留既有条目及重试。区分首次加载骨架、真正空列表、筛选无结果、刷新失败与已到期；错误不伪装成空箱。筛选全部/文字/图片/文件（文件包含全部非文本，可与图片交叠）。列表不请求正文、不自动加载所有原图；打开详情才取正文与预览。每条展示本地化绝对创建及到期时间，辅助相对时间，临近过期提示不靠颜色；服务端时间为最终判定。

文字：详情取原始 text，以纯文本显示，复制按钮使用安全上下文 Clipboard API。若需先加载正文，应在用户再次点击时调用 clipboard，避免 Safari 用户激活失效。仅成功 Promise 后显示已复制；失败提供可选择正文与手动复制说明。不自动读取系统剪贴板，不使用富文本或 HTML 渲染用户内容。

文件：经鉴权的同域原生下载链接，允许浏览器下载/保存面板；不把 500 MiB 文件聚合成 Blob。浏览器未提供可靠保存完成通知时显示「已发起下载」，绝不显示「已保存到设备」；下载不改变记录，失败可再次点击。短码按需生成，字符串保留前导零，仅用于定位；私有链接可复制，但必须先解锁，不提供公开分享入口。404/410 表示不可用时引导刷新，未登录不探测存在性。

### 6.5 预览、删除、过期（F05/F08）

JPEG/PNG/GIF/WebP 仅服务端确认安全且尺寸合规才预览（10 MiB、2500万像素为 TDD 初值）；使用同域 img，onError 降级下载；不使用 iframe、innerHTML、远程预览服务。无法安全解析或动画 GIF 受限时说明「无法预览，仍可下载原文件」。SVG、HTML、脚本、PDF、音视频仅作为附件下载。不预加载收件箱全部原图；关闭预览停止请求并释放临时资源。图片可适应容器，浏览器原生缩放仍可用。

普通下载/复制保留。详情菜单提供「删除」与「取件完成并删除」；两者均需确认，不将文件下载启动当作保存成功。删除确认显示名称，提示不可恢复；服务端接受删除后移出列表，清理中预算可能仍占用。失败保留原条目并显示重试；若已不可见则刷新核对，不重新创建。过期时停止新的读取，列表更新移除；已打开详情提示过期并隐藏内容。已开始的下载或已复制数据无法撤回。24小时默认、7天最长；不提供永久保留或直接修改 TTL 的新功能。

### 6.6 设置与预算（F06/F07/F10）

设置显示语言与主题、会话到期、退出、撤销所有会话、存储预算及隐私说明。密码轮换通过部署端完成，不设计公网找回或修改密码表单。R2 显示已用/预留/上限（5 GB 十进制），D1 显示正文预算（100 MiB），操作预算如 API 提供则显示，避免把应用估算当作账号账单。建议80%警告、100%阻止新增（服务端决定）；超预算时尽可能保留取件和删除，若 D1/Workers 平台额度耗尽无法保证操作。容量未知显示「暂无法获取」，不默认0；刷新与上传前后更新，服务端并发预留为最终结果。

## 07 错误、反馈与双语文案

统一 messageKey 映射，不直接显示服务器堆栈、内部对象 key 或 HTML。错误可展示非敏感 requestId 供管理员排障；认证失败不透露资源是否存在。

| 场景 / 状态    | zh-CN                                    | en-GB                                                            |
| -------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| 解锁           | 解锁私人空间                             | Unlock private workspace                                         |
| 密码           | 访问密码                                 | Access password                                                  |
| 记住           | 记住此设备（30 天）                      | Remember this device (30 days)                                   |
| 登录失败       | 无法解锁，请检查访问密码后重试。         | Unable to unlock. Check your password and try again.             |
| 401            | 会话已失效，请重新解锁。                 | Session expired. Unlock again.                                   |
| 403            | 操作未获授权，请刷新后重试。             | Action not authorised. Refresh and try again.                    |
| 429            | 请求过于频繁或达到操作预算，请稍后重试。 | Too many requests or operation budget reached. Try again later.  |
| 503 / 网络失败 | 服务暂不可用，请检查网络并重试。         | Service unavailable. Check your connection and try again.        |
| 发送           | 发送内容                                 | Send content                                                     |
| 选文件         | 选择文件                                 | Choose files                                                     |
| 拖放           | 拖放文件或粘贴图片                       | Drop files or paste an image                                     |
| 413 / 单文件   | 单文件不得超过 500 MiB。                 | Each file must be 500 MiB or smaller.                            |
| 413 / 容量     | 剩余空间不足，请删除不需要的内容。       | Not enough space. Delete items you no longer need.               |
| 400            | 请检查输入内容。                         | Check your input.                                                |
| 409            | 操作状态已变化，正在核对。               | The operation has changed. Checking its status.                  |
| 上传中         | 正在上传，请保持页面打开。               | Uploading. Keep this page open.                                  |
| 完成中         | 正在确认文件，请勿关闭页面。             | Finalising the file. Keep this page open.                        |
| 部分成功       | {success} 项已发送，{failed} 项失败。    | {success} sent, {failed} failed.                                 |
| 成功           | 已发送，可在其他设备取件。               | Sent. Available on your other devices.                           |
| 重试/取消      | 重试 / 取消上传                          | Retry / Cancel upload                                            |
| 收件箱         | 我的收件箱                               | My inbox                                                         |
| 空状态         | 暂无内容，从发送开始。                   | No items yet. Send something to get started.                     |
| 筛选空         | 此类型暂无内容。                         | No items of this type.                                           |
| 取件码         | 输入 6 位取件码                          | Enter the six-digit pickup code                                  |
| 404/410        | 内容不存在或已过期。                     | Item not found or expired.                                       |
| 复制成功       | 已复制到剪贴板                           | Copied to clipboard                                              |
| 复制失败       | 无法自动复制，请选择文字并手动复制。     | Unable to copy automatically. Select and copy the text manually. |
| 下载           | 已发起下载，请查看浏览器下载记录。       | Download started. Check your browser's downloads.                |
| 415/预览失败   | 无法预览，可下载原文件。                 | Preview unavailable. Download the original file.                 |
| 删除确认       | 删除后无法通过应用恢复。                 | This item cannot be recovered through the app once deleted.      |
| 清理中         | 内容已隐藏，空间正在释放。               | Item removed from view. Storage is being reclaimed.              |
| 撤销全部       | 撤销所有设备的会话                       | Revoke all device sessions                                       |

语言默认浏览器 zh\* → zh-CN，其余 en-GB；手动选择保存 localStorage（仅语言、主题等非敏感偏好）。更新 html lang。使用 Intl.DateTimeFormat、NumberFormat、PluralRules；绝对时间为本地时区，必要时显示时区，UTC 秒按 TDD 转换。MiB=1048576 bytes、KiB=1024 bytes，GB=1000000000 bytes。不要翻译或改变用户正文、文件名、短码。所有界面文本使用 i18n key，支持动态插值和长英文，不拼接语序敏感片段；英文按英国英语。上述为核心文案，组件所有 aria-label、菜单、空状态、错误及确认文案同样必须完整双语，无缺失 key。

## 08 无障碍与隐私体验

以 WCAG 2.2 AA 为正式发布目标，不在未测试时声称合规。普通文字对比度至少4.5:1，大字至少3:1，必要控件边界与状态图形至少3:1；验证两主题及禁用、焦点、错误状态。项目触控目标44×44 CSS px，高于 WCAG 2.2 AA 目标大小基线24×24 CSS px（规范存在例外）。320 CSS px 重排、200% 文字缩放与400% 页面缩放时无功能丢失；不限制 orientation 或 zoom。尊重系统高对比度和减少动画偏好。

- 使用 main、header、nav、section、h1/h2 和真实 button/link/input，跳过导航链接；每页有唯一标题，所有表单有持久标签。
- 键盘可选择文件、发送、筛选、取件、复制、下载、预览、删除、设置；拖放不是唯一入口。焦点顺序自然，焦点不被 sticky 区域或软键盘遮挡。
- 对话框遵循 WAI-ARIA dialog 模式：有名称，打开后适当聚焦，限制模态焦点，Escape 关闭，恢复触发点；删除完成后聚焦下一条或列表标题。
- 错误关联 aria-describedby / aria-invalid；提交失败时聚焦错误摘要或首个错误字段。进度使用 progress 或 role=progressbar，aria-valuenow/max；屏幕阅读器仅播报关键变化及完成，不每个网络事件都播报。
- 不阻止粘贴主密码，不设置认知挑战，允许密码管理器；表单错误不清空非密码字段。图片预览提供安全的文件名作为可访问名称，不从图片猜测描述。
- 认证前不显示文件名、取件码查询结果、容量或历史；错误弹窗、系统通知、页面标题不含私人数据。内容仅存在当前授权页面内存，禁止私人响应缓存、持久草稿、统计追踪、第三方字体和 CDN。退出清理敏感状态，浏览器 back-forward cache 恢复时重新验证会话后才显示内容。
- 安全说明准确：HTTPS + 私有存储，非端到端加密；具有 Cloudflare 管理权限者可能读取数据，已下载的本地副本无法撤回。提醒用户遵守单位的数据安全规则。

## 09 浏览器与设备兼容策略

采用 feature detection，不使用 UA 字符串限制产品功能。发布前冻结测试时的稳定版本号，建议覆盖最新及上一主要版本（Safari/iOS 按可用系统版本记录）；不承诺无法升级的旧版浏览器。Chromium、WebKit、Gecko 皆应覆盖。移动端自动化模拟不能替代真实设备。

| 平台                   | 浏览器与实际验收                                                |
| ---------------------- | --------------------------------------------------------------- |
| macOS desktop/laptop   | Safari、Chrome、Firefox；两台 MacBook 不同网络异步交换          |
| Windows desktop/laptop | Edge、Chrome、Firefox；文件选择、拖放、下载、键盘               |
| Linux desktop/laptop   | Chrome/Chromium、Firefox；浏览器运行与文件操作                  |
| iPadOS tablet          | Safari、Chrome；横竖屏、Split View、软/硬键盘、Files 选取与保存 |
| Android tablet         | Chrome、Firefox；横竖屏、触控、文件选择、后台恢复               |
| iOS mobile             | Safari、Chrome；照片/Files、复制回退、下载、软键盘、休眠中断    |
| Android mobile         | Chrome、Firefox、Edge；系统文件选择、下载、弱网与触控           |

| 能力        | 首选实现                           | 降级行为                                                      |
| ----------- | ---------------------------------- | ------------------------------------------------------------- |
| 文件选取    | HTML input multiple                | 系统单次选择受限时允许追加选择；不强制 drag/drop              |
| 剪贴板      | Clipboard.writeText，用户主动点击  | 选择正文并手动复制；图片粘贴不可用时使用文件选择              |
| 大文件      | File.slice + XHR + multipart       | 不依赖 File System Access API；标准浏览器下载，不聚合大 Blob  |
| 图片预览    | 安全同域 img                       | 不支持编码或尺寸超限时下载                                    |
| 跨标签登出  | BroadcastChannel                   | 前台恢复/请求时重新验证；服务端撤销仍生效                     |
| 网络变化    | online/offline 提示 + 实际请求结果 | 重试、状态核对；不以 navigator.onLine 断定服务器可达          |
| 主题        | prefers-color-scheme               | 默认浅色、手动切换                                            |
| Cookie 被禁 | 安全会话 Cookie                    | 明确提示浏览器阻止登录；不使用 URL token 或 localStorage 绕过 |

500 MiB 在所有目标设备为同一业务上限，仍受本地磁盘、系统文件提供者、内存、网络、浏览器挂起影响。GA 必须在实际手机和平板验证大文件主路径，不能以只测桌面为理由宣称移动支持。若个别浏览器系统性无法支持，修复或明确列为受限兼容场景并由所有者批准，不偷偷降低业务上限。中国大陆尽力兼容：同域资源、无外部硬依赖、分块重试；不保证域名可达。

## 10 前端实现交接与性能预算

延续 React + TypeScript + Vite + Tailwind CSS（建议）及 TDD shared contracts。使用语义 CSS variables 定义颜色、间距、字号、radius、focus，封装项目自身组件。可选 shadcn/ui 或可访问等价实现；引入前审查依赖体积、许可证及实际键盘行为。禁止运行时 CDN。

建议模块：web/src/components/{ui,auth,composer,uploads,inbox,preview,settings}；features/auth、features/transfer、features/items；hooks/useSession、useUploadQueue、useInbox；i18n/{zh-CN,en-GB}；styles/tokens.css；shared/contracts、errors、limits 为后端契约唯一来源。实际目录遵循 TDD；前端状态使用 reducer/hooks，队列挂载在工作台根部，不随标签卸载。

| UI 行为        | TDD API 对应                                                                           |
| -------------- | -------------------------------------------------------------------------------------- |
| 解锁/探测      | POST /api/auth/unlock；GET /api/auth/session                                           |
| 退出/撤销      | POST /api/auth/logout；POST /api/auth/revoke-all                                       |
| 列表/详情/文字 | GET /api/items；GET /api/items/:id；POST /api/items/text                               |
| 上传创建/状态  | POST /api/uploads；GET /api/uploads/:id                                                |
| 分块/确认/取消 | PUT /api/uploads/:id/parts/:n；POST /api/uploads/:id/complete；DELETE /api/uploads/:id |
| 短码           | POST /api/items/:id/code；GET /api/items/by-code/:code                                 |
| 文件/预览      | GET /api/items/:id/file；GET /api/items/:id/preview                                    |
| 删除/预算      | DELETE /api/items/:id；GET /api/quota                                                  |

所有私人请求同域、Cookie 授权，遵循 TDD envelope、messageKey、Idempotency-Key、Origin 防护及 no-store；前端隐藏按钮不代替后端授权。无新增 API 需求。上传状态仅通过服务端确认转为成功；取消及会话变化时防止陈旧请求覆盖当前状态。

性能工程目标（待实测）：初始 JS gzip ≤200 KiB，CSS gzip ≤40 KiB，不含用户上传文件；按需加载预览/设置，首屏不取全文或图片。关键交互使用轻量组件；首屏 30 条、分页；避免不必要的轮询和连续 quota 调用。以 LCP ≤2.5s、INP ≤200ms、CLS ≤0.1 作为体验优化目标 [9]，记录实际测试设备、网络、构建和方法；个人低流量实例不能用少量实验数据宣称真实用户 p75 达标。弱网下有及时反馈，网络传输速度不设虚假的固定保证。真实 Free Worker CPU、D1/R2 预算仍按 TDD 进行发布验收。

## 11 GA 需求追踪、验收用例与设备矩阵

下表全部为待执行测试，不是通过记录。实际测试报告必须记录构建 commit、环境、浏览器/系统版本、屏幕宽度、网络条件、结果及缺陷编号。

| ID / PRD          | 核心验收操作及预期结果                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------ |
| UX01 / F01        | 未登录访问私有链接/短码/API，只有解锁入口，无私人信息闪现；错误网络显示重试                |
| UX02 / F02        | 中文、Emoji、代码、CRLF、URL、256 KiB 边界，原始字节与正文一致；复制失败可手动处理         |
| UX03 / F03        | 多文件选择、拖放、粘贴图；0字节、8 MiB、500 MiB 边界；超限单项报错；成功项独立可取         |
| UX04 / F04        | A 完成上传并关闭，B 不同网络收件；筛选、分页、前导零短码、私有链接、下载原样               |
| UX05 / F05        | 1h/24h/7d、到期拒读；普通取件保留；删除确认/取消/清理失败状态正确                          |
| UX06 / F06        | 两设备竞争剩余额度；显示已用/预留；禁止超限上传，已确认清理后才释放计量                    |
| UX07 / F07        | 普通/记住设备、过期、退出、全部撤销、跨标签、禁用 Cookie、重新解锁；无私人状态泄漏         |
| UX08 / F08        | 安全图片预览；伪 MIME、SVG、超像素、损坏文件降级；关闭后资源释放                           |
| UX09 / F09        | 弱网、断网、重试、取消、100%尚未确认、完成结果不明；不错误显示成功；手机后台中断明确提示   |
| UX10 / F10        | zh-CN/en-GB 全界面、错误、可访问名称；长文案不截断主操作；语言记忆，不翻译正文             |
| UX11 / 跨设备     | 320/360/390/600/768/900/1024/1280/1440/1920 CSS px；横竖屏与分屏；功能一致，无全页横向溢出 |
| UX12 / 无障碍     | 键盘全流程、VoiceOver、NVDA、TalkBack、对比度、200%字号、400%缩放、减少动画；无阻断问题    |
| UX13 / 隐私       | 刷新、退出、返回缓存、无权限详情、跨标签撤销；不持久化正文、口令或令牌；无第三方请求       |
| UX14 / 下载完整性 | 真实云端 500 MiB 上传/下载 SHA-256 一致；桌面、手机、平板实际保存并比较测试文件            |
| UX15 / 发布       | 真实预发布全部测试、部署文档、已知问题记录；无未解决阻断/严重缺陷或高危安全项              |

测试组织：Playwright Chromium/Firefox/WebKit 执行响应式回归、双语、键盘和两个 context 交互；axe 等工具扫描并人工核对；真实 Safari/Chrome/Edge/Firefox 及 iOS/iPadOS/Android 设备实测（模拟 WebKit 不等价于 Safari）。测试至少覆盖正常网络、延迟/丢包、离线恢复、后台休眠、权限拒绝、服务503、限流、容量满、上传到期、旋转与缩放。真实 500 MiB 测试使用无敏感数据的合成文件；不使用生产私人内容。

## 12 分阶段交付与设计治理

| 阶段（与 PRD/TDD 一致）  | UI/UX 交付与出口                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Phase 1 基础、认证与文本 | 语义组件、token、响应式壳、解锁、会话、发送文字、收件箱、复制、短码、删除/过期；从首日支持键盘与手机布局；跨网络文字验收 |
| Phase 2 完整文件交换     | 多文件、进度、分块重试、取消、下载、容量、清理；移动文件选择和后台中断；真实 500 MiB 及部分失败验收                      |
| Phase 3 体验与质量强化   | 图片预览、完整双语、主题、四类设备适配、无障碍、全状态；全量 UX01–UX14 回归与安全检查                                    |
| Phase 4 GA 发布          | 真实隔离预发布测试、浏览器支持清单、故障恢复、发布证据、双语文档、所有者批准；生产 smoke test 后 v1.0.0 Release          |

所有 Phase 为同一生产级版本的开发过程，不发布缺少承诺功能的正式产品。最终 GA 不得存在假数据、不可操作按钮、占位页面或仅桌面可用的核心功能。设计变更不得擅自改变 PRD 已确认范围；涉及后端契约或安全变化须同步 TDD/ADR。新增的跨设备要求建议在 PRD/TDD 下次修订中引用本设计第9、11节作为兼容验收矩阵。

决策与限制：主题、色彩、断点、组件库、移动默认标签、80%告警及性能预算是本设计提出的实施决策；尚未获得用户逐项确认，可在不改变核心需求的前提下评审调整。文档线框为结构示意，不是已实现产品或经实测的像素级 Figma 设计。未执行真实浏览器、可访问性、安全、性能、中国大陆网络或 500 MiB 传输测试；所有发布门槛保持待验收。

## 13 参考资料与版本基线

内部基线：ClipBridge PRD v3.0、TDD v2.0（2026-12-09）。外部公开资料调研日期：2026-12-09；以下提供可复查的官方规范与参考页面。

[1] shadcn/ui — Sidebar / component patterns: https://ui.shadcn.com/docs/components/base/sidebar

[2] Android Developers — Design an Adaptive Layout with Material Design: https://developer.android.com/codelabs/adaptive-material-guidance

[3] Carbon Design System — File uploader guidelines: https://www.carbondesignsystem.com/building-blocks/core/components/file-uploader/guidelines

[4] GOV.UK Design System — Password input: https://design-system.service.gov.uk/components/password-input/

[5] GOV.UK Design System — Error summary: https://design-system.service.gov.uk/components/error-summary/

[6] web.dev — Responsive web design basics: https://web.dev/articles/responsive-web-design-basics

[7] W3C — WCAG 2.2: https://www.w3.org/TR/WCAG22/ ; Understanding Reflow: https://www.w3.org/WAI/WCAG22/Understanding/reflow.html

[8] MDN — Clipboard.writeText(): https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText

[9] web.dev — Web Vitals: https://web.dev/articles/vitals （性能指标补充参考）

[10] WAI-ARIA APG — Dialog (Modal) Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ （组件实现补充参考）
