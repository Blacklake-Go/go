# SupDance GO 上线验收与回滚清单

- 核对日期：2026-12-03
- 代码基线：`ef949c029705e8286e5b6b6f574b7f65e5910d2c`
- 设计与价格依据：[saas-design.md](./saas-design.md)

## 当前真实状态

本文件是可执行验收清单，**不是通过报告**。已确认的是源码结构、套餐数值、条件式 7 天试用、统一应用凭证模式和本次改造的配置策略。服务器凭证与部署配置、数据库现状、平台审批、Stripe 账号状态均未核验。本次没有执行真实 OAuth、付款、外部发帖或生产部署。

以下待验项目只有取得证据后才能勾选。单元测试、构建成功、截图和配置格式检查不能代替平台端到端结果。证据记录 commit、环境、时间、测试账号标识、脱敏结果与日志位置；不记录 token、密钥、Cookie 或完整客户数据。

| 放行阶段 | 当前证据状态 | 允许范围 |
| --- | --- | --- |
| 源码与配置设计 | 已静态核对，本分支改造待整体验收 | 代码审查、页面预览 |
| 本地专项自动测试 | 配置、套餐参数、合成 Stripe 状态及真实 Redis 的 state/租约协议测试已运行通过 | 证明被覆盖逻辑；不等同平台或支付端到端验收 |
| 生产构建与预发布环境回归 | GitHub 标准生产构建已通过；预发布环境回归未执行，见下方证据 | 隔离环境部署 |
| 支付测试与真实平台授权 | 未执行 | 完成后才可邀请小范围试用 |
| 生产平台权限与正式支付 | 未核实 | 完成后才可对外收费与开放对应渠道 |

本次记录的专项自动测试为 **48 项通过、0 项跳过**：6 项能力配置、5 项套餐参数、14 项配置门禁、17 项合成 Stripe 状态/重试/新建门禁测试，以及 6 项真实 Redis 协议测试。Redis 测试使用隔离的临时本地 Redis 7.2.4，覆盖双连接 20 次并发下 state 仅消费一次、错 provider 不消耗、过期/旧 state 拒绝、页面选择绑定和租约竞争；测试后已关闭临时实例。这些测试没有连接社交平台或 Stripe，没有真实付款。后续代码变化需重新运行，以最终 CI/预发布日志为准。

### 本次本地验证记录

| 检查 | 结果与边界 |
| --- | --- |
| Prisma Client 生成 | 通过；未连接数据库、未执行 schema 迁移 |
| backend 与 orchestrator 的 Nest 构建 | 分别通过，Node heap 上限 4 GB |
| 前端完整 TypeScript 检查 | `tsc --project apps/frontend/tsconfig.json --noEmit` 通过 |
| 前阶段实际 Next.js HTTP 流程 | SaaS 开/关共 9 项通过：公开定价、当时的首页跳转、有效套餐/周期保留、非法参数清理、非公开子路径仍需登录；以配置的 `FRONTEND_URL` 保持登录回跳同源。此记录不包含后来新增的 `/home` 与匿名根路径 rewrite，须按下方新增预期重测 |
| 本地 Next.js 生产构建 | 当前执行环境终止 `next build --webpack` 进程，退出码 137；此本地尝试未通过。后续 GitHub 标准生产构建的独立结果见下方 |
| 桌面 UI | 实际 `SupdancePricingPage` 组件的静态构建在云浏览器渲染；四档方案、月/年双向切换、全年总额、FAQ 展开通过 |
| 手机 UI | 390 × 844 iframe 视口；四张卡片为单栏，修复辅助文字造成的页面横向溢出，表格保留局部横向滚动，键盘与周期切换通过 |
| 控制台 | 未见应用错误；浏览器扩展自身元数据错误不计为应用错误 |

浏览器预览复用仓库组件，未挂接认证后端或 Stripe。预览按钮按未配置服务显示不可购买，不能据此声称真实 Checkout 或社交账号连接已通过。独立 Browser 插件因缺少 originating browser context 未能启动；最终使用受支持的 Sites 预览与云浏览器完成渲染验证。首次普通 localhost 无法连通，本机 Chromium 二进制也不可用；没有通过修改网络权限绕过这些限制。

### GitHub CI 验证补充

代码提交 `e7c5fb948fe6769b898414996de31c6157513498` 的 [标准 Build 工作流](https://github.com/Blacklake-Go/go/actions/runs/47097923236) 已成功：`pnpm run build` 依次完成前端、backend 与 orchestrator。前端使用项目包内的 `next build` 默认构建路径，日志包含成功编译、页面生成与 `/pricing` 路由。相同代码的 [SaaS 专项测试](https://github.com/Blacklake-Go/go/actions/runs/47098019972) 也已通过。

新增 CI 首轮强制执行 `next build --webpack`，编译和 TypeScript 阶段通过，但收集原有 `/p/[id]` 页面数据时找不到 `browser/default-stylesheet.css`，该次构建失败。新增工作流现改为执行前端包自身的 `pnpm run build`，与项目生产构建的生命周期和默认 bundler 一致，继续保留固定 Node/pnpm、冻结依赖、前后端构建及专项测试。最新工作流结果以 PR 检查为准。

上述证据仅证明这些代码提交的构建和所列自动测试，不表示已经完成预发布部署、真实数据库/队列回归、支付或平台授权验收。

### 首页扩展的 PR 验证

新增 `/home`、匿名根路径 rewrite 和共享公开配置后，不能沿用前阶段构建/HTTP 结果作为新文件树的通过证明。本轮已重新验证：12组proxy/公开配置检查、8组共享导航DOM行为检查、23项真实Next dev HTTP检查（SaaS开启14项/关闭9项）及8个根文件和依赖的局部TypeScript检查均通过。桌面、390px、320px和768px布局及关键交互证据见根目录 `design-qa.md`。本地默认Turbopack生产构建编译成功后，在全量TypeScript阶段被环境终止（exit137），这次尝试不算生产构建成功；完整生产构建以PR所记录的最终提交CI为准。下面保留可复核命令及预发布矩阵。

现有 `.github/workflows/supdance-saas.yml` 的 `apps/frontend/**` 已覆盖首页、共享服务端模块、proxy 和静态资源；专项测试运行 `tests/supdance/*.test.mjs`。新增 `tests/frontend/supdance-homepage-routing.test.cjs` 在已安装依赖的 application job 中运行，调用实际 proxy、公开配置与 NextRequest/NextResponse，覆盖独立首页开关、登录工作台、精确公开路径与 SaaS 专属 billing 分支。它阻断内部 API 调用，不代替真实会话或下方实际 HTTP 验收。当前仓库没有独立的首页 HTTP 冒烟脚本，原有 48 项专项测试也不等同于下方路由矩阵已通过。仅修改本文件等文档不会命中该工作流的路径过滤，代码变化或手动触发时再查看对应结果。

在项目声明的 Node 22.23.4 / pnpm 10.6.1 环境中，从仓库根目录执行：

```sh
node --test tests/frontend/supdance-homepage-routing.test.cjs
pnpm exec tsc --project apps/frontend/tsconfig.json --noEmit
pnpm --dir apps/frontend run build
git diff --check
```

专项测试另外需要一次性隔离 Redis，使用已有 `SUPDANCE_TEST_REDIS_URL` 指向它后运行：

```sh
node --experimental-strip-types --test tests/supdance/*.test.mjs
```

生产构建使用前端包自身的 `pnpm run build`，保留 `prebuild` 生命周期与默认 bundler；不为首页验证改用曾失败的强制 `--webpack` 路径。已有 CI 会继续构建 backend/orchestrator；完整项目构建入口仍为根目录 `pnpm run build`。生成 Prisma Client 是类型/构建准备，不需要执行数据库迁移。

真实 HTTP 验证应启动实际 Next.js 服务，先禁止自动跟随重定向以观察响应，再检查最终页面。分别使用 SaaS 开启、仅独立首页开启、两个开关均关闭三组隔离配置，不用真实服务器密钥、付费请求或发布任务作为页面测试前提。

| 模式与请求 | 应核对的真实结果 |
| --- | --- |
| SaaS 开启、匿名 `GET /` | 200 首页内容，浏览器路径仍为 `/`；不返回到 `/home`、`/pricing` 或 `/auth` 的外部重定向 |
| SaaS 开启、匿名 `GET /?utm_source=preview` | 仍是首页；rewrite 保留原查询参数和语言请求头 |
| SaaS 关闭、`SUPDANCE_PUBLIC_SITE=true`、匿名 `GET /` | 200 首页内容，无登录重定向；未配置 Stripe 时也能展示，公开配置仍为不可购买 |
| 首页开启、匿名根请求带 `org`、`provider` 或 `returnUrl`（含空值） | 继续跳转原认证入口并保留参数，不被营销首页截断；普通 `utm_*` 参数仍显示首页 |
| 任意模式、匿名 `GET /home` | 200 产品首页；这是精确公开路径 |
| 任意模式、匿名 `GET /pricing?period=YEARLY` | 200，年付状态与四档实际年总额正确 |
| 任意模式、匿名 `GET /home/private`、`/pricing/private` | 不能因为首页公开而直接返回受保护页面；仍按既有规则要求登录 |
| SaaS 开启、匿名 `GET /billing?plan=TEAM&period=YEARLY` | 登录重定向包含经过白名单校验的套餐/周期；`returnUrl` 使用部署 `FRONTEND_URL` 的公开同源地址 |
| SaaS 开启、匿名 `GET /billing?plan=FREE&period=INVALID` | 非法套餐/周期被清理，不保留任意金额、套餐或外部跳转 |
| SaaS 与独立首页开关均关闭、匿名 `GET /` | 保留原自托管登录导航，不改写到首页 |
| 仅独立首页开启、匿名 `GET /billing?plan=TEAM&period=YEARLY` | 保留原自托管登录导航，不进入 SaaS 专属套餐回跳分支 |
| 已登录用户 `GET /` | 保留原工作台导航；合成 Cookie 仅能验证 proxy 分支，不能代替真实会话验收 |
| 配置缺失或零可连接渠道 | 首页和定价页的不可购买状态一致；不从首页绕过既有购买门禁 |
| `/home` 与 `/pricing` 的 HTML/RSC 响应 | 只含公开配置投影；以合成秘密标记检查不会出现 Stripe secret、社交 client secret、AI key 或完整环境变量 |

首页视觉与交互另外核对：导航/移动菜单、示例模式切换、日历示例、FAQ、键盘焦点与窄屏布局。示例必须标明用途；点击不得调用真实发布接口、连接账户或发起付款。历史定价页的静态预览不能代替新首页或实际 Next.js 路由验证。

## A. 预发布环境准备

- [ ] 全新 SQL-only Temporal 使用 `SKIP_ADD_CUSTOM_SEARCH_ATTRIBUTES=true` 跳过 auto-setup 自带的示例属性，为应用保留 Text 类型字段额度。确认默认命名空间中的 `organizationId` 与 `postId` 均为 Text。保留已有命名空间中这两个属性的类型和历史。

- [ ] 记录原部署 commit、镜像 digest、数据库版本、Temporal/Redis 配置与原有排期数量；确认能定位实际运行版本。
- [ ] 创建独立预发布域名、数据库、Redis/队列和对象存储前缀，避免测试 worker 消费生产任务。
- [ ] 使用独立测试用社交 app 或平台允许的测试配置；生产域名回调与预发布回调分别登记。
- [ ] 使用项目声明的 Node 22.23.4，在预发布运行 `node --experimental-strip-types --env-file=/secure/path/go.saas.env scripts/supdance-saas-doctor.mjs`（替换为实际受控环境文件）。报告 `mode=saas` 且 `configurationReady=true`；只输出字段问题，不打印秘密值。
- [ ] `SUPDANCE_SAAS_MODE=true`；先令 `SUPDANCE_MANAGED_PROVIDERS` 为空，证明默认没有新连接入口。
- [ ] 验证缺 Stripe key、test/live 混用、缺数据库/Redis 地址、无加密 provider、非 HTTPS 公共地址、缺源码/政策地址、非空 `NOT_SECURED` 会拒绝 SaaS 启动。
- [ ] 验证未设置或 `SUPDANCE_SAAS_MODE=false` 保持上游自托管服务策略，且不会被错误当作正式 SaaS 发行配置；独立首页默认关闭，显式开启时仅改变匿名根路径展示。
- [ ] `FRONTEND_URL`、公开 API 地址、反向代理、跨域/Cookie 与文件公网地址相互一致。密钥只注入受控服务器进程。
- [ ] `SUPDANCE_PRIVACY_URL`、`SUPDANCE_TERMS_URL` 对应由实际运营主体审核的正式页面，覆盖数据删除/撤权；`SUPDANCE_SOURCE_URL` 能定位部署提交，公开可访问。客服邮箱配置正确。
- [ ] 将 `SUPDANCE_TEST_REDIS_URL` 指向一次性隔离 Redis，再运行 `node --experimental-strip-types --test tests/supdance/*.test.mjs`，保留结果并确认没有跳过 Redis 项目。未设置此变量时 Redis 测试会明确跳过；不要连接生产 Redis。合成配置/Stripe 测试及 Redis 协议测试不证明平台授权、真实支付、数据库隔离或审核已通过。

## B. 公开首页、定价和购买流程

- [ ] 只发布产品页面时，沿用当前 SaaS 模式，仅设置可选 `SUPDANCE_PUBLIC_SITE=true`；不因页面部署关闭已有 SaaS 保护或替换原有密钥。已有 SaaS 模式无需该开关也会展示首页。
- [ ] 核对并沿用现有 `SUPDANCE_PUBLIC_ASSET_PREFIX`；按实际发布目录在构建阶段设置前缀，HTML 与 JS/CSS 使用同一版本。验证根路径 SVG／平台图标仍可访问，不将 `.next/` 服务端文件上传到公开目录。
- [ ] 本次只更新营销层，保留线上登录／登出、X／TikTok、日历和 Checkout 的并行改动；不能将 `main` 整包替换线上前后端当作页面发布。页脚源码链接不等同完整生产进程版本，核对实际镜像／目录并保留旧营销版本回退。
- [ ] 首页 `/home`、SaaS 匿名根路径 rewrite 与共享公开配置通过上方 HTTP 矩阵；首页可见不代表 SaaS 已部署上线或已可收费。
- [ ] 首页与定价页复用同一个公开配置模块，渠道/政策/客服/AI 能力状态一致；新增首页不要求新密钥，也不放宽现有必填配置。
- [ ] 首页日历/工作流标明示例且不执行真实操作；没有虚构客户、增长指标、连接器上架或平台审核完成声明。
- [ ] 核对四项参考站装饰 SVG 的来源与使用依据；保留根 `LICENSE`、字体 `OFL.txt`，两个公开页面的对应源码链接可访问。
- [ ] 未登录可访问 `/pricing`；月/年切换在桌面、手机和键盘操作下均正确，选中状态清晰。
- [ ] 月价分别为 `$29 / $39 / $49 / $99`；年一次扣款总额为 `$278 / $374 / $470 / $950`。折合月价不冒充实际每月扣款。
- [ ] 从 `/pricing` 进入 `/billing?plan=STANDARD&period=MONTHLY`，未登录时经 `/auth` 返回后套餐和周期仍正确；无效 URL 参数不能选出隐藏套餐、任意金额或未支持周期。
- [ ] 外部域名、协议相对地址和不安全协议的 `returnUrl` 被拒绝，登录不能成为开放重定向；恢复套餐选择不会自动扣款或自动订阅。
- [ ] CTA 不链接 Postiz 官方收款页；结账展示 SupDance 实际经营主体、正确商品/币种/周期，并指向本站成功/取消页。
- [ ] 未配置支付时用户得到明确不可购买状态，不能在前端显示假成功、开启所有权益或跳入已损坏 Checkout。
- [ ] 新组织没有订阅、可连接渠道为零时，购买 CTA 与直接调用两条 Checkout 接口均不能下单；测试空名单、凭证不完整、全部被 `HIDDEN_PROVIDERS` 隐藏三种情况。已有客户仍可查看/管理/取消订阅。
- [ ] 本地 FREE 但 Stripe 仍有欠费、暂停或付款未完成订阅时，两个入口都导向既有账单管理，不新建 Checkout；即使运营方暂时清空渠道，已有客户仍可处理账单。只接受官方 HTTPS 会话链接，错误或缺失地址显示联系运营方。
- [ ] 7 天试用只对 `allowTrial=true` 的组织生效；已用过试用/不符合资格用户的页面与 Checkout 一致。
- [ ] 前端功能比较中的 AI、分析、团队和 API 说明都有实际服务支持，不将配置数字等同已启用能力。
- [ ] 不宣传不受平台限制的无限发帖；对平台成本与实际服务额度有一致的用户可见说明。

## C. 两租户隔离与授权安全

准备 A、B 两个不同组织，至少各一个用户；另准备 A 的管理员和普通成员。使用自有测试资源，不访问未授权客户资源。

| 用例 | 操作 | 预期 |
| --- | --- | --- |
| 渠道隔离 | B 读取/修改/删除 A 的 integration ID | 被拒绝；响应和日志不泄露 token 或账号详情 |
| 素材隔离 | B 访问 A 的媒体/上传记录及私有下载 | 不越权；需要平台抓取的发布素材按已确定的公开/签名 URL 策略提供 |
| 任务隔离 | B 读取、取消、重试 A 的帖子、排期或队列任务 | 被拒绝且 A 的任务不改变 |
| 组织切换 | OAuth 发起于 A，回调时切到 B | 不能把 A 的授权错误写入 B |
| OAuth 绑定 | 篡改、过期、重放 state 或替换 provider | 拒绝回调，不创建连接 |
| 并发回调 | 用两个连接并发提交同一 state | 只有一次成功消费；错 provider 不消耗正确 state |
| 页面选择 | 用 OAuth 的 state 替换其他 integration ID，随后重复提交正确 ID | 仅允许完成该 OAuth 创建的 integration；成功后不可再次消费 |
| 管理员权限 | 普通成员调用订阅变更、门户、发票接口 | 符合组织权限；不能越级管理账单 |
| API key | A 的 API key 访问 B 的资源 | 被拒绝；API key 不绕过订阅与组织边界 |
| JWT 用途 | 登录、邀请、重置密码 token 调用 `/public/modify-subscription` | 不改变订阅限制、团队状态、渠道或排期 |

基线已经含对部分其他用途 JWT 的排除检查，不能仅凭历史安全公告断言该漏洞仍存在；同样不能仅凭看到检查就宣布全链路安全。回归依据：[GHSA-v4wr-4j8g-4hfj](https://github.com/gitroomhq/postiz-app/security/advisories/GHSA-v4wr-4j8g-4hfj)。

SaaS 新绑定仅适用于启用后发出的授权链接。部署前未完成的旧链接、已超时或已消费 state 的链接应重新发起；上线通知和客服处理应覆盖这种情况，不通过放宽校验兼容旧 state。

## D. 逐个平台开放

每个平台只在以下项目都具备证据后加入 `SUPDANCE_MANAGED_PROVIDERS`。运营方 app 密钥存在不是上线证明。

- [ ] 登记实际 SupDance app ID、运营主体、精确回调 URI、申请的最小 scopes、审核结果和配额；这里只记录非秘密标识。
- [ ] 用**不具备 app 开发者/管理员角色的普通测试用户**完成授权；用户不需要填写 developer key。
- [ ] 正确显示授权账号/页面，多个可选页面不被误绑定；不同用户授权不串号。
- [ ] 授权后创建一个经过授权的测试帖子，记录平台返回 ID 和可核查状态。仅平台收到了请求不等于发布成功。
- [ ] 完成定时发布、媒体发布与至少一次授权刷新；明确各平台不支持的媒体/分析能力。
- [ ] 断开账号与平台侧撤权后，现有任务停止或进入可解释的授权失效状态，不无限重试。
- [ ] 429、权限不足、媒体校验失败、超时、平台服务异常产生不同诊断；重试不重复发布。
- [ ] 平台配额与成本达到上限时阻止新任务或明确延后；不会悄悄换用户授权、换开发者应用来规避限制。

### 平台专属放行项

| 平台 | 需要的证据 |
| --- | --- |
| Meta | 所需权限的 Advanced Access/App Review；适用时企业与 Tech Provider verification；外部用户测试；Instagram 专业账号要求提示 |
| TikTok | Direct Post audit 与 `video.publish` 等实际权限；媒体域名验证；privacy options 来自 creator info；用户选择与明确发布同意；AI/商业内容声明正确 |
| YouTube | OAuth 生产状态与敏感 scopes 验证；长期 token 可刷新；共享 API 配额；Made for Kids/隐私设置正确。不要把已于 2026-11-02 取消的“未审核项目强制私密”当现行阻断 |
| X | 发文本、带 URL、媒体上传和分析分别核实；充值余额/实际价格/全局预算有记录；用户级发布额度落实 |
| Mastodon | 实际受支持实例与回调测试；若要新增任意实例，单独验收动态注册、SSRF、防串实例与后续发布，不把未注册的 custom provider 当现成功能 |

## E. 计费闭环

先用 Stripe 测试模式完成以下项目，不用真实用户卡测试。不因测试场景需要而自动开通付费服务或提交真实扣款。

- [ ] 八种套餐/周期组合的服务端 price 选择、金额、币种、quantity 和扣款频率均正确。
- [ ] `POST /billing/subscribe` 与 `/billing/embedded` 的资格、组织归属与试用结果一致。
- [ ] 完成试用开始、试用结束首扣、续费成功、付款失败、取消、取消后恢复；页面与服务端权益同步。
- [ ] 核对当前策略：仅 `active` / `trialing` 授予付费权益，`past_due` / `unpaid` / `paused` 立即降级，**没有付款失败宽限期**；确认账单提示、停用渠道和既有排期实际行为一致。
- [ ] 错误签名 webhook 不改变任何组织；原始 body 签名校验保留。
- [ ] 同一 webhook 重复投递、事件乱序和短暂网络失败不会重复发权益或错误降级；保存可追踪的处理结果。
- [ ] 在 Stripe 测试模式制造迟到的成功发票与已取消订阅，证明系统重新读取当前全部分页订阅，不因旧 payload 恢复套餐；未归属该 customer/不合法 metadata 不授予权益。
- [ ] 两实例同时处理同一 customer 时租约保证串行；租约被占用、丢失或权益写入失败返回失败让 Stripe 重投；恢复后重新核对成功。真实 Redis 单项通过不替代此 HTTP/数据库端到端测试。
- [ ] 多个有效 Stripe 订阅保留最早、取消较新者；测试实际取消和发票后果，不能将取消误当退款。已有 app-store/lifetime 权益不被覆盖。
- [ ] 在多标签页或不同套餐下，并行完成两份此前已经创建的未完成 Checkout；确定单个待付款会话的复用/失效策略与误付退款处理。本次门禁只阻止“Stripe 已存在未结束订阅时再创建 Checkout”，不声称彻底消除已有并行会话的重复收费风险。
- [ ] 同一订阅从欠费恢复后，用量周期沿用原始 Stripe 创建时间，不因本地权益记录重建获得重置额度；真实数据库和用量接口结果一致。
- [ ] 前端回到 success URL 但 webhook 未完成时不能仅凭 URL 发放付费权益。
- [ ] 取消续费后，已付周期内继续可用，到期按策略停止新发布并保留可查看数据，不默默删除客户素材。
- [ ] 降级超过渠道上限时，不误删账号或帖子；用户看到哪些渠道暂停以及恢复办法。
- [ ] Billing Portal 只能打开当前组织正确客户的会话；发票不能跨租户访问。
- [ ] 核实生产 Stripe 账户实际可收款、退款/发票主体和 webhook endpoint；这与代码是否已有 Stripe 适配器是两回事。

## F. token 加密、备份与恢复

镜像发布检查在隔离环境把带有测试账户、密文和未来排期的数据库归档恢复至独立数据库，再启动应用验证登录、工作区归属、渠道密文解密与待派发版本。恢复生产仍需核对备份时点、外部媒体、密钥与 Temporal。在 2026-12-04，生产应用数据库的完整逻辑归档在其 PostgreSQL 容器内成功生成并解码。本次生产检查将解码结果写到空设备，未传出客户数据。

- [ ] 测试环境验证新 access/refresh token 写库为 `enc:v1:` 密文，读取发布仍成功；测试脚本只报告布尔结果和计数。
- [ ] 确认 backend 与 orchestrator 使用相同 encryption provider/key；密钥缺失或错误时停止启动而非写回明文。
- [ ] 现存生产 token 是否已加密尚待核查。迁移前完成数据库、密钥、媒体配置备份与恢复演练。
- [ ] 多实例迁移时，在正式启用 `SUPDANCE_SAAS_MODE=true` 前先部署能解密密文的版本，以 `ENCRYPTION_READ_ONLY=true` 分阶段更新全部实例；再关闭 read-only 并启用 SaaS。
- [ ] 按上游说明运行 `encryptTokensWorkflow`，核对 `changed / failed`，处理失败项；这一步需要生产变更计划，未在本次执行。
- [ ] 确认日志、错误跟踪、前端 JSON、导出和队列历史不暴露 token；旧数据库备份按含秘密资料处理。
- [ ] 保管密钥副本；不随意更换 `ENCRYPTION_KEY`、KMS data key 或 JWT key。回滚镜像必须仍能读取已加密 token。

操作依据：<https://docs.postiz.com/self-host/configuration/token-encryption>。

## G. 分阶段上线

- [ ] 候选分支的 **Build Containers** 已通过隔离容器检查，并在构建摘要中提供 `ghcr.io/blacklake-go/go@sha256:…` 和仓库压缩层总大小。生产固定该 digest，使用 Compose 时设为 `POSTIZ_IMAGE`。切换前测量镜像存储所在分区的可用空间，计入拉取、解包、数据库备份和旧版本回滚空间。

1. **只审查与预览**：完成构建/静态检查、两套设备视口、月年切换、CTA 和不可用状态验证；不连接生产队列。
2. **预发布闭环**：完成 C、E、F；使用隔离环境和受控测试账号逐个平台完成 D。产生真实证据，不以 mock 结果代替。
3. **生产准备**：核实实际部署版本、备份恢复、正式支付状态、平台审核、域名与 policy URLs，确认剩余阻断清零。源码分支合并与生产发布按项目授权执行，页面完成本身不触发上线。
4. **有限试运行**：先开放一到两个已验收渠道与有限组织，监控授权失败率、发布成功/重复率、队列积压、webhook 延迟、每组织平台费用和存储增长。
5. **正式开放**：确认试运行证据后扩大渠道与名额。每个新增平台独立验收，不因另一个平台通过就全部开放。

本次渠道运营能力包含实例级新连接 allowlist 与零可连接渠道的新购买门禁；若需要灰度按组织开放、X 预算硬限制或管理员渠道运营页面，应先补实现与测试，不能把上述运营目标写成已交付能力。

### 持久化排期

- [ ] 备份并验证恢复后，使用最终候选镜像内的 schema 和现有 Prisma 发布命令。在预发布量测建索引的耗时与锁影响。API 与 worker 使用同一份 schema。
- [ ] 更新所有 API、主队列和渠道 worker 后，确认 Temporal 注册了 V116 和排期派发工作流。确认旧工作流的在途发布已处理，再设置 `SUPDANCE_DURABLE_SCHEDULING=true`，并让至少一个 API 实例运行 `RUN_CRON`。
- [ ] 用 PostgreSQL 和隔离 Temporal 验证启动响应丢失、同一排期重复派发、跨租户改期、取消、循环发布及未知回执。生产按实际渠道验收，注入的测试回执仅用于验证调度。
- [ ] 回退时，关闭开关可暂停登记全新的持久化排期。保留字段、V116 worker 和派发工作流直到已登记任务结清，期间继续处理已登记帖子的改期和取消。

### 2026-12-04 数据库兼容性预演

从生产 PostgreSQL 17.12 只读导出了 91 张表的结构，在本机独立数据库恢复。候选提交 `4261a709` 固定镜像 `sha256:3f44a21f1bcd6503c0d430b4714df46f65bbddf02862183236ff1da29d5f344d` 的 Prisma 6.5.0 差异只为 `Credits` 增加两个可空字段、为 `Post` 增加四个可空的 `dispatch*` 字段、`publishedAt` 和一个索引。用默认保护执行候选 schema 的 `db push` 成功，原有测试排期和积分记录保留，迁移后 diff 为空。

用生产回滚镜像 `v2.26.1-logout-cookie` 的实际 schema 生成旧版 Prisma Client，读取了迁移后的排期和积分，并更新旧字段。新排期版本字段保留。新版写入新字段后，旧镜像默认执行的 `db push` 会尝试删列，预演中被数据丢失保护拒绝。此证据覆盖结构及合成记录。生产数据备份恢复和整套镜像回退仍须在正式切换前演练。

## H. 回滚与故障处置

### 先控制副作用

1. 停止新购买入口与新连接入口，保留用户查看现有内容/账单的路径。移除 provider allowlist 仅阻止新连接，不能当作已停发。
2. 若发生重复发布、越权或异常消耗，暂停相关 worker/队列调度，记录任务状态；需要撤权时使用平台正式撤销机制。不要直接清空队列或删除用户数据。
3. 暂停新 Checkout 不等于取消已在 Stripe 建立的订阅；已存在的付款/webhook 仍要被接收、核对和补处理。

### 回退版本

- 使用此前记录的固定镜像、commit 与受控配置快照，验证它支持当前 schema、密文格式与收费权益策略。不要直接 `git pull` 或拉取浮动 latest。
- 如已写入新版排期或积分字段，回退保留现有 PostgreSQL 结构，并保留 Prisma 默认的数据丢失保护。启动 `v2.26.1-logout-cookie` 前使用受控启动命令，跳过该镜像默认的 `prisma-db-push`。
- 先暂停新的持久化排期并核对在途执行。V116 任务结清前，保留兼容的 worker 处理原有任务。恢复旧 worker 和流量前，复查任务、平台回执、计费记录及密文读取。
- 待 V116 任务结清后，预发布验证旧镜像使用 `nginx && (pm2 delete all || true) && pnpm run --parallel pm2 && pm2 logs` 启动。沿用原网络、环境、挂载和端口，先验证 API、worker 及匿名与登录路径，再恢复生产流量。
- **不能把 `SUPDANCE_SAAS_MODE=false` 当作生产安全降级**：它恢复上游自托管行为，可能使计费限制不再按 SaaS 策略校验。优先保留门禁并修复配置，或回到受控维护状态。
- 已加密 token 不能通过关闭加密配置“恢复”；保留原密钥并运行能解密的版本。必要时恢复已演练的数据库快照，先核对快照后新增的任务、付款和 token 变化，避免静默丢失。
- 备份恢复后逐项核对待发/已发任务与 Stripe 事件，用平台返回 ID 防止重复发帖，用支付事件/订阅 ID 防止重复发权益。

### 恢复服务的最低证据

- [ ] 故障原因和受影响组织/时间范围已确定，秘密值已从报告删除。
- [ ] 两租户隔离、一次授权刷新、一次受控发布、一次测试支付事件链通过。
- [ ] 待发任务与已发记录一致，付款与订阅权益一致，平台费用回到预期。
- [ ] 新生产 commit/digest、源码入口、回滚记录和本清单状态已更新。

## I. 证据记录模板

| 字段 | 填写内容 |
| --- | --- |
| 测试编号 | 例如 `OAUTH-TIKTOK-EXT-USER` |
| commit / 镜像 digest | 实际运行版本 |
| 环境与时间 | 预发布/生产；附时区 |
| 账号与组织 | 脱敏标识及权限角色 |
| 前置条件 | 平台 app 模式、测试/正式支付、必要配额 |
| 操作和预期 | 具体触发方式及应发生的状态变化 |
| 实际结果 | 通过/失败/阻断，不使用含糊的“应该可用” |
| 证据位置 | 脱敏日志、截图、平台 post ID、支付 event ID |
| 失败后续 | 负责方、修复 commit、重测范围 |

平台与许可证来源见 [设计文档的证据列表](./saas-design.md#7-证据与资料)，均按 2026-12-03 核对结果编写；上线当天应再次确认已影响实际接入的政策与价格。
