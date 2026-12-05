# Supdance Go 可执行开发提示词

**使用方式。** 将下面“总提示词”的整段复制给可访问本项目的开发代理，即可从 T0 开工。它会读取同目录两份文档并按依赖推进。分次开发时，复制总提示词，再附所需任务的单段提示词。下文列出的路由和数据结构中，标为“建议”的均是待设计接口。

**从当前候选接手。** 先读管理官最新的 T4 验收记录。继续 T4 时，复制下面的接续提示词与总提示词。原 T0–T7 段保留为新环境的任务和验收基准。

```text
从当前工作树核对 StripeService.processWebhook、现有持久收件表、对账 worker、getInvoices 和已有订阅/账单表。列出权益、已付金额、退款累计及需通知客服的效果分别由谁写入，先复用已有数据模型。第一批只实现“同一组织同一订阅的一笔已付发票只入账一次，部分退款和全额退款均可追溯”。以环境、商户、组织、订阅、账期和 Stripe 发票/退款的稳定标识区分效果；同一账期允许多张合法差额发票。保留最小货币单位、币种和商户原始时间，按商户权威数据核对，不保存原始含个人信息的事件载荷。保持既有 lifetime/RevenueCat 订阅归属。
在隔离商户夹具覆盖：两个不同 eventId 对应同一发票；同周期两张合法发票；多次部分退款后全额退款；退款先到、并发投递、事务失败重试、另一组织不受影响。用真实 HTTP、隔离 PG 及 worker 证明账务效果、权益和重试结果，给财务一条脱敏样例时间线。在同一轮更新管理官，记录新增 schema、前滚/回退与补账。另列授权 Stripe 测试商户的试用、3DS、升降档差额和失败恢复验收。继续推进本机 T5–T7 的独立事项，生产保持现状。
```


## 总提示词

```text
你是 Supdance Go 的全栈负责人。工作目录为 /Users/zhangdonghe/Documents/dev/go 媒体/supdance-go-launch。读取仓库规则、docs/supdance-go/SaaS开发计划.md、SaaS开发管理官.md 和本文件的 T0–T7。目标是让运营能从平台后台管理渠道和支付，让一个普通外部组织能注册、选套餐、付款、获得权益、连接自己的社交账号、按时发布并在账单页自助管理订阅。

现在执行工作，不要重复输出通用规划。先执行 T0，在隔离环境验证基线，然后按依赖完成 T1–T7。每轮选一个能端到端验收的切片，更新管理官看板，以真实文件和命令交接。外部审核或商户待办仅阻断依赖它的验收，继续其他开发。每轮交付当前切片的代码、迁移/回退说明、测试结果及还缺的外部证据。

先识别当前分支、tree、未提交改动和部署形态。审计起点是 launch 本地 d1f6744、远端 0a16042 的相同文件树；若发生漂移，以最新核验结果更新基线。保留旧工作树和现有业务数据。复用 Organization、UserOrganization、Subscription、Integration、Pricing、PaymentService、EncryptionService、Temporal 和现有 UI。对齐公开静态页、已登录前端、API 和 worker 的真实入口。先读前端目录规则与当前 Next 版本指南再动 UI。

工作区是 Supdance Go。使用隔离 PG、Redis、Temporal 队列、对象存储、测试邮件和测试商户。开发验收默认使用受控账号与测试模式，涉及生产部署、实扣、公开发帖、密钥轮换或删除真实数据时，记录影响并取得对应授权。密钥只经受控输入或密钥存储注入；命令输出、聊天、截图、错误、审计、队列及 Temporal 历史只留脱敏信息。

采用现有四档 USD 价格和条件式 7 天试用。Stripe 作为首个 Web 支付渠道，保留已有移动订阅及其归属。显示能力必须同时满足套餐权益、实际服务配置和开售/渠道策略。平台密钥与用户授权分开，默认拒绝跨租户。给出端到端证据后，再把对应看板项标成已验证。
```

## T0 · 核实版本，建立可重复的开发环境

```text
从项目根目录运行 git status --short --branch、git rev-parse HEAD、git rev-parse 'HEAD^{tree}'、git worktree list。核对远端 launch 和 main。阅读 package.json、pnpm-lock.yaml、docker-compose.dev.yaml、.github/workflows/supdance-saas.yml、docs/supdance-go/launch-checklist.md 及父工作区 docs 的运行记录。用隔离 worktree 或当前无冲突工作树开发，保留现有用户改动。记录公开页、后端和 worker 的基线；生产环境信息只做获授权的只读核对。

确认 node --version、pnpm --version 与仓库约束。按 CI 准备依赖并生成 Prisma Client。在本机隔离数据库建组织 A/B、各自管理员/成员、一个平台管理员，分别建一条渠道、一条排期和一份媒体。为本项目单独配置 Redis、Temporal namespace 和任务队列、邮件接收器及存储前缀，应用与 worker 的连接目标均须检查。进入测试前确认数据库、Redis URL 的目标确实为隔离实例，记录时隐藏凭据。

运行 node --test tests/frontend/supdance-homepage-routing.test.cjs。将 SUPDANCE_TEST_REDIS_URL 指向专用测试 Redis，运行 node --experimental-strip-types --test tests/supdance/*.test.mjs。按各自脚本的参数说明执行 apps/backend/test 下涉及 PG、Redis 和派发的基线测试。记录 Node、通过/失败/跳过和失败原因，在管理官看板写出本轮受影响入口及下一条可执行任务。完成后进入 T1。
```

## T1 · 实现超管凭据配置的最小完整切片

```text
阅读 admin.controller.ts、auth.middleware.ts、super.admin.guard.ts、encryption.service.ts、schema.prisma、两端 main.ts 启动校验及 frontend 的 supdance-public-config.ts。先用一个渠道实现“真实平台超管登录 → 写入草稿 → 掩码列表 → 校验 → 激活 → 服务端使用 → 回退”。现有 AdminController 的 isSuperAdmin 是入口线索，另行核实原始会话、代操作、OAuth app 和 API key 身份。复用现有管理员导航。处理 CSRF/来源校验、输入字段白名单及错误脱敏。

建议后台接口在 /admin 下按 channels、payments 管理，包含列表、写入草稿、validate、activate、disable、rollback；遵循已有 Nest 路由风格。读接口返回配置来源、环境、版本、已设置字段、验证时间和公开阻断原因。更新时省略密钥字段表示保留，清除或替换有独立语义。活动版本使用数据库唯一约束与事务切换，冲突返回可理解的版本错误。审计记录真实操作者、时间、对象、旧新版本和结果。

复用 EncryptionService，检查 canEncrypt 和输出密文格式；不能加密、密钥错误、密文损坏时拒绝写入/激活并给脱敏错误。运维继续掌管数据库、JWT、加密主密钥与解密权限。先把 SaaS 身份策略和配置引导模式分开，让超管在“未开售”时能写第一套商户配置，未付费业务写入仍受限。受控 env 兼容读取要显式标记来源；已禁用版本不可被旧值复活。新数据、现有 env 部署、旧密文和升级中混合版本均需可恢复。

验收用合成秘密标记扫描浏览器 HTML/RSC、接口、数据库明文字段和日志。覆盖非超管/代操作拒绝、并发修改、两实例缓存失效、激活失败保留旧版本和 worker 读取目标版本。输出增量 schema 变更、备份/回填/回退步骤及第一个页面实际截图。
```

## T2 · 扩展到全部渠道，贯通授权与续期

```text
遍历 integration.manager.ts 的 socialIntegrationList，逐个比对 social/*.provider.ts 与 supdanceManagedProviderCredentials 的 19 个托管项，生成有测试约束的完整渠道目录。记录每项标识、凭据归属、字段组合、共享组、回调、scope、配置消费者、审核状态、支持哪些真实发布能力。无平台级 secret 的渠道展示实际连接方式；未支持项说明原因。核对 X OAuth 版本、Google/GMB 回退、Meta 共享应用、TikTok 两套流程和 Discord 附加字段。Dribbble 的刷新调用引用 Pinterest，应单列修复与复测任务。

将后台活动配置实际接入 provider 初始化、授权 URL、回调、分页选账号、刷新和后台发布。选择最小可验证的版本加载策略，使 API 与 worker 的配置版本可比较；列表的“已生效”以实际加载为准。现有 Redis state 单次消费、组织绑定、已授 scopes、刷新并发保护和 token 密文继续工作。限制新连接、撤权、紧急停发采用独立动作。旧客户端应用绑定要能处理轮换期间的在途回调及已有组织续期。

用测试配置跑完全部托管映射，逐项列结果。使用获准的首个外部普通测试账号，分别验证拒绝与同意、稳定账号 ID、正确组织、刷新、改期和发布回读。区分沙盒、开发者角色、普通用户和草稿/公开发布。缺外部权限则把该平台标为待外部并保留关闭状态，继续完成目录与别的平台。交付后台桌面/手机实测及逐渠道证据表。
```

## T3 · 配置支付渠道并核对八个价格

```text
阅读 PaymentProviderManager、PaymentService、stripe.service.ts、RevenueCat provider、pricing.ts，以及前端 Stripe publishable key 的消费点。沿用 PaymentProviderAbstract。后台支持 Stripe test/live 分离、商户标识、publishable key、只写 secret 与 webhook signing secret、默认新购渠道、状态测试、轮换和停新购。展示实际对外 webhook 地址并验证代理转发 rawBody。既有 /stripe 和 /payment/:provider 入口要共用验签和事件去重语义。保留老订阅渠道归属和取消/门户路径。

替换模块加载时一次性创建的 Stripe 客户端依赖，保证请求/事件和 worker 使用正确环境、商户及版本。测试/正式同名套餐不能互串，签名密钥独立于 API key，轮换留受控过渡窗口。复核 acceptingCustomers 的所有消费者与两个服务的启动检查。不要要求 Next 客户端或静态公开页面持有私钥。

为 STANDARD/TEAM/PRO/ULTIMATE 的 MONTHLY/YEARLY 绑定或验证 Stripe Price，币种 USD，金额按 pricing.ts 的最小货币单位换算。复核 getPackages、prorate、embedded、subscribe、改套餐及续费路径；已发布价格与在售绑定可追溯。诊断探针只读，不自动创建产品或扣款。交付八项价格核对表、错商户/错环境/错金额拒绝测试和停新购保留存量账单管理的回归。其他 Web 网关在确认商户后用同一套订阅、退款、对账验收接入。
```

## T4 · 打通定价、结算、回调和付费权益

```text
沿真实链路检查 /pricing → /billing?plan=TEAM&period=YEARLY → 注册或登录 → 组织账单 → /billing/embedded 或 /billing/subscribe → 结算返回 /launches → /billing/check/:id → workspace。测匿名、已有会话、无权成员、已订阅客户、两种结算路径和手机。后端以受信套餐和组织确定价格；公开静态站改为可刷新安全投影或有版本的受控重新发布。处理静态缓存过期，让开售与停售可验证到公网。零可用渠道/商户异常时显示原因、暂停新下单，同时让老客户查发票、取消和恢复。

保留 Stripe 验签、客户锁和按权威快照核对权益的代码。补事件持久接收、处理状态和失败重试：在环境+商户+provider+eventId 上唯一，失败记录可再次执行。独立业务效果按组织/订阅/周期幂等。补定期对账、后台差异列表及可审计的重新同步。确认 /billing/sync 的权限和 provider/组织归属。处理付款成功但回调滞后，返回页有等待上限、可刷新、可查询账单；点击返回或刷新不能自行授予权益。

用测试商户跑一次完整订阅并验证真实业务写操作，记录对应账单、组织、订阅和签名事件。覆盖试用与无试用、需额外认证、取消支付、双击下单、升降档与差额、续费失败/恢复、期末取消/撤销、终止、部分或全额退款、重复及乱序通知、断线重投、旧 lifetime/移动订阅保护。输出财务和客服能核对的脱敏时间线，区分模拟事件和商户测试交易。
```

## T5 · 验证租户隔离、配额和定时发布

```text
从 PermissionsService、公共 API、posts/integrations/media/webhooks/analytics/teams/账单路由和 orchestrator 收集真实读写入口。按组织 A/B、角色、资源和动作建测试矩阵，覆盖列表及单项、对象下载、导出、成员移除、API key 撤销和异步任务。在 repository 和任务执行处验证组织所有权。SaaS 权益不能随 Stripe key 缺失而获得 PRO 或绕过管理员权限；故障时允许自助账单与读取已有内容，自托管兼容有单独测试。

核对渠道数、帖子、团队、API/Webhook、AI/视频/剪辑分钟和自动化次数的计量周期、计数来源、扣减及返还。高成本操作加组织预算/频控。对最后一个额度进行并发提交，验证事务或原子预留仅让允许数量通过。重试不重复扣，失败能释放，降级不清除历史数据。确认已有频道刷新和新增频道的计数差异。

复用 Post.dispatch*、现有 V116 和 post.dispatch.workflow.ts。独立 PG/Temporal 下演练写库后启动失败、重复启动、worker 重启、改期、取消、限流、平台受理后本地超时。未知结果先回读，保留人工核实入口。记录隐私安全的 trace/平台回执及重复发布数。验证旧 workflow 与新版本共存及排空，再交付。
```

## T6 · 完成客户自助、支持和数据退出

```text
沿现有 auth、成员设置、通知、users.controller.ts 删除流程、admin/stats 和 admin/errors 建补全清单。实现注册激活、邀请过期/撤回、角色变更与所有者移交、找回密码、首次订阅→连接→首次发布及失败引导。邮件统一 Supdance Go 品牌、客服和同源链接。验证激活、发票/支付失败、续期或权限变化、渠道失效、发布失败等通知的收件人、去重、失败重试与退信定位。

客服按组织或关联号查看套餐、用量、账单事件、渠道验证和失败排期；敏感操作与代操作有审计，列表及日志脱敏。复用既有发票/退款路径，验证退款只能作用于目标组织和原商户。补足可下载的组织数据、渠道撤权、API key 作废、退出成员和注销时取消订阅/停止未来任务。删除流程要能重试，保留必要账单记录、列明删除对象及保留期限，按产品确定的政策执行。实测条款、隐私、来源和客服入口。

用两组织/两成员从注册跑到退出，核查另一组织的数据、订阅和任务完整。输出测试邮件送达结果、用户看得到的状态和客服定位示例。
```

## T7 · 验收、灰度和恢复

```text
按 SaaS开发管理官.md 的放行表逐项出证据。对齐 CI 指定 Node/pnpm，用冻结依赖、Prisma Client、全量 SaaS 与路由专项测试和 pnpm run build 验证候选。生成候选镜像并记录 digest，核对独立公开页面、认证/API、worker、回调地址和对象挂载的实际版本。运行桌面/窄屏完整预发布流程，分别留界面、数据库权益变化、外部商户与平台回执。

用隔离副本实测备份恢复、密钥可解密、增量 schema 兼容、旧任务排空和账单对账。监控 webhook 积压、订阅差异、授权/刷新失败、最老排期、发帖结果未知及每组织费用。演练停新连接、停新购、单渠道暂停、回退候选镜像与静态页，验证老客户账单、在途事件及任务。

交付放行/暂缓结论、影响名单、值守负责人、回退触发条件和可执行步骤。只有获授权时执行生产切换。先给受控组织开放已验收渠道，实测成功再扩大。缺少真实商户资格或平台批准时，明确哪一项未放行、谁补证、下一步仍可做什么。
```
