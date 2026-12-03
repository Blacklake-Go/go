# SupDance GO 首页与订阅页整合 — Design QA

日期：2026-12-03。范围：按用户指定的 Postiz 首页结构制作 SupDance GO 中文营销首页，与既有订阅页面、登录入口、服务端公开配置合并。

## 结论

**final result: passed**

本次通过指页面设计、响应式交互和所列路由检查。没有把 UI 示例当成真实账号连接、发布、Stripe 交易或生产部署验收。完整生产构建以本次提交对应的 CI 为准。

## 视觉目标与证据

来源：https://postiz.com/。在云浏览器直接观察并捕获首屏、产品展示、适用人群、自动化、功能、渠道、FAQ 展开与页脚。

参考截图目录：`/workspace/shared/supdance-home/`。

| 用途 | source visual truth path | implementation screenshot path |
| --- | --- | --- |
| 首屏整体 | `reference-home-top.jpg` | `supdance-go-home-desktop.jpg` |
| 功能区 | `reference-home-features.jpg` | `implementation-home-features-final.jpg` |
| FAQ | `reference-home-faq-open.jpg` | `implementation-mobile-faq-final.jpg`、`implementation-home-faq.jpg`（桌面修正前） |
| 全页面顺序与页脚 | `reference-home-footer.jpg` 及各区块截图 | `supdance-go-home-full.jpg`、`implementation-home-footer-final.jpg` |
| 手机交互 | 无可用原站手机捕获，见限制 | `supdance-go-home-mobile.jpg`、`supdance-go-home-mobile-calendar.jpg`、`supdance-go-home-mobile-faq.jpg` |

首屏全视图对比在同一图像中完成：`comparison-home-top-v1.jpg` → `comparison-home-top-final.jpg`。功能区同图对比：`comparison-home-features-final.jpg`。以实测首屏、功能区、FAQ 和日历局部补充完整页面检查，没有仅凭代码或文件路径做视觉结论。

以上文件均位于 `/workspace/shared/supdance-home/`；它们是本次工作区捕获证据，不是应用运行依赖。交付的 HTML 直接打包实际仓库组件，字体与静态素材内嵌；路由只在离线预览中适配为页内切换，生产应用仍使用真实 Next 路径。

### 视口与状态

- 桌面浏览器 viewport：1363 × 936 CSS px；截图输出为 1348 × 926 px；参考与实现采用相同捕获方式和输出尺寸，未另行缩放。工具报告视口与图像边界的差异不作为页面布局缺陷。
- 手机：390 × 844 CSS px 的真实 iframe viewport。浏览器全视口捕获后，裁出 iframe 本身；导出图为 390 × 844 px，1:1，没有设备外框。浏览器滚动条占 15px，实测文档 clientWidth/scrollWidth 都为 375px。
- 窄屏：320 × 844 iframe，文档 clientWidth/scrollWidth 都为 305px。
- 平板：768 × 900 iframe，文档 clientWidth/scrollWidth 都为 753px。
- 默认展示使用空渠道、购买未开放、AI 未配置状态；另用明确的合成公开配置检查 14 个渠道和 AI 文案能力状态。合成状态不是正式服务开放的证明。
- 原站禁止在窄屏 iframe 中加载，当前浏览器 API 不提供视口重设。因此未宣称完成原站手机像素级复刻；手机检查是本实现的可用性、宽度和交互验证。

## 五项视觉表面

| 表面 | 检查与结果 |
| --- | --- |
| 字体与排版 | 英文与数字复用仓库的 Plus Jakarta Sans，保留 OFL。中文使用系统无衬线回退。桌面主标题实测 800 / 71.56px / 85.87px，保留参考的两行大标题；中文长度与品牌信息作有意改写。手机正文和标题按不同层级排版，FAQ 最终问句15px、答案14px / 26.6px。 |
| 空间与布局 | 保留深色长页、大标题、白色圆角 CTA、渐变展示框、双色功能区、渠道矩阵、FAQ、末尾 CTA 和多栏页脚。首页完整内容约9,000px；删除原站长篇连接器宣传及证言后，比原站约17,000px更短属于内容范围变化。首页、定价页共享88px桌面头部及响应式页脚。 |
| 颜色与状态 | 背景 #0e0e0e、白色标题与CTA、灰色正文；紫/蓝/粉渐变与深色示例面板。焦点有可见紫色描边，按钮有选中状态；配置未齐时购买入口保持关闭。 |
| 素材与图标 | 复用实际平台图标和 SupDance 标识；四个装饰SVG来自指定参考站，来源记录在 SaaS 设计文档。没有用自绘SVG替换这些参考装饰。上游客户、奖项和官方连接器身份不移植；核心演示有意采用可操作的本地日历/工作流/文案示例，并明确标注示例。 |
| 文案与产品事实 | 自有中文文案说明统一维护开发者应用、用户分别授权账号、按配置开放渠道。没有伪造评价、增长数字或无限API承诺。团队、RSS、试用、年付及取消说明与当前套餐一致；MCP/API与内置AI分开描述。 |

## 对比与修复历史

### 第一轮：blocked

1. **[P2] 手机日历卡片过窄。** 五列挤在375px文档宽度内，辅助字小；放大后110px轨道仍导致 `SOMETHING` 溢出。证据：`implementation-mobile-calendar-v2.jpg`。修复：日历内部五列最小144px、局部横向滚动、保留固定宽度的外容器，并增加滑动提示；不让文档整体横向滚动。
2. **[P2] 长页缺持续导航。** 功能区和FAQ的修正前捕获中顶栏已离开视口。修复：共享header使用 `position: sticky; top:0; z-index:50`，保留深色背景；手机菜单独立限制高度并可滚动。
3. **[P2] FAQ装饰比例失真。** 原SVG为228×62，初版框258×28加 `object-fit:contain` 让实际笔画过小。修复：使用真实宽高、CSS `height:auto`；功能标题单独复用原站蓝色下划线素材。
4. **[P2] 手机FAQ信息字号过小。** 初版问句12px、答案11px。修复：问句15px、正文14px、行高1.9；展开后检查长答案与文档宽度。

### 修正后：passed

- 日历：`supdance-go-home-mobile-calendar.jpg` 展示完整可读卡片；选中YouTube卡片后详情一致，局部滚动可触达其余日期，文档375/375px。
- 固定导航：`implementation-home-features-final.jpg`、`implementation-mobile-faq-final.jpg`；实际滚动时header top=0，锚点仍留110px顶部空间。
- 下划线与FAQ：`supdance-go-home-mobile-faq.jpg`；装饰恢复正确比例，答案实测14px / 26.6px，展开后无页面横向溢出。
- 首屏最终同图比较：`comparison-home-top-final.jpg`；功能区最终同图比较：`comparison-home-features-final.jpg`。保留的差异属于上述品牌、语言、实际能力及演示范围调整，无未处理P0/P1/P2。

## 交互验证

- 桌面切换“可视化排程 / 内容工作流”；工作流三步切换后显示对应说明。
- 日历选择卡片、查看关联文案、下一周/上一周、边界按钮禁用。
- 文案示例切换 Instagram / LinkedIn；展示内容和选中状态同步。
- FAQ 展开/收起；手机展开长答案可阅读，顶栏保留。
- 手机菜单打开、Escape关闭、焦点返回、点击“订阅方案”后菜单关闭并进入对应页面。
- 首页与订阅页双向导航，跨页功能锚点，以及离线预览的页内渠道锚点。
- 年付切换同时更新套餐卡片与功能比较控件；实际年总额278/374/470/950美元与折合月价一致。
- 未配置渠道的空态、合成14渠道矩阵、AI未配置/已配置分支；都不发起真实发布或支付。
- 浏览器日志检查未发现应用页面脚本错误。捕获到浏览器扩展自身的metadata错误，URL为 `chrome-extension://...`，与应用页面分开记录。

## 实现验证与边界

- 12组聚焦proxy/公开配置/服务端页面检查通过，覆盖精确公开路径、认证信号、语言/参数与字段白名单。
- 8组共享shell DOM行为检查通过，包含菜单、回焦、链接与URL安全。
- 实际Next dev服务23项HTTP检查通过：SaaS开14项、关9项，覆盖首页渲染、根路径rewrite、公开资源、订阅周期、登录回跳和保护边界。
- 覆盖8个根文件与依赖的局部TypeScript最终exit0。发现的18个深层图标导入缺声明问题已改成包提供类型的命名导出，没有放宽类型检查。
- 本地Turbopack生产构建完成编译后，在完整TypeScript阶段被环境终止，exit137；不把这次尝试报告为生产构建成功。最终远程CI结果记录在PR。
- 未执行服务器部署、真实客户登录、平台审批、OAuth发布、Stripe交易或数据库迁移。

## 后续润色

- 原站手机视觉目标未能捕获，可在获得真实手机截图后继续核对细节。
- 可用自己的真实演示视频和客户案例替换现有明确标注的交互示例；当前没有虚构这些素材。
