---
name: "客户经营与项目工作台"
description: "沿用宿主主题与 SDK 控件的客户和项目经营界面"
colors:
  primary: "var(--primary)"
  primary-foreground: "var(--primary-foreground)"
  background: "var(--background)"
  foreground: "var(--foreground)"
  card: "var(--card)"
  popover: "var(--popover)"
  secondary: "var(--secondary)"
  muted: "var(--muted)"
  muted-foreground: "var(--muted-foreground)"
  accent: "var(--accent)"
  accent-foreground: "var(--accent-foreground)"
  border: "var(--border)"
  input: "var(--input)"
  ring: "var(--ring)"
  destructive: "var(--destructive)"
  error: "var(--error)"
  success: "var(--success)"
  popover-foreground: "var(--popover-foreground)"
typography:
  headline:
    fontFamily: "var(--font-sans)"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.4
  headline-mobile:
    fontFamily: "var(--font-sans)"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.4
  metric:
    fontFamily: "var(--font-sans)"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.4
  metric-wide:
    fontFamily: "var(--font-sans)"
    fontSize: "25px"
    fontWeight: 600
    lineHeight: 1.4
  section:
    fontFamily: "var(--font-sans)"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.5
  item-title:
    fontFamily: "var(--font-sans)"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.6
  body:
    fontFamily: "var(--font-sans)"
    fontSize: "14px"
    lineHeight: 1.65
  original:
    fontFamily: "var(--font-sans)"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.9
  original-compact:
    fontFamily: "var(--font-sans)"
    fontSize: "15px"
    lineHeight: 1.85
  metric:
    fontFamily: "var(--font-sans)"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontFamily: "var(--font-sans)"
    fontSize: "13px"
    lineHeight: 1.7
  button:
    fontFamily: "var(--font-sans)"
    fontSize: "14px"
    lineHeight: 1.6
  directory-title:
    fontFamily: "var(--font-sans)"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.4
  project-title-compact:
    fontFamily: "var(--font-sans)"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.4
  source-title-mobile:
    fontFamily: "var(--font-sans)"
    fontSize: "22px"
    lineHeight: 1.5
  ai-analysis-title:
    fontFamily: "var(--font-sans)"
    fontSize: "17px"
    lineHeight: 1.6
  finance-total:
    fontFamily: "var(--font-sans)"
    fontSize: "21px"
    fontWeight: 500
  contract-total:
    fontFamily: "var(--font-sans)"
    fontSize: "20px"
    fontWeight: 500
  workspace-name:
    fontFamily: "var(--font-sans)"
    fontSize: "16px"
    fontWeight: 600
rounded:
  host: "var(--radius)"
  md: "calc(var(--radius) - 2px)"
spacing:
  small: "8px"
  medium: "12px"
  large: "20px"
  panel: "22px"
  section: "24px"
  page: "28px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.button}"
    rounded: "{rounded.host}"
    padding: "7px 12px"
  button-outline:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.foreground}"
    typography: "{typography.button}"
    rounded: "{rounded.host}"
    padding: "7px 12px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "color-mix(in srgb,var(--primary) 72%,var(--foreground))"
    typography: "{typography.button}"
    rounded: "{rounded.host}"
    padding: "7px 12px"
  navigation-selected:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    typography: "{typography.button}"
    padding: "16px 0"
  panel:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    padding: "18px 0 0"
  metric-cell:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    typography: "{typography.metric}"
    padding: "0 18px"
  sdk-input:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "4px 12px"
---
# Design System: 客户经营与项目工作台

## Overview

**Creative North Star: "有据可循的经营案头"**

以 Operate / Read 为方向，继承 Savior 宿主主题与 SDK 控件。用户已确认 A 横向页签：入口在单行页头可见，App 内部不设第二侧栏。经营数字、真实进度与原始依据占据主要空间，采用平整分区、统计带与轻分隔线。

**Key Characteristics:**

- 页面标题 22px、分区 18px、正文与表格 14px、长原文 15至16px、辅助 13px；保持主要金额、风险与动作常驻。
- 客户毛利使用共同零轴和正负数值；客户资金与项目入账口径分别表达。
- 次要口径使用 Hint，多字段信息使用 EntityPreview；摘要与详情主动作独立。
- 主题、字体和圆角绑定宿主变量；不新增字体资产或 SDK 协议。

规范取自 `src/app/workbench-ui.tsx/css`、`pages/customer-operations/OperatingWorkbench.tsx` / `operating-workbench.css` 与 `pages/project-workbench/project-refinement.css` 及对应组件。页面范围分别见 [客户经营界面](operating-workbench-surface-brief.md) 和 [项目工作台界面](project-workbench-surface-brief.md)，业务合同见 [PRODUCT.md](PRODUCT.md)。legacy Director 显式深链不定义当前默认界面。

本轮证据位于仓库根 `.artifacts/qiqi-workbench-craft-20261019/`：`review-packet.md` 列出正式截图，`source-provenance.json` 与 `app/` 标识隔离候选，`verification.md` 记录版本与验证范围。截图属于不同版本；已知限制以该报告为准，不将旧 V112 评审或原型当作本轮交付证据。

## Colors

颜色规范使用 frontmatter 中的宿主 CSS 变量，随浅色和深色主题替换。原 Savior 浅色 HSL 仅是旧取样，不再作为独立运行时调色板。

### Primary

- 陶土操作色 `primary` 用于实心动作和进度；链接使用 `color-mix(in srgb,var(--primary) 72%,var(--foreground))`，保持正文上的辨识度。

### Neutral

- `background` 承载平整页面，`card` 承载表头、轨道与局部空态；`popover` 承载临时摘要和提示。
- `foreground` 承载正文与选中页签，`muted-foreground` 承载日期、单位、来源；`border` 承载细分隔线，`input` 与 `ring` 延续宿主字段和焦点。
- 正负毛利条分别使用 `success` 60% / `destructive` 65% 与 foreground 混合；负数保留负号。金额、逾期与错误不能只由颜色表达。

**The 宿主色彩 Rule.** 页面使用宿主 token 或已实现的 token 混合式，不能将截图颜色固化到界面。

## Typography

**Body Font:** 所有角色继承 `var(--font-sans)`；无独立展示字体。frontmatter 是角色的机器可读规范，具体断点与组件限定见下文。

### Hierarchy

- **Headline**：24px / 600 / 1.4；客户手机标题 23px，项目详情窄容器或手机为 21px，目录为 22px（手机 21px），来源手机标题 22px。
- **Metric**：26px / 600 / 1.4；经营容器至少 1120px、八列统计带时为 25px。金额使用等宽数字，单位和标签 14px。
- **Section / Item Title**：18px 分区、16px 条目。AI 分析小标题限定为 17px，项目财务汇总 21px、客户合同资金 20px；这些是有限组件角色，不扩为正文层级。
- **Body / Original**：正文、表格与主要动作沿用宿主14px；客户正文行高 1.6–1.8、项目基础 1.65；依据原文 16px / 1.9，汇报成果原文预览 16px / 1.85，行长约 72–75ch。AI 自定义来源和结果保持其现有 15px 阅读角色。
- **Caption**：日期、编号和辅助口径以13px为主，表头、进度、需要持续阅读的说明保持14px；紧凑年标签可沿用宿主12px。旧项目AI样式中的11px声明为被后续规则覆盖的历史残留，不作为新增字号。

**The 角色字号 Rule.** 字号与宿主对应角色协调，不能统一放大或缩小；长原文独立保持阅读字号，压缩空间优先减少重复、padding和无效段落。SDK 宿主 Conversation、输入与设置控件有自身字号边界，本轮仅调整 App 自定义标题、引用和结果，不能宣称修改宿主对话。

## Layout

客户页头为约 60px 单行：工作台名、横向三页签、轻量操作；手机约 56px、隐藏工作台名，页签可横滚。内容最大宽 1800px，桌面内边距 24px 28px 40px，手机 20px 16px 32px。经营容器至少 1120px 时指标八列，其余常规四列，手机两列；分区以24–28px间距组织，必要边界靠近内容，不在每个标题上方重复划线。

客户Widgets统一通栏：毛利使用共同零轴图，交付与关注使用轻列表，经营表现使用唯一明细表；不把所有区块表格化。表格仅局部滚动；客户表手机最小宽 780px，首列固定保留身份，不删财务字段。

项目目录保留固定身份列、连续甘特轴与计划总览；单项目详情为连续阅读页，任务、收支及全部汇报成果按需展开，阅读顺序与范围见[项目工作台界面](project-workbench-surface-brief.md)。详情桌面两侧 App 内边距 28px；视口不超过 767px 时，末尾样式将 App 水平内边距设为 0，外侧留白由宿主承载，不叠加 16px。容器不超过 800px 时进度与阶段信息重排，不超过 600px 时金额与阶段路径转为纵向阅读；明细表保持局部横滚及身份首列。AI 面板沿用既有可调宽宿主会话布局。

## Elevation & Depth

持久业务区块平整，依靠留白与细边界分层，不给每节套圆角卡。临时 EntityPreview / Hint、项目资料与视图选择浮层使用 `var(--shadow-md)`；SDK Input 保留宿主 `shadow-xs`。浮层 opacity 过渡为 .12s ease-out，减少动态偏好关闭过渡。

**The 平面分层 Rule.** 持久内容平整，暂态信息浮起；不以卡套卡制造层级。

## Shapes

按钮、暂态摘要、局部空态和输入继承宿主 radius；横向页签直角、底部 2px 选中线。统计带使用直分隔线，没有逐指标外框。进度轨道与零轴比较保持水平、等宽数字对齐。

## Components

### Buttons

基础动作复用现有 `native-ui.tsx` / SDK 适配，当前工作台主要动作 15px，辅助动作14px。hover 使用宿主 accent 或文字强调，focus-visible 使用 2px ring、3px偏移。详情动作、主要风险与金额不能只在悬停时出现。

### Cards / Containers

经营分区透明背景、顶部细线、18px起始留白；统计带共用上下边界和内部分隔线。空数据收紧显示，未知金额为「—」；读取失败与零记录分别表达。

### Inputs / Fields

工作台搜索使用App自有WorkbenchSearch，通过公开NativeDOM渲染由浏览器维护草稿的非受控defaultValue输入，避免Worker回显覆盖组合文本；外部重置仍可生效。设置与其他控件继续复用SDK Button、Banner、Stack、Typography；SDK及host未修改，页面CSS不覆盖宿主内部密度或错误流程。侧车静态输入片段只展示既有外观，不作为WorkbenchSearch输入行为的验证证据。

### Navigation

客户工作台三项横向入口为经营总览、客户经营明细、项目经营，选中项为 foreground、600字重与底线，手机可横滚。单项目详情取消四页签，采用全页一致的阶段选择与明细展开入口；旧 tab 深链展开对应明细，首次展开挂载、收起保留实例与筛选。下钻与来源页保留返回及实体上下文。

### Hint / EntityPreview

Hint 解释口径，EntityPreview 展示客户、项目、阶段、任务与引用的多字段摘要。支持 hover、focus、点按固定与 Esc 关闭；名称点击直接进入详情，卡片另有明确详情动作。桌面优先 CSS anchor 并提供默认定位；手机跟随 `anchor(bottom)` 且左右收在内容宽度内。宿主 NativeDOM 的 `contain: layout paint style` 影响 fixed 包含块，不能使用整页底部定位冒充视口底部。

关键金额、币种、风险、进度、商机阶段与主动作常驻；客户明细集中标「金额：万元 · 当前币种」，全部商机集中标「预计金额 · 万元」，不把量纲藏进提示。项目键盘入口沿用 App 既有稳定事件适配，不改变 SDK 协议。

## Do's and Don'ts

### Do:

- **Do** 用宿主变量与公开 SDK 控件，保持浅深色兼容。
- **Do** 让财务单位、正负数、真实进度、风险与主动作可直接扫读。
- **Do** 复核 1440px 与390px 的横向页签、摘要边缘、局部表格滚动、Esc和返回。
- **Do** 保留空记录、不可读、未知与错误的区别，按实际版本标识证据。

### Don't:

- **Don't** 恢复第二侧栏、13/12/11px经营正文体系或每节卡套卡。
- **Don't** 从原型恢复合成金额、旧利润计算或阶段比例进度。
- **Don't** 将重要金额、风险、单位和主动作只放进 tooltip。
- **Don't** 通过隐藏错误、修改 SDK 或静态片段替换真实交互达成交付。

## 2026年10月20日全页体验精修

用户最终取消渐变，所有页面保留宿主纯色背景。日常正文、动作和App内SDK表格以14px对齐产品；辅助日期和编码13px，原文和分析正文15至16px。表格通过App作用域的padding和列最小宽度改善密度，未改变SDK默认值或props。

单项目详情优先呈现经营结果，进度和项目计划日期作为补充读数；当前阶段只在交付路径中集中表达。阶段的ERP当前标识与用户筛选选中分别展示，未关联范围不冒充当前阶段。任务、收支、汇报的明细标题整行可点击，保留清楚的标题、数量、展开动作和键盘状态；收起不清除原筛选与已读数据。

客户明细的排序、进度和资金口径合并到标题Hint，单位常驻；项目入账说明与当前范围分层。客户及项目完整列表超过6项使用原虚拟滚动，少量筛选结果及展开子表自然高度。项目任务同样保留既有长短表模式。

单项目保持连续阅读页；折叠明细头使用轻背景，减少重复内标题和标题上方横线。项目阶段的当前与选择状态、原计划/实际、投入与成果语义不变。真实按钮透传aria-expanded、aria-controls和aria-pressed，原回调和懒加载状态不变。

问智客结果、依据和资料选择遵循同一文字层次，保留原范围、原始时间、历史回放、停止和工具执行边界。当前代码的实现与验证范围见openspec/changes/qiqi-workbench-experience-refinement；不能把本地结果组件截图扩大为新的生产AI运行验证。
