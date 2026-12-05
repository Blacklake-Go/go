# SupDance GO SaaS 设计与实施边界

- 核对日期：2026-12-03
- 应用域名：<https://go.supdance.com>
- 自有仓库：<https://github.com/Blacklake-Go/go>
- 上游仓库：<https://github.com/gitroomhq/postiz-app>
- 本次共同代码基线：`ef949c029705e8286e5b6b6f574b7f65e5910d2c`

## 1. 产品决定

以现有 Postiz 多组织应用为基础提供托管服务。SupDance 负责服务器、各平台开发者应用、应用密钥、审核、发布队列与支付；用户登录 GO、选择订阅、授权自己的社交账号，然后在同一工作台排期和发布。普通用户不配置开发者应用密钥。

“统一应用”指每个平台使用 SupDance 持有的一组开发者应用凭证。各用户的授权 token、账号、素材、任务和订阅仍各自归属组织，不能共用 SupDance 自己的社交账号或同一份用户 token。网站登录与社交发布授权是两个动作；接入 SupDance 主站 SSO 不能替代用户对发布权限的授权。

本次基于源码设计并提供可审查改造。**未读取服务器密钥、运行数据库或平台开发者后台；未完成真实 OAuth、支付扣款、社交发布、生产部署或平台审核。配置检查和本地页面可用不代表 SaaS 已可收费上线。** 逐项放行条件见 [上线清单](./launch-checklist.md)。

## 2. 复用现有模块

| 能力 | 现有源码 | 本次处理与边界 |
| --- | --- | --- |
| 租户与团队 | `libraries/nestjs-libraries/src/database/prisma/schema.prisma` 的 `Organization`、`UserOrganization` | 继续使用组织作为租户与订阅边界；不新建另一套用户/组织数据库。含 `organizationId` 的数据结构不等于所有接口已通过隔离验证 |
| 平台授权和发布适配 | `libraries/nestjs-libraries/src/integrations/social/` | 复用平台 provider；运营方配置实例级密钥，用户走各自授权。保留各平台的发布约束 |
| 渠道入口 | `libraries/nestjs-libraries/src/integrations/integration.manager.ts` | SaaS 模式按显式名单和完整凭证集开放新连接，避免未配置平台仍可点击 |
| 套餐来源 | `libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts` | 定价展示与既有计费使用同一套餐事实；不另维护一份相互矛盾的金额 |
| 付款与订阅 | `apps/backend/src/api/routes/billing.controller.ts`、`libraries/nestjs-libraries/src/services/payment/`、`libraries/nestjs-libraries/src/services/stripe.service.ts` | 复用 Checkout、门户、发票与取消；SaaS webhook 按 Stripe 当前订阅重新核对权益，见第 4 节。仍须测试环境验证闭环 |
| token 加密 | `libraries/nestjs-libraries/src/services/encryption.service.ts` | 使用上游 AES-256-GCM 实现与迁移流程，不自创加密协议 |
| 定时发布 | 既有 orchestrator / Temporal 工作流 | 保留现有调度；发布幂等、撤权、限流、失败恢复须做真实验收 |

本次不通过创建微服务重写这些核心能力。SupDance 专有配置集中在 `libraries/helpers/src/configuration/supdance-saas.configuration.ts`，核心启动入口与 provider manager 只保留必要连接点，便于审查上游合并差异。

## 3. SaaS 配置与开放渠道

### 显式模式

- `SUPDANCE_SAAS_MODE=true` 才启用 SupDance SaaS 策略；`false` 或未设置保留上游自托管行为。拼写错误应被启动校验拒绝。
- `SUPDANCE_PUBLIC_SITE=true` 可独立将匿名根路径指向产品首页，默认不启用。它不改变 SaaS 策略、平台连接、注册设置或购买资格；SaaS 模式本身始终启用首页，不受该开关的 `false` 值影响。
- SaaS 模式下，backend 与 orchestrator 在创建应用前检查关键配置。缺少 Stripe 配置时拒绝启动，避免误入上游“未配置支付即不限制套餐”的自托管模式。
- `SUPDANCE_MANAGED_PROVIDERS` 是逗号分隔的 provider 标识列表。空列表代表不开放新的社交连接。只有在名单中、属于已支持的统一凭证 provider、凭证组完整且未被 `HIDDEN_PROVIDERS` 隐藏的渠道才可连接；公开页面与购买门禁复用 `getSupdanceConnectableProviders` 的结果。
- 可连接渠道数为零时，新组织创建 Checkout 会被服务端拒绝，包括直接调用 `/billing/subscribe` 与 `/billing/embedded`。已有订阅的管理和取消仍可继续；该保护不证明渠道已通过平台审核。
- 配置检查只验证存在性、格式和内部一致性，**不会自动查询平台审核状态或证明密钥仍然有效**。管理员只应把通过正式验收的渠道加入名单。
- 名单过滤作用于渠道列表和新授权入口。移出名单**不会自动撤销已存 token，也不会自动停止已有排期**；紧急停发应按上线清单暂停对应 worker/任务并处理授权。

### 核心运行约束

| 配置 | SaaS 要求 | 说明 |
| --- | --- | --- |
| `STRIPE_PUBLISHABLE_KEY`、`STRIPE_SECRET_KEY`、`STRIPE_SIGNING_KEY` | 完整、格式正确；publishable 与 secret 为同一 test/live 模式 | 格式通过不代表账号可收款、webhook 可达或金额正确 |
| `DATABASE_URL`、`REDIS_URL` | 必须配置 PostgreSQL 和 Redis 的有效协议地址 | 禁止因缺少配置而进入替代/模拟实现；格式校验不证明连接、持久化或恢复已经可用 |
| `JWT_SECRET` | 至少 32 个字符，妥善保管 | 不能把更换 JWT 密钥作为普通回滚手段；会影响会话和既有加密字段 |
| `FRONTEND_URL` | `https://go.supdance.com`，无末尾斜杠 | 平台回调基址；预发布用独立域名 |
| `NEXT_PUBLIC_BACKEND_URL` | 实际公开 HTTPS API 地址，无末尾斜杠 | 例如反向代理为同域 `/api` 时才使用 `https://go.supdance.com/api`，不可仅凭文档假定服务器路由 |
| `MAIN_URL` | 若设置必须是合规的 HTTPS URL | 与实际反向代理和 Cookie 域一致 |
| `SUPDANCE_TERMS_URL`、`SUPDANCE_PRIVACY_URL` | 运营方正式条款与隐私政策的公开 HTTPS 地址 | 不把自动生成的草稿视为正式生效法律文件；链接须经过运营方审核 |
| `SUPDANCE_SOURCE_URL` | 必填，指向实际部署版本对应源码的公开 HTTPS 地址 | 格式检查不能证明源码与运行版本一致，发布时须人工核对提交 |
| `SUPDANCE_SUPPORT_EMAIL` | 必填，运营方真实可接收邮件的支持邮箱，格式须合法 | 不提供未经确认的默认地址；配置与页面链接不自动发送邮件 |
| `EMAIL_PROVIDER`、`EMAIL_FROM_ADDRESS`、`EMAIL_FROM_NAME` | SaaS 启动时校验发件人及 Resend、SMTP 或 SES 的配套配置 | 正式放行前实测注册验证和找回密码的邮件投递 |
| `NOT_SECURED` | 必须不设置 | 上游将非空字符串（含 `false`）视为启用该选项 |
| `ENCRYPTION_PROVIDER` | `local` 或 `aws-kms` | SaaS 上线前启用写入加密 |
| `ENCRYPTION_KEY` | local 模式为规范 base64 的 32 字节随机密钥 | backend 与 worker 一致；独立备份，不入仓库 |
| `ENCRYPTION_KMS_REGION`、`ENCRYPTION_KMS_DATA_KEY` | KMS 模式必需 | 显式 KMS 访问凭证若设置，必须成对；也可使用部署环境的 IAM 身份 |
| `ENCRYPTION_READ_ONLY` | 正式 SaaS 模式不能为 `true` | 仅在开放 SaaS 前用于加密迁移的兼容阶段 |

这些配置由服务端读取。没有新增把环境变量直接返回给浏览器的公共配置 API；前端只接收经过挑选的品牌链接、非秘密功能状态与套餐显示数据，不能序列化完整 `process.env`。

仓库提供 `scripts/supdance-saas-doctor.mjs`。在 Node 22.23.4（项目声明版本）下，使用真实部署环境执行：

```sh
node --experimental-strip-types --env-file=/secure/path/go.saas.env scripts/supdance-saas-doctor.mjs
```

上面的文件路径是操作示例，需替换为实际受控环境文件。报告的 `mode` 必须是 `saas`，`configurationReady` 才用于判断 SaaS 配置是否齐备；自托管模式也可能返回 `configurationReady:true`。报告始终保留 `liveCredentialsVerified:false` 和 `platformApprovalsVerified:false`，因为此命令不连接 Stripe、社交平台或数据库。

### 首批候选渠道

这是一份配置映射，不表示渠道已审核通过或已上线。

| provider 标识 | SupDance 服务端凭证 | 正式回调路径 |
| --- | --- | --- |
| `x` | `X_API_KEY`、`X_API_SECRET` | `/integrations/social/x` |
| `facebook` | `FACEBOOK_APP_ID`、`FACEBOOK_APP_SECRET` | `/integrations/social/facebook` |
| `instagram` | 同 Facebook app | `/integrations/social/instagram` |
| `instagram-standalone` | `INSTAGRAM_APP_ID`、`INSTAGRAM_APP_SECRET` | `/integrations/social/instagram-standalone` |
| `threads` | `THREADS_APP_ID`、`THREADS_APP_SECRET` | `/integrations/social/threads` |
| `youtube` | `YOUTUBE_CLIENT_ID`、`YOUTUBE_CLIENT_SECRET` | `/integrations/social/youtube` |
| `linkedin` | `LINKEDIN_CLIENT_ID`、`LINKEDIN_CLIENT_SECRET` | `/integrations/social/linkedin` |
| `tiktok` | `TIKTOK_CLIENT_ID`、`TIKTOK_CLIENT_SECRET` | `/integrations/social/tiktok` |

完整支持名单与凭证替代关系以 `supdanceManagedProviderCredentials` 为准。例如 `gmb` 可使用独立 Google 凭证或回退到 YouTube 凭证。不要把变量名和值通过公共页面返回。

Bluesky、WordPress、Dev.to、Medium 等现有适配器有用户密码、应用密码或用户 API key 流程，不能统一宣称“只需 OAuth 点击授权”。本次 SaaS 统一凭证名单不包含这些流程。Mastodon 标准 provider 对应配置的实例；虽然仓库含 custom provider 文件，本次基线中它未注册启用，不能据此声称已支持任意实例零配置连接。

### OAuth 状态的组织与平台绑定

`libraries/nestjs-libraries/src/integrations/oauth.connection.state.ts` 将渠道类型和 OAuth state 用作 Redis 键，将工作区、PKCE verifier 和回调参数一起保存。回调通过 Redis `GETDEL` 原子读取并消费授权，错平台的尝试不会消耗正确授权。公开页面选择绑定到本次授权创建的渠道，SaaS 模式通过 Lua 原子消费选择，避免重复保存或修改其他渠道。

绑定有效期为 1 小时。切换到 SaaS 前发出的旧链接没有新绑定，需要重新发起；已消费 state 的授权失败也须重新开始。此改造不等于所有用户/组织权限已全面审计，仍需验证组织切换、普通成员权限、邀请链接、页面选择与真实平台回调。具体待验用例见上线清单 C。

## 4. 公开首页、订阅金额与页面行为

### 公开入口与共享配置

新增公开产品首页 `/home`，与已有 `/pricing`、`/auth`、`/billing` 使用同一应用与 SaaS 配置，不另建营销服务或另一套账号/支付系统。开启 SaaS 模式或独立设置 `SUPDANCE_PUBLIC_SITE=true` 后，匿名访问精确根路径 `/` 时，proxy 将请求 **rewrite 到 `/home`**：浏览器地址保留 `/`，普通查询参数与语言请求头继续传入。含有 `org`、`provider` 或 `returnUrl` 查询参数的根请求继续走原认证流程，避免截断邀请、平台登录或登录回跳；这不是先跳到 `/pricing` 的旧行为。

| 请求与模式 | 预期行为 |
| --- | --- |
| 任意模式直接访问 `/home` 或 `/pricing` | 精确路径公开，可展示产品与配置未齐备时的说明；不代表允许购买 |
| SaaS 开启、匿名访问 `/` | 内部改写到首页，正常渲染时返回 200，不产生登录/定价重定向 |
| SaaS 关闭、仅 `SUPDANCE_PUBLIC_SITE=true`、匿名访问 `/` | 同样展示首页；不要求 Stripe 配置，不启用 SaaS 购买或托管平台策略 |
| 匿名根请求带 `org`、`provider` 或 `returnUrl`，包括空值 | 不改写到首页，保留原认证导航；普通 `utm_*` 参数不阻止首页展示 |
| 已有登录会话访问 `/` | 保留原工作台导航；会话真实性仍由既有认证流程处理 |
| SaaS 与独立首页开关均未开启、匿名访问 `/` | 保留上游自托管的登录导航，不改写到营销首页 |
| `/home/...`、`/pricing/...` 等其他路径 | 不因公开首页而放宽认证；明确配置为公开的其他既有路径仍按原规则处理 |
| 仅开启独立首页、匿名访问 `/billing` | 仍按自托管原登录流程处理；SaaS 套餐校验与登录回跳分支继续仅在 SaaS 模式启用 |

首页和定价页都通过 `apps/frontend/src/server/supdance-public-config.ts` 中的 `getSupdancePublicConfig()` 读取展示配置。该模块使用 `server-only`，只向客户端传递明确挑选的渠道显示名、是否接受新客户、公开政策/源码链接、支持邮箱与能力布尔值；不传递完整环境变量或支付、模型、平台密钥。渠道仍来自 allowlist、完整凭证和隐藏名单的共同判断，购买资格仍要求 SaaS 配置检查通过且至少存在一个可连接渠道。

**首页改造不新增密钥要求。** 独立首页开关是可选部署配置；未配置 Stripe 或供应商密钥时可以先展示首页与不可购买的订阅页。它不会将 `acceptingCustomers` 改为 `true`，也不改变现有注册设置。要开放 SaaS 订阅、社交连接或 AI 功能，仍需满足现有 SaaS 配置和对应平台验收条件，不能把“不需要新密钥”理解为服务器可以省略已有必填项。首页、定价页的法律链接、客服与能力状态必须一致。

如果当前实例仍使用自托管模式，可给前端运行环境设置 `SUPDANCE_PUBLIC_SITE=true`，沿用原有 SaaS、认证、数据库、队列与密钥配置。已经运行 SaaS 的实例保持 `SUPDANCE_SAAS_MODE=true`，不要为了页面部署关闭原有收费保护。该配置支持 Node/容器的 Next.js 服务，不能通过静态导出代替实际 proxy 行为。

### 现有营销页面层的部署兼容

生产页面所关联的并行提交 `f59a7c4f547d36a978c551bc3bea8b880f33f72c` 已使用 `SUPDANCE_PUBLIC_SITE` 与 `SUPDANCE_PUBLIC_ASSET_PREFIX`；本次保持这两个变量名。后者传入 Next 的 `assetPrefix`，用于构建时为 `/_next/static/` 的 JS/CSS 等资源增加现有发布前缀，例如 `/go-public/<release>`，并不将整个应用搬到该子路径，也不会改写 `public/` 图片地址。发布新的 HTML 时必须配套同一版本的静态资源，并确保新首页 SVG 与现有平台图标的根路径仍可访问；不要公开 `.next/` 的服务端文件。

当前页面上线只更新营销层，必须先核对服务器实际进程与资源目录。该并行提交还包含登录／登出、X 回调、TikTok／日历和 Checkout 等独立改动，不能用本分支整包覆盖线上前后端而将这些改动回退。公开页面页脚的源码链接只是一项版本线索，不能代替实际后端镜像或进程版本核验。保留旧营销发布目录供回退，认证、工作台、发布 worker 与支付服务沿用当前生产版本。

首页参考 Postiz 的区块节奏，使用 SupDance 品牌和自己的服务说明。可交互日历与工作流是自行实现的产品示例，标明示例用途，不调用真实发布接口，也不展示伪造的发布成功、客户评价或平台审核结果。AI 媒体功能按 `getSupdanceCapabilities()` 展示；MCP/API 为代码已有能力，其对外地址、OAuth 接入和客户端兼容性仍须单独验证，不因首页增加介绍而成为已验收服务。

### 订阅金额

使用已有四档套餐标识，美元计价。金额来自本次基线 `pricing.ts`，不复制官网四舍五入后的近似月价：

| 套餐 | 每月扣款 | 每年一次扣款 | 年付折合每月，仅供比较 | 社交渠道上限 |
| --- | ---: | ---: | ---: | ---: |
| STANDARD | $29 | $278 | $23.17 | 5 |
| TEAM | $39 | $374 | $31.17 | 10 |
| PRO | $49 | $470 | $39.17 | 30 |
| ULTIMATE | $99 | $950 | $79.17 | 100 |

年付按钮和确认区域必须显示**年扣款总额**，不能让折合月价看起来像每月扣款。公开定价页参考 Postiz 的四栏套餐、月/年切换、功能比较和 FAQ 结构，使用 SupDance 品牌、自己的服务说明和链接。

订阅页面接入路径：

1. 公开首页引导到本站 `/pricing`；定价页展示套餐，CTA 使用本站 `/billing?plan=STANDARD&period=MONTHLY` 这类路径。
2. 未登录访问 `/billing` 时，SaaS 登录处理将经校验的同源返回地址带到 `/auth`，登录后恢复套餐选择。
3. `FirstBillingComponent` 仅解析白名单套餐与周期。选择套餐或恢复 URL **不自动创建付费订阅**；用户继续进入既有 Checkout 确认。
4. 已登录用户在当前组织的账单页管理订阅。是否具备管理员权限、是否已订阅或可试用由服务端判断。

页面链接、参数恢复和最终结账行为仍需按清单实际测试。条款与隐私链接由上表配置，源码入口对应部署 commit；本分支不代替运营方制定正式服务条款。

后端 `BillingSubscribeDto` 只允许 `STANDARD / TEAM / PRO / ULTIMATE` 与 `MONTHLY / YEARLY`。前端只传套餐和周期，不能由用户传任意金额或任意 price ID。实际 Stripe 产品/价格匹配、币种及最终扣款仍需在测试环境检查。

`stripe.service.ts` 的两条 Checkout 创建路径均仅在组织 `allowTrial=true` 时设置 `trial_period_days: 7`。因此保留“符合条件的新用户可试用 7 天”，不承诺每个组织或重复注册都必有试用。是否要求付款方式、何时首扣、取消是否停止续费，应以实际 Checkout 和 webhook 验收为准。

既有套餐把 `posts_per_month` 设置为 `1000000`；这是应用内额度，**不是平台允许无限发布，也不是运营成本无限承担**。AI 图片/视频/剪辑额度只是配置能力，真实 provider 密钥、计费与生成链路未验证前不得标为已可用。团队功能用布尔权益表达，不能自行编造无限席位承诺。

公开首页、定价页与账单页使用服务端挑选的能力布尔值显示 AI、图片、视频、剪辑及编辑器；这些值由已有运行依赖配置计算，不包含密钥，也不进行外部调用验证。SaaS 账单 FAQ 与付款说明采用自己的服务事实，说明自动续费和取消不等于退款。普通自托管模式保留上游展示分支。

### 订阅状态与 webhook

SaaS 模式的订阅创建、更新、删除、暂停、恢复及付款成功/失败通知，仅触发重新查询对应 Stripe customer 的全部分页订阅；不会用迟到事件的旧 payload 直接恢复套餐。`supdance-stripe-reconciliation.ts` 只采纳归属正确、套餐 metadata 合法且状态为 `active` 或 `trialing` 的订阅。

- `past_due`、`unpaid`、`paused` 等非有效状态立即撤销付费权益，走现有降为 FREE/停用渠道的逻辑，**当前没有付款失败宽限期**。上线前应确认这符合经营策略，并对实际待发任务行为验收。
- 设置周期末取消且仍为 `active` 的订阅继续保留权益；Stripe 到期变更状态后再撤销。
- 同一 customer 出现多个有效订阅时，保留最早创建者、取消较新的重复订阅并重新查询；这是沿用上游单有效订阅政策，应在测试模式核对退款/发票后果，不把重复订阅取消当自动退款。
- 按 customer 使用 Redis 分布式租约串行核对，关键副作用前确认租约所有权。拿不到租约、丢失租约或权益写入失败时请求失败，交给 Stripe 重投；旧持有者不能删除新持有者的租约。
- 现有 app-store 与 lifetime 权益不被这条 Stripe 路径覆盖。前端成功页本身不授予权益。
- 本地已降为 FREE 不代表 Stripe 订阅已结束。创建新 Checkout 前再次查询该 customer 的全部分页订阅；同一服务仍有任何非 `canceled` / `incomplete_expired` 订阅时，改为返回 Stripe 账单管理入口，包括欠费、暂停、付款未完成和未知状态，避免重复订阅。前端明确提示核对付款或取消，不保证门户能恢复所有未完成付款。
- SaaS 订阅变更页面对非 2xx、无有效结果和网络错误显示失败/待核对提示；HTTP 成功也不在浏览器中乐观写入付费套餐，等待服务端核对后的订阅。门户跳转仅接受后端 Stripe SDK 生成、符合官方 HTTPS `billing.stripe.com/p/session/` 形态的地址。
- 重新建立同一 Stripe 订阅的本地权益记录时，保留 Stripe 原始创建时间作为用量周期依据；更新已有记录不重置创建时间。恢复付款后的真实配额与到期行为仍需验收。

本地已用合成 Stripe 状态测试订阅重新核对、重试与并发租约；真实 Redis 协议测试也验证一次性 state 和租约竞争。**没有创建真实 Stripe 测试订单或验证公网 webhook**，也没有完成生产分布式故障演练。当前重新核对机制不是独立支付事件审计账本，运营仍需保存和核对 Stripe 事件证据。

### 发布成本

2026-12-03 核对的 X 官方价格页面列出普通创建帖子 $0.015/请求，带 URL 创建帖子 $0.200/请求；价格可能变化，以运营账户控制台为准。100 条带 URL 帖子按该单价即 $20，仅为 API 写入费用示例。

上线前应落实组织级与全局平台预算、异常用量报警、平台限流和暂停策略。**本次配置开关本身不实现 X 成本账本、余额硬上限或全平台熔断**。这些能力未落实时，先用可控试运行名额和有限发布额度，不对外销售无限承担平台费用的套餐。不要为降低费用而默认删除用户帖子中的链接。

## 5. 平台审核与真实发布边界

| 平台 | SupDance 应完成 | 必须区分的状态 |
| --- | --- | --- |
| Meta | 企业资料、相关权限的 Advanced Access/App Review；面向其他企业的数据访问按要求完成 Tech Provider verification | 管理员账号能用不等于非 app-role 普通用户能用。Instagram Standalone 需专业账号 |
| TikTok | 取得所需 scope，Direct Post audit，HTTPS 与媒体域名验证，符合发布页隐私选择/明确同意要求 | 未审计客户端只可私密发布且有 5 用户/24 小时限制；审核后仍受活跃创作者和每日发帖上限约束 |
| YouTube | 生产 OAuth consent、最小必要 scopes、敏感权限验证与共享配额管理 | 官方 2026-11-02 已取消旧的“未审核 API 项目上传必须 private”限制；这不免除 OAuth 验证和配额要求。Testing refresh token 的短有效期不适合长期排期 |
| X | 自有开发者应用、用户级授权、发布权限、余额和成本控制 | 连接成功、发文本成功、发媒体成功和分析可用是不同验收项 |

不通过自动抓取 Cookie、共享登录态或绕过平台 API 审核实现宣传中的“统一授权”。TikTok、YouTube、Meta、X 规则不一致，不应给所有平台套用同一种审核状态。

## 6. 许可证、品牌与跟随上游

当前基线 `LICENSE` 为 AGPL-3.0。开源代码允许在遵守许可证条件下用于收费服务；修改后的联网服务应显著提供获取对应源码的入口，保留版权和许可证并说明修改。源代码链接应可定位**正在运行的提交**，含必要构建和部署说明；密钥、客户数据和数据库备份不能混入公开源码。

Postiz 的平台开发者应用审批、商标、官网文案和独立素材不会随 fork 自动转让。这里采用自有 SupDance 品牌和自有应用，保留必要的开源说明。引用许可证不等于对特定司法管辖区作全面法律结论。

### 首页静态资源与来源

首页结构参考用户指定的 <https://postiz.com/>。品牌使用仓库中的 `apps/frontend/public/supdance-go.svg` 与 `apps/frontend/src/components/supdance/brand.tsx`，平台标识复用仓库已有图标；未将 Postiz 的客户头像、客户证言或品牌标识复制为 SupDance 背书。

以下四个纯装饰 SVG 从参考站实际下载，来源记录于 2026-12-03：

| 仓库文件 | 原始 URL |
| --- | --- |
| `apps/frontend/public/supdance-home-doodle-left.svg` | <https://postiz.com/_next/static/media/doodle-main-left.98e56700.svg> |
| `apps/frontend/public/supdance-home-doodle-right.svg` | <https://postiz.com/_next/static/media/doodle-main-right.256ec79f.svg> |
| `apps/frontend/public/supdance-home-underline.svg` | <https://postiz.com/_next/static/media/inoneplace-underline.ef40a697.svg> |
| `apps/frontend/public/supdance-home-faq-underline.svg` | <https://postiz.com/_next/static/media/questions-underline.6c40bad1.svg> |

本节记录来源，不将独立官网素材认定为自动获得应用仓库的 AGPL 授权；本次未取得这四个文件的单独许可证声明。公开发布前应记录可使用的依据，或替换为自行绘制的装饰。作为装饰渲染时不赋予虚构业务含义，也不承担品牌/客户背书作用。

保留根目录 `LICENSE` 和相应版权说明。现有 Plus Jakarta Sans 字体附带 `apps/frontend/src/fonts/plus-jakarta-sans/OFL.txt`，分发字体时保留其中的版权与 SIL OFL 声明。首页及定价页均提供对应部署版本的源码入口，不因品牌改造删掉必要的开源归属。

### 上游同步

本次核对时自有版本与上游共同基线为 `ef949c0`。后续流程：

1. 记录当前生产 commit、镜像 digest、数据库 schema 与环境变量**名称**，不把秘密写入仓库。
2. 将上游更新放到独立同步分支；查看 release/migration/security notes，不在生产工作树直接拉取覆盖。
3. 优先保持 `supdance-saas.configuration.ts`、品牌页面和文档为独立文件；审查 main 入口、middleware、billing、provider manager 等必要连接点的冲突。
4. 在一次性环境完成构建、数据迁移演练及 OAuth/租户/支付/排期回归，再决定是否合并并部署。
5. 固定已验证镜像与提交；生成新的对应源码链接和可回滚记录。

这是降低冲突成本的方法，**不能承诺未来与上游“绝无冲突”**。数据库迁移、权限模型、支付接口和 provider 改动尤其需要人工审查冲突含义，不能只做到 Git 自动合并成功。

## 7. 证据与资料

下列网页于 2026-12-03 核对，外部平台政策和价格可变化；源码以本次固定 commit 为准。

- [定价源码](https://github.com/Blacklake-Go/go/blob/ef949c029705e8286e5b6b6f574b7f65e5910d2c/libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts)
- [Stripe 实现](https://github.com/Blacklake-Go/go/blob/ef949c029705e8286e5b6b6f574b7f65e5910d2c/libraries/nestjs-libraries/src/services/stripe.service.ts)
- [Postiz 定价参考](https://postiz.com/pricing)
- [Postiz 平台凭证说明](https://docs.postiz.com/self-host/providers/overview)
- [Postiz 配置与计费开关](https://docs.postiz.com/self-host/configuration/reference)
- [Postiz token 加密与迁移](https://docs.postiz.com/self-host/configuration/token-encryption)
- [Meta App Review](https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction/)
- [Meta Tech Providers](https://developers.facebook.com/docs/development/release/tech-providers)
- [TikTok Direct Post 指南与上限](https://developers.tiktok.com/docs/en/content-sharing-guidelines)
- [YouTube 修订历史](https://developers.google.com/youtube/data/revision_history)
- [YouTube 配额与审核](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)
- [Google OAuth 生产验证](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)
- [Google OAuth token 有效期](https://developers.google.com/identity/protocols/oauth2)
- [X API 当前价格](https://docs.x.com/x-api/getting-started/pricing)
- [本仓库许可证](../../LICENSE)；[GNU AGPL 第 13 条](https://www.gnu.org/licenses/agpl-3.0.en.html)
- [Postiz 服务条款对服务、素材和开源组件的区分](https://postiz.com/terms-of-service)
- [上游计费限制绕过公告 GHSA-v4wr-4j8g-4hfj](https://github.com/gitroomhq/postiz-app/security/advisories/GHSA-v4wr-4j8g-4hfj)
