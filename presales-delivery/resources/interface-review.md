# 售前交付 App 界面记录

当前界面已改为持续会话与成果协作，见 [已确认交互设计](workspace-redesign.md) 和 [本轮验收](../workspace-collaboration-verification.md)。以下保留初始界面与历史验证，不能作为当前导航结构。

记录范围：本次 `presales-delivery-app-foundation` 的 App 自有界面与两项局部修正。依据为现有源码、六张原始 JPEG、操作记录及 [App 验证记录](../verification.md)；本次文档整理未重新启动浏览器或执行产品验收。

这是既有 Savior 系统的扩展，视觉权威继续来自 [Savior 主题](../../../front/packages/theme/themes/savior.css)。本记录不建立新的视觉世界，不创建根 `DESIGN.md` 或 `.impeccable/design.json`。根 `PRODUCT.md` 仍描述数字员工旧探索，属于既有上下文漂移，本次保留；本 App 的业务范围以 [README](../README.md) 和当前实现为准。

## 业务与界面范围

服务销售、售前与实施顾问，将已有资料接续为方案、准确交接和可核对的交付结果。首个业务包是企企服务业 AI·ERP 的 IT 服务项目经营；资料不足部分明确标记模拟。页面沿用 CRM 客户与商机，正式业务确认由操作者明确完成。

App 内保留“我的工作 / 企业资料”，商机详情使用“概览 / 售前工作 / 实施交付 / 资料与产物”四个入口。宿主负责外层 App 导航；截图顶部“本地交互预览 / 演练成员”属于本地预览宿主。当前界面不承载 ERP 配置、建账、导入或通用项目管理。

三个阶段准备动作分别为“准备客户方案”“准备实施”“整理验收与移交”。展开后可选择结构化工作稿、请 AI 起草和取回 AI 候选；候选先核对、编辑，再明确采用。材料生成、成交冻结、实施接收、客户验收和服务接收保持独立操作。概览使用销售、交付、待确认范围和成交金额的轻量摘要，阶段完成后提供材料回查入口。

## 视觉合同

依据：[workspace.css](../src/app/workspace.css)、[Workbench.tsx](../src/app/Workbench.tsx)、[components.tsx](../src/app/components.tsx)。

| 项目 | 已实现的表达 |
| --- | --- |
| 色彩 | 页面使用 `--background / --foreground`；准备区、模拟提示和普通反馈使用 `--muted`；辅助文字使用 `--muted-foreground`；分隔使用 `--border`；错误强调使用 `--destructive`。控件悬停与选中使用 `--accent`，焦点使用 `--ring`。 |
| 字体 | 继承 `--font-sans`，Savior 当前为 Outfit、PingFang SC、Microsoft YaHei、sans-serif。正文 14px / 1.65；App 标题 22px、商机标题 21px、候选标题 18px、分区标题 17px；字段标签 13px、页脚及折叠辅助信息 12px。正文阅读区最长 76ch，材料正文行高 1.85。 |
| 布局 | 内容最大宽度 1320px，宽容器内边距为 24px 30px 36px；分区依靠标题、留白和细分隔线组织，摘要默认双列。编辑区最大宽度 850px，报价字段默认三列。 |
| 层次与形状 | 准备区用浅层底色，候选区用边框；App 自有样式未使用阴影。按钮、输入和强调容器继承 `--radius`，Savior 当前为 0.5rem；详情页签使用平直下划线标记当前项。 |
| 控件状态 | 普通按钮最小高 38px，输入最小高 40px；禁用态降低不透明度并阻止操作。键盘焦点为 2px `--ring` 外框、偏移 3px；按钮背景过渡 160ms，减少动态效果偏好下取消过渡。 |

主按钮在此 App 内由现有 token 派生：默认背景 `color-mix(in srgb, var(--primary) 85%, var(--foreground))`，悬停为 78%，文字使用 `--primary-foreground`。这项局部适配未改动共享主题 token。

| 模式 | 默认 / 悬停文字对比度 | 证据边界 |
| --- | --- | --- |
| 浅色 | 4.57 / 4.93 | 既有浏览器浅色计算样式与 token 计算记录；本次按源码 token 复算一致。 |
| 深色 | 6.92 / 7.45 | 按当前 Savior 深色 token 与相同混色比例计算；未做深色浏览器实测。 |

数值来自 [fix-verification.json](../../../.impeccable/review/presales-delivery-app-foundation/fix-verification.json)，仅说明该主按钮文字与背景的对比度。

## 交互与 NativeDOM 边界

依据：[controls.tsx](../src/app/controls.tsx)、[components.tsx](../src/app/components.tsx)、[Workbench.tsx](../src/app/Workbench.tsx)、[useDelivery.ts](../src/app/useDelivery.ts)。

- 同一商机的四个详情页签使用 `hidden` 切换，保留已挂载表单状态。既有操作证据确认未保存报价名称、资料名称与正文、900 字调研回答在页签往返后仍保留。
- 切换商机时清理业务、候选与待重试状态，表单随原业务卸载；另一商机的资料名称为空，不带入旧稿。该合同仅覆盖同商机详情页签，未保存稿没有浏览器刷新、离开 App 或更换商机后的长期恢复承诺；正式内容需明确保存。
- NativeDOM 输入事件快照上限为 4096 字符。长文按每段最多 3000 个 JavaScript 字符单元编辑，分段避免切断 UTF-16 代理对；修改一段后合并全部段落，保留未编辑尾部。追加段落按钮开放至六段。真实 Guest 测试已覆盖超过 4096 字的候选首段修改后尾部仍保留。
- `useEvent` 保持同一控件的回调身份，执行时读取最新闭包。会移除触发控件的纯本地视图切换使用 `retire`，先结束宿主回调再更新视图；延迟中不调用 RPC。该处理位于 App 自有适配层。
- 通过 SDK `Conversation.Root` 绑定本 App 专用 Agent、商机和准备阶段；建议工具成功后自动取回候选，保留“取回 AI 候选”作为恢复入口。候选显示依据版本、来源和未采用状态；业务版本改变时禁止采用并保留当前输入。保存成功反馈来自正式保存链路完成，失败可重试原保存。

草稿操作证据见 [draft-retention.json](../../../.impeccable/review/presales-delivery-app-foundation/draft-retention.json)。

## 响应式与截图证据

`NativeDOM` 根采用容器查询，适配取决于实际内容容器宽度。宽度不大于 760px 时，页头与横向操作改为纵向，准备主按钮铺满可用宽度，报价字段改单列；不大于 380px 时，事实摘要改单列，状态摘要纵向排列，详情页签使用 13px 文字并保留横向滚动能力。窄容器内边距依次为 18px 和 14px。

以下为修正后原始 JPEG，截图状态是第 17 版模拟业务、服务移交已完成。它们支持对应界面状态的布局复核，不覆盖所有表单、权限或失败状态。

| 证据 | CSS 容器 / 视口 | 已呈现内容 |
| --- | --- | --- |
| [desktop-overview.jpg](../../../.impeccable/review/presales-delivery-app-foundation/desktop-overview.jpg) | 1440 × 1000 | 概览、轻量摘要与已保存材料入口 |
| [desktop-delivery.jpg](../../../.impeccable/review/presales-delivery-app-foundation/desktop-delivery.jpg) | 1440 × 1000 | 准确交接包、实施结果与验收接收 |
| [mobile-overview.jpg](../../../.impeccable/review/presales-delivery-app-foundation/mobile-overview.jpg) | 390 × 844 | 窄屏概览、纵向操作与双列事实 |
| [mobile-delivery.jpg](../../../.impeccable/review/presales-delivery-app-foundation/mobile-delivery.jpg) | 390 × 844 | 窄屏实施交付与材料折叠项 |
| [mobile-320-overview.jpg](../../../.impeccable/review/presales-delivery-app-foundation/mobile-320-overview.jpg) | 320 × 800 | 单列事实与纵向状态摘要 |
| [panel-overview.jpg](../../../.impeccable/review/presales-delivery-app-foundation/panel-overview.jpg) | 实际右侧面板 606 × 724 | 按面板容器触发窄屏布局 |

视口记录见 [capture-context.json](../../../.impeccable/review/presales-delivery-app-foundation/capture-context.json)，实际面板几何见 `fix-verification.json`。捕获记录说明每次先重置视口，图像为未合成、未编辑的原始 JPEG。`detector.json` 为 `[]`，该文件没有检测条目；不能据此推断全产品无缺陷。

## 审查结论与剩余复核

既有独立 finish reviewer 将“同商机草稿保留”和“主按钮对比度”两项修正判为 `resolved`，最终 disposition 为 `ship`。此结论仅覆盖这两项本地修正；未加载 shipped persona，采用 fresh-context 等价审查。本次 documenter 记录其范围，不扩大为全产品或生产可用性通过。

当前预览确实运行 Toolchain Client/Server Bundle、Guest Worker 与 NativeDOMAdapter；当前成员、公开 API、COS 与配置存储使用本地替身。上述截图为历史本地验证；另已完成单成员真实安装和模型演练。详细边界见 [README](../README.md#测试安装与剩余验证项)、[verification.md](../verification.md) 和 [真实验收记录](../real-environment-verification.md)。

| 后续可能出错点 | 对应复核方式 |
| --- | --- |
| 详情组件改为条件卸载后丢草稿，或换商机串稿 | 在同一商机填写未保存报价、资料和长调研，逐一切四页签回查；再换商机确认空白起稿。 |
| 长文只回传首段或回调失效 | 复用真实 Guest 长文编辑用例，修改超过 4096 字材料首段后回读尾部；复核移除控件的本地动作不报过期回调。 |
| 深色实际渲染或其他主题偏离计算 | 在真实宿主切换深色，读取默认、悬停、焦点与禁用计算样式并检查文字；当前仅有 Savior 深色主按钮的计算证据。 |
| 宿主面板宽度变化导致布局不可用 | 复核 1440、390、320 CSS 像素与实际右侧面板，检查页签可达、正文换行和操作触点。 |
| 替身通过但真实授权、文件或模型路径失败 | 完成 README 列明的真实安装、成员协作、Runner/CRM/COS、撤权与模型评估门禁后另行记录。 |

本记录只描述 App 已实现的界面合同；共享主题、Harness、SDK 与根产品文档保持既有内容。

## 真实测试界面补充（2026-10-25）

「软件项目顾问」已在「智客-2026用户大会」显示真实宿主导航和主题。新增保存/读取中的文字状态反馈；模型候选自动回取后仍须编辑、采用。最终刷新回读第25版，已移交服务，8份材料与准确成交引用保持。

证据：[完整链路总览](../../../.artifacts/presales-delivery-real/closed-loop-overview.jpg)、[接手简报](../../../.artifacts/presales-delivery-real/handover-brief.jpg)。总览截图已实际查看，名称、工作空间、保存版号、模拟性质、销售/交付状态与资料入口可辨；不将这张图外推为真实环境全端/深色视觉认证。
