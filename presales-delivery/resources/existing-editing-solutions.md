# 文书AI编辑现成方案核对（2026-10-25）

用户要求停止继续修补自建修改协议，先寻找已有方案。本轮只读核对官方文档、同版本源码和本仓库接入条件；未安装新依赖、购买授权或修改Host/SDK。

## 判断

优先评估BlockNote官方AI扩展，Tiptap AI Toolkit作为备选。停止把Markdown临时分段、人工维护unitId与原文复述协议作为产品长期基础。现有模拟App试验保留，不将自动化通过或最终送审等同于体验达标。

我们主产品front/apps/core/package.json固定@blocknote/core与@blocknote/react 0.56.0；ReportBlockNoteEditor与reportTextMarkdown已有主题化、选区管理及Markdown兼容保护，但还没有AI扩展。App SDK的受控组件未公开BlockNote/富文本编辑器，NativeDOM没有contentEditable。不能在App里导入私有宿主组件或绕隔离去挂第三方DOM编辑器。原位编辑的接入需要独立评估受控SDK组件，不能继续用文本协议补出一套编辑器。

## 可复用实现

| 方案 | 已有能力 | 本项目判断 |
| --- | --- | --- |
| BlockNote AI @blocknote/xl-ai | 文档/选区快照、块更新工具、流式操作、选区追踪、事务映射、接受/拒绝 | 首选技术验证，沿用主产品编辑器与样式；官方仍Early Preview，需同版本实测；0.56.0包许可证GPL-3.0 OR PROPRIETARY，闭源商用依官方商业授权条件评估 |
| Tiptap AI Toolkit | 节点编辑、独立全文替换、过期读取检测、预览/撤销、批量接受/拒绝、编辑钩子 | 现成编辑与审稿工具更完整的备选；付费Beta，Tracked Changes另售。BlockNote虽基于Tiptap/ProseMirror，不能据此假设Toolkit直接兼容其schema |
| Plate AI @platejs/ai | 选区/整节替换、流式Markdown、diff建议、AI批量撤销 | 插件包MIT，但基于Slate，与已有BlockNote技术不同，优先级较低；Pro模板和组件不可一概视为同授权 |

BlockNote 0.56.0源码的update工具输入为id与block，不要求模型回传before全文。内部用updateToReplaceSteps生成步骤，再映射到编辑器当前文档；选区通过trackPosition追踪，修改映射通过rebaseTool处理。这正是应复用的机制，而不是复制代码改成自家SDK。该映射能力不代表任意并发冲突一定能安全解决。

Tiptap工具有replace/insertBefore/insertAfter；target是节点hash或doc，另有replaceDocument。review的preview模式在接受前不改原稿，支持一次接受全部建议；不需要产品强制逐项点击。新tiptapQuery目前Alpha，不将它作为默认生产依赖。

## 建议的产品使用

选中句段后直接发要求，差异出现在文档原位；聊天用于继续说明意图。明确全文操作使用完整文档范围，仍在同一编辑与审阅界面展示差异。顾问可直接改、一次采用全部或撤回这次AI修改，不再在会话、复制原文、候选重抄之间往返。

业务App仍负责产品依据、客户事实、范围承诺与跨稿影响；编辑器负责文档结构、位置、差异、格式和撤销。编辑库不会自动解决事实幻觉、四类引文回传重试或Host准备超时。当前把每次改标题也送全套证据复核的做法，需要与真正改变范围/金额/工期/责任的修订区分，不能以增加顾问确认来补偿。

## 接入验证范围（尚未实施）

先在已有BlockNote 0.56.0的真实宿主编辑器上验证官方AI扩展与现有模型通道，不从App里重造编辑器。使用同一份服务移交稿验证选段只改标题、全文重组保留业务事实、中文表格/列表与格式、人工编辑期间的过期响应、一次撤销和差异采用。并行评估SDK所需的最小受控组件、官方AI transport如何适配平台模型/工具通道、临时AI建议与正式App保存的关系、商业授权。现有SDK会话并非Vercel ChatTransport，不能把换包当成已接通。

若官方扩展兼容与授权不合适，再验证Tiptap Toolkit；不为规避授权复制修改xl-ai代码，不先引入第三套编辑器。

## 官方依据

- https://www.blocknotejs.org/docs/features/ai
- https://www.blocknotejs.org/docs/features/ai/reference
- https://www.blocknotejs.org/docs/features/ai/backend-integration
- https://raw.githubusercontent.com/TypeCellOS/BlockNote/v0.56.0/packages/xl-ai/src/api/formats/base-tools/createUpdateBlockTool.ts
- https://raw.githubusercontent.com/TypeCellOS/BlockNote/v0.56.0/packages/xl-ai/src/prosemirror/rebaseTool.ts
- https://raw.githubusercontent.com/TypeCellOS/BlockNote/v0.56.0/packages/xl-ai/package.json
- https://tiptap.dev/docs/ai/ai-toolkit/overview
- https://tiptap.dev/docs/ai/ai-toolkit/api-reference/rest-api
- https://tiptap.dev/docs/ai/ai-toolkit/client/agents/review-changes
- https://tiptap.dev/docs/ai/ai-toolkit/client/api-reference/workflows
- https://platejs.org/docs/ai
- https://github.com/udecode/plate/blob/main/packages/ai/package.json
