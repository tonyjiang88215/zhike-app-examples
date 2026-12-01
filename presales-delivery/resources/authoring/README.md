# 售前方案编写资料

用户要求由本任务实际提供专业编写标准与完整示范，作为 AI 起稿输入。两份 Markdown 是正文真相源；Word 是可阅读、可上传的同源文件，并非 AI 再次改写。

| 文件 | 内容与用途 |
| --- | --- |
| 售前方案编写标准.md | 方案目标、输入用途、建议结构、业务含义、范围及商业边界、推进安排和文档质量 |
| 项目工时协同售前方案示范.md | 一份完整售前讨论稿：摘要、现状目标、总体方案、流程、范围、推进、预期效果及关键判断 |

示范公司“星川技术服务”、12 个项目及约 60 名使用者均为虚构示范。产品能力也属于该示范的约定输入，不能当作当前产品或实际客户的依据。实际产品参考背景沿用本任务已保留的 77hub 项目管理/IT 服务资料，具体能力、许可、配置与范围仍须以当前提供的文件为准。没有将宣传收益、接口或未核实配置写成真实承诺。

## App 接入

在 App 目录运行 `node scripts/build-authoring.mjs`，将原文、文件名、版本和 Markdown 摘要确定性生成到 `src/domain/authoring-references.json`。修改 Markdown 后须重新生成；集成测试核对原文与摘要，避免 Word、可读正文与模型上下文各写一版。

`read-delivery` 的 `writingReferences` 返回两份完整正文，专门说明写作参考用途。它们不加入可选客户/产品 sourceFragments；完整示范不进入业务 Sources。当前明确选择的企业标准优先。

新商机沿既有 method Source 采用完整默认标准。既存来源不自动覆盖，已保存方案的标准关联保持原样。资料页“编写参考与完整示范”可查看全文；不会把查看示范当作客户确认或新建 CRM 数据。

当前版本为 **1.1**。Word 位于本任务 `outputs/presales-authoring-20261027-v11/`，使用 `build_documents.py` 和 Codex 捆绑 Python 生成。渲染沿 Documents Skill 的 `render_docx.py`；本机 headless 字体配置需显式包含 `/System/Library/Fonts`，字体为 Hiragino Sans GB，不修改 LibreOffice 或任何第三方代码。

## 已完成的验证

- 编写标准 5 页、示范 5 页，实际渲染并逐页检查。
- 产品现有 `MarkItDownDocxAdapter` 真实读取两份 Word，标准 10 个片段、示范 10 个片段；逐段及表格单元核对 95/98 项，没有正文缺失。详细摘要见输出目录 `parser-check.json`。
- 真实 App Bundle 返回完整参考；自带标准优先、示范不成为事实片段、读取不改版本，已纳入 `presales-intake.test.mjs`。
- 用户批准后已恢复完整 Markdown 正文；两轮同模型实际55次，观察到旧示范预设安排污染，修订1.1后重测。当前结果与审稿限制见 `../prose-writing-verification.md`；`../authoring-reference-verification.md` 保留批准前的失败记录。完整正文不冒称逐字绑定，旧稿和局部保护保留。

1.1修订去除客户示范中的内部审稿提醒及预设运营/培训安排，不用页数驱动空泛内容。示范只用于写法，不能代替当前客户或产品证据；历史1.0输出与模型记录保留。
