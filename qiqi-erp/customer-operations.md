> 2026-10-14：正式默认入口已升级为总监经营介入与单项合作复盘（V52）。当前界面见 [PRODUCT.md](PRODUCT.md)、[DESIGN.md](DESIGN.md)；实际来源与限制见 [director-data-contract.md](director-data-contract.md)，部署及真实回读见 [deployment-verification.md](../../openspec/changes/customer-operations-director-implementation/deployment-verification.md)。以下保留旧入口与既有来源合同，不能将旧列表/地图描述当成当前默认首页。

# 客户经营模块：本地实现与验收

## 2026-10-10：App 名称与侧栏图标（revision 40）

通过本地 Developer Console 把 App 显示名称从“企企ERP”改为“客户经营工作台”，上传 `assets/customer-operations-icon.png`。图标采用 Savior 主色与简洁白色经营柱形图，256×256 PNG；此前没有上传专属图标，Host 因而显示默认拼图。单页面 App 侧栏使用 App 显示名称；App ID、slug 和权限保持原有配置。正式 Developer CLI 已重新应用 revision 40 / generation 35 到“汤姆的工作空间”。此配置存储在 Developer 平台，图标源资产保留在仓库。

## 2026-10-10：截图反馈精修（revision 39）

正式本地安装已应用 revision 39：TreeMap 字体按图块尺寸适配，过小图块通过产品 Tooltip 显示完整内容；零金额客户使用摘要与可展开紧凑列表，收起后保留当前选中项。联看客户与三个列表筛选统一使用 SDK FilterSelect；联看区压缩留白，按 App 内容宽度调整列数。任务及沟通入口直接打开智客 tasks / activities 原记录，真实浏览器已验证打开与取消返回，未修改业务记录。

App308项回归、App/Core类型检查、Host TreeMap两项测试与正式构建通过。桌面与900像素窄屏复检完成，截图为 `.artifacts/customer-operations-implementation/refined-*.jpg`。业务事实 no_snapshot 的验收边界继续保留；导航验证期间观察到 runtime_callback_expired 日志，重载后27客户/54任务正常读取，根因尚未定位。详见当前 change 的 implementation-notes.md。

## 2026-10-10：正式 App 本地安装验证（revision 37）

通过正式 Developer CLI 本地构建、上传和应用，目标为“汤姆的工作空间”（`01KX11FV2D7C4Y5CEQK9AF050P`），App `01M4HF74EEP53KGWEMR61NVQ1B`，最终 Development revision 37 / generation 32。用户明确批准仅增加 `BUSINESS_TRUTH.READ`，Developer 权限界面保存成功后应用到该安装；其他权限未调整。Developer 服务曾运行旧合同并拒绝此字段，重启加载现有实现后恢复。

真实安装发现普通 GET records 列表没有活动关联投影，导致待办遗漏；App 改用现有 POST records/query，未修改后端合同。当前读取27位客户、27份ERP快照、54条待办，未来7天54条，10/14和10/16各27条。浏览器验证版图9位正金额客户和18位零金额客户入口、搜索不改变版图范围、选择联看、零金额且有项目的客户、真实项目合同、沟通和笔记明确字段。农学院任务与活动均已跳转产品原生详情，取消后返回原App客户与标签，没有保存或改变业务记录。

**真实业务事实与精确依据尚未验收通过。** 权限已生效，但当前来源返回 `partial / no_snapshot`，页面明确显示“当前业务事实快照尚未生成”，事实和当前状态没有可展示结果；不从沟通正文补造业务事实。需当前事实快照生成后补验“事实 → 精确依据 → 原始记录”。此次不启动全租户回填或修改后台任务状态。

App307项回归及类型检查通过，正式构建和本地应用成功。截图在 `.artifacts/customer-operations-implementation/installed-*.jpg`，真实入口为 `http://localhost:3001/web/apps/01M4HF74EEP53KGWEMR61NVQ1B/customer-operations`。本节取代下节“未更新既有安装”的本轮结论，下节保留为前一阶段记录。

## 2026-10-10：已确认经营交互原型的正式 App 实现

本轮采用 `customer-operations-app-directions` 已确认的日常经营、合作分析、五标签全景方案。接入公开 batch 业务事实/精确依据，保留独立 ERP、任务和沟通来源；不使用已废弃 OpenLoop。业务事实按50客户每批、最多3批并行读取。需要客户、任务、笔记和活动读取范围及业务事实 scope，ERP/项目来源继续独立校验。

实现、测试及差异详见 [本次实现记录](../../openspec/changes/customer-operations-prototype-implementation/implementation-notes.md)。App完整回归307项、Host10项、SDK图表4项、NativeDOM协议5项通过，App/Core类型检查与正式Bundle构建通过。本轮在真实Bundle＋Worker＋Host的测试数据验收页核验桌面及窄屏；未更新既有安装或发布生产。笔记暂不支持SDK原生直接导航，保留精确依据标识并进入客户资料。后文安装revision/generation属于各自历史阶段，不代表本轮Bundle已应用。

## 2026-10-10：真实 ERP 读取与工作台接入（revision 18）

本节记录当前结果；后文旧版本的未接入说明保留为历史记录。仅操作 localhost 的“张海燕的工作空间”。用户确认后，通过正式设置界面保存指定外部来源的工作空间只读访问，以及企企ERP客户端所需的 21 个经营字段与记录 ID 的读取权限；未改变其他主体字段权限和原有记录关联范围。App 配置通过“核对来源并保存”回读验证后保存，包含 27 个客户的稳定编码对应关系，不含金额。

修正 App 的来源字段类型校验：公开文本类型为 `text`，原来误按 `string` 验证。工作台的客户目录、ERP 批量快照和 CRM 经营记录分阶段读取，单元格用骨架占位；CRM 读取失败时保留当前成功读取的客户目录和 ERP 结果，ERP 失败时不保留旧金额。此次未修改通用 Agent、Query 引擎、Reports、Host/Worker、权限语义或数据库结构。

浏览器确认 27 个客户已读取；ERP 统计生成回款核实 8 客户、交付核实 5 客户、默认范围合同金额为零 18 客户；合同记录分布为 9 / 18，选择图表类别后表格筛选为 9 个客户。列表和详情均按 CRM ID 与 ERP 编码关联；已核对农学院及北京合生智能股份有限公司，两者金额分别呈现。农学院财务页显示含税合同 300,000 元、已收 200,000 元、费用 147,663.77 元；应收余额和 ERP 逾期应收分别保留来源值，不能混为同一口径或推导利润。

详情首次进入曾读取失败，重新加载后恢复，后续详情刷新和进入另一客户成功；该瞬态故障尚未稳定复现，也未确认根因，保留稳定性待核对。不能用成功回读覆盖该异常记录。

本地版本为 Development revision 18、generation 15，只通过既有 Relay 投递目标安装的一条 update。App 全量 210 项测试、TypeScript 检查、正式构建及 `git diff --check` 通过。新增测试覆盖真实字段类型、未知金额与零、来源范围、快照日期、基础目录先显示、ERP 局部更新、CRM 失败保留已读 ERP、刷新时 ERP 拒绝清除旧金额。技术测试不等于完整复刻验收。

证据位于 `.artifacts/conference-2026/external-query/`：`erp-read-grant-saved.jpg`、`workbench-live.jpg`、`workbench-distribution.jpg`、`customer-finance-live.jpg` 和 `app-tests-current.log`。完整复刻仍未通过：项目与投入明细图、项目/单据穿透、部分筛选与双责任展示、问智客仍需完成；不把缺失的投入明细预置到客户端。

## 2026-10-10：直接 Query 接入（revision 17 时的记录）

用户已确认使用标准只读 Query，直接读取外部正式数据，而不把每客户读取强行转换为分析定义。新增公开 `POST /api/open/v1/external-data/sources/{sourceId}/records/query` 薄适配，声明现有 `object_configuration.read`、`records.read`，复用 Object Runtime、来源/字段策略和 Query；没有修改通用 Agent、Query 引擎、分析模型或 Host/Worker 执行机制。

App 的 `read-operating-erp` Server Function 一页最多读取 100 行；当前 27 客户可用一页查询，而非 27 次逐客户调用。先回读获权 CRM 客户，然后按稳定编码关联；未知金额、重复编码、版本混合和重复分页均不允许伪装成完整数据。新配置键 `customer-operations-erp-source` 仅保存来源 ID、公开字段 slug 及 CRM 客户 ID 到 ERP 编码的对应关系；不存金额、回答或快照。管理员保存前需回读两侧数据并验证完整映射，使用 Setting 现有 CAS。跨环境重新生成引用配置，不复制本地 ID。

真实本地公开入口已响应；指定来源尚未允许当前机器客户端读取，当前返回 `404 not_found`。来源授权、实际配置及真实金额 UI 验证仍待完成，不能把本节的接口实现视为工作台完整复刻通过。

App 已通过正式 Developer CLI 更新到 Development revision 17，目标安装 generation 14。只投递该安装的一条 update 控制消息；本地 Runtime 投影已为 active、generation 14、development:17，相关队列没有待执行任务。配置编辑器已加入 App 的“设置 → 客户经营”，没有恢复普通 Worker/Scheduler。

验证：App 全量 206 项测试、TypeScript 检查与正式 Toolchain 构建通过；只读 Query 23 项单测通过，普通 PostgreSQL 及公开 Bearer 拒绝边界合计 25 项通过。完整原文件导入回归中的 5 万行容量用例连续两次超时，保留未通过状态，未修改其时限或导入机制；后续聚焦验证明确不运行该容量用例，不代表完整回归通过。

迁移引用配置通过以下命令由目标环境导入回执重新生成。输出只有 27 个客户关联和 21 个字段引用，不包含金额；另授予记录 ID 读取，以沿用正式记录身份。生产仍需在目标环境按既有来源/字段授权和配置保存流程验证，不能复用本地客户 ID。

```sh
node scripts/prepare-operating-erp-config.mjs <target-context.json> <target-config.json> <sourceId> <workspaceId>
```

本地输出：`designs/customer-lifecycle-conference-2026/data/prepared/operating-business/customer-operations-erp-config.local.json`。此配置尚未保存到 App，来源权限草稿尚未提交。现有权限机制中，来源对象访问与字段范围分开生效；需要先允许该来源对象只读，再只给企企ERP API Client 增加所需字段，其他主体字段范围保持不变。没有绕过权限失败、改用导入 Token 代 App 读取，也没有将静态快照塞入 Bundle。

## 完整复刻验收：未通过（2026-10-10 复核）

验收基准是 `http://127.0.0.1:8762/index.html#/workbench` 的客户经营原型。已有编译、组件合同和权限测试的通过只证明对应技术能力，不代表工作台已复刻或产品验收通过。此前把原型的 ERP 经营读模型替换为 CRM 跟进读模型，造成信息架构、业务含义及交互上的实质偏差；本节覆盖后文任何可能被理解为“完整复刻通过”的表述。

| 验收项 | 原型要求 | 当前 App 差异 / 待完成 |
| --- | --- | --- |
| 页面结构 | 标题、双视角、一键问智客、来源范围、紧凑指标、可收起图表、队列、搜索筛选、五列表格 | 缺少问智客、来源范围、指标区及筛选器；不能只调整间距后验收 |
| 经营指标 | 回款核实线索、交付核实线索、合同记录待核实；来自同一授权范围的 ERP 数据 | 当前是 CRM 跟进与商机数量，口径不同；不得作为替代指标 |
| 图表 | 阳光项目已归集薪资投入及客户合同记录分布；保留展开、收起、源数据与筛选穿透 | 当前只有 CRM 关注分布图；两张目标图表及交互未完成 |
| 搜索筛选 | 客户 / 编码 / 项目搜索，经营类型和合同记录筛选 | 当前只搜索客户名；两个筛选器缺失 |
| 状态 chips | 合作状态和 ERP 经营状态两个维度，依合同、项目和回款事实生成 | 当前商机 / 待办 chips 改变了状态含义；必须恢复原型规则 |
| 表格内容 | 客户 / 合作与服务、为什么现在关注、商业 / 投入、双责任 / 推进、下一步 | 当前商业 / 关系列显示联系人及活动数量，没有目标合同、回款、应收、费用及项目数据 |
| 排序和队列 | ERP 回款及交付线索决定关注范围，销售与客户成功有对应排序 | 当前按 CRM 待办及商机生成，不能复现原型关注客户及顺序 |
| 行动入口 | 逐行问智客、安排跟进，客户及项目 / 单据穿透 | 当前只有查看经营计划；不能用更名或空按钮充当目标交互 |
| 客户详情 | 原型经营概览、项目回款、历程、价值服务与关系计划的内容、图表和交互 | 当前原生 CRM 详情不是完整替代；须另行逐屏对照 |

当前数据障碍：外部来源已经发布，不等于 App 已有客户级读取合同。现有 App 记录入口不能读取该外部来源；分析桥可执行已保存分析，但还未形成客户编码分组的可执行配置。已核对的分析模型设置面板不会为排除的文本属性提供维度绑定操作，不能把服务端支持绑定直接报告为用户界面可配置。尚未修改 Reports、Agent、权限或数据 API，也未把 ERP 快照打包到客户端冒充正式数据接入。

完成标准：同一视口、同一客户范围和相同展开状态逐屏对照；验证筛选、图表穿透、客户详情及行动结果。技术测试、视觉复刻、业务数据和动作验收分别报告；任何一项未完成时不宣称“完整复刻通过”。

## 本次实现

代码位于现有 `built-in-apps/qiqi-erp` 内，增加 `customer-operations` Workspace Page 与原有 Settings 扩展中的“客户经营”页。保留 App 身份、现有客户/人员/部门 Link 和 Workspace Connection 的职责。没有新增平台接口、权限机制或产品前端插件。

工作台读取全部可读的原生客户，提供销售/客户成功视角、搜索、分页和跟进队列；客户详情按当前客户读取已配置的活动、任务、笔记，合同与回款页复用已有企企读取器。未读出的状态和数量保持未知，刷新失败清除旧结果，任务截止日期与沟通发生日期分别标明。

## 数据读取范围

- 原生目录：`GET /v1/objects/accounts/records` 及客户单条读取。
- 动态：使用正式 Open API 的 Records Query，按 Activities / Tasks / Notes 资源及记录 ID 集合批量查询。导入回执中的 ID 用于经营记录关联索引；索引只包含引用和来源声明，不含金额或预写答案。保存配置仍逐条验证引用；索引不是全部历史记录的发现机制。
- 企企金额：现有 `readCustomerBusinessView` 的关联项目合同口径。它不代表客户全貌/项目全貌统计，不能用来替代采集快照或计算全生命周期利润。
- 2026-10-10 本地正式 API 读取客户 27 条；已发布外部来源的对象及记录入口返回 404。外部快照尚未接入本 App，保持为待解决的数据合同缺口。
- App 的安装授权与会话成员权限分别生效；人员映射不授予个人 ERP 权限。没有扩大授权，不启用同步开关，不写 ERP 单据。

## 关联配置与迁移

先通过既有 CSV/Open API 流程导入目标工作空间的客户和动态，再使用该环境的客户映射与回读成功的导入回执生成配置：

```sh
python3 designs/customer-lifecycle-conference-2026/data/export-operating-app-index.py \
  --dynamics <业务动态文件> --target <目标关联映射> \
  --receipt <该环境导入回执> --output <关联配置输出.json>
```

导出程序检查环境绑定、全部客户覆盖、重复引用及回读验收状态，输出配置及 `.target.json` 环境说明。迁移时重新生成，不复用本地客户/动态 ID。来源信息保留在数据包及配置中；补充的经营情境不会变成已独立核实的真实事实。

管理员在同一企企ERP App 的 Settings → 客户经营粘贴配置并保存。服务端重新回读全部客户与动态、核对关联，最后以预期版本条件更新本 App Setting。非管理员、冲突版本、记录失权或关联不符时不保存。不使用 data-fix，不直接改数据库。

## 当前验收状态

类型检查、实际 App Toolchain 编译及受控 Guest 交互测试已通过；新增负向测试覆盖失权、身份/关联错误、重复引用、分页游标和配置版本冲突。完整 App 测试 192 项通过，关联配置导出测试 3 项通过。真实 Host 验收发现配置输入框的长度上限超过现有表单合同，已仅在 App 内调整为 10000，并增加编译后 Guest 与 Host 的回归验证；本地完整配置 8712 字符，可保存。

2026-10-10 已完成本地 Developer CLI 登录、上传与指定工作空间管理员授权。Private App“企企ERP”（slug `qiqi-erp`）本地 ID 为 `01M4HF74EEP53KGWEMR61NVQ1B`，仅安装到“张海燕的工作空间”（`01KX11FV2D7C4Y5CEQK9AF050P`）；开发版本为 revision 4，重装后的 installation 为 `01M4HGRM30PCGZVH4KWVDVDQ1D`、generation 1。真实本地绑定保存在被 Git 忽略的 `.zhike/project.json`，不含登录凭据。授予对象配置、记录、任务、笔记、活动、成员和团队只读，以及本 App Links 读写；未启用客户同步。

关联配置通过真实 Settings 保存，并在重新读取后确认覆盖 27 个客户、135 条经营记录。保存过程按正式接口逐条回读并核对客户关联。浏览器已验证工作台显示 27 个客户、农学院与北京合生智能的沟通分别读取、北京合生智能经营摘要可读，以及农学院待办穿透到正确的原生任务和截止日期。截图保存在本地 `.artifacts/conference-2026/app-install/`，不提交截图或凭据。

安装健康状态已通过：Runtime 控制消费者此前已停止、ready 返回 503，指定 App 的 activate/update 消息未消费。保存状态备份并通过既有 `WorkspaceWebhookControlOutboxRelay` 有界投递后，用户确认允许重启时一并处理其他工作空间积压的 5 条 App update 控制消息。本地 Runtime 已重启，Runtime 和 Runner 均就绪，获批的 5 条消息均成功消费；没有启动普通 worker、automation-worker 或 workerhub，没有恢复 CRM 队列或周期定义。

旧安装的首次初始化尚未执行时曾更新开发版本，回调执行后因 `runtime_target_identity_mismatch` 自动失败回滚。随后通过正式 Settings 安装入口，以原批准的 11 项权限重新安装当前 revision 4；服务端创建新 installation，旧 installation 保持 inactive。仅投递该 App 的旧安装 deactivate 和新安装 activate，各 1 条。新的 Runtime projection 为 active，`app-installed` invocation 和 job 44 为 succeeded；界面不再显示“安装中”，显示 Uninstall 按钮。客户同步开关仍关闭，原有 KV 资格错误消除。没有手动改发布或成功状态，没有改基础实现。

重装后 Settings 回读仍显示“已配置 27 个客户的经营记录”，无需重复导入或保存配置。验收状态、队列前后证据及截图保存于本地 `.artifacts/conference-2026/app-install/`；初始化结果见 `initialization-verified.json`。恢复过程使用现有安装、回滚、Relay 与消费者路径，不使用业务 data-fix；没有删除队列记录。今后更新开发版本前，应先确认当前安装初始化完成；新增控制消息仍需通过既有投递链路发送，本次没有恢复全局定期投递。

ERP Connection 尚未配置；真实合同页显示 `connection_not_configured`，没有将缺失金额显示为零。外部全貌快照仍未接入，本轮不能宣称已验收 ERP 联合经营分析。没有修改通用 Agent、Host Runtime、权限、Scheduler 或 Worker 的基础实现，没有发布生产。

## 2026-10-10：按已确认原型恢复经营交互

本轮只修改企企ERP App 内的经营页面、数据投影和测试，没有修改通用 Agent、SDK/Host、Open API、权限或后台调度基础实现。正式 App 已更新至 revision 7、generation 4；通过既有 Relay 各次更新均仅投递当前安装的一条 update 消息，保留其他后台任务隔离。

- 页面从居中窄版改为 Host 提供的 full 布局，紧凑页头、双管理视角、四个关注队列和五列表格；长摘要在 App 内分行，客户列表每页 20 条。
- 工作台按当前客户获权范围回读已关联的经营笔记和待办。仅显式的“客户经营摘要与下一步”笔记参与目标、价值与变化投影；没有替代自动 Business Truth 提取，不写事实层。
- 客户默认进入经营概览，恢复“需要决定什么”“客户价值与双责任”、沟通/行动图表、经营历程，以及项目与回款、价值与服务、关系与计划各入口。
- 图表分别统计沟通发生日期和待办截止日期；点击月份切换到历程并筛选、标识相应事件，可一键回到全部历程，笔记创建日期不充当业务事件日期。待办及沟通可穿透原生记录。
- A 方案的两枚状态 chip 保留双维度呈现；目前表达 CRM 商机/跟进状态。ERP 合作、订阅、交付状态缺失，不能宣称已复原原型中的 ERP 状态语义。
- ERP 原有合同列表增加每页 20 条的分页；它仍依赖 Connection 与客户映射，不等于客户全貌快照。

### 仍未达到原型的部分

客户合同、回款、应收、逾期及项目投入的快照尚未进入 App。2026-10-10 通过真实“指标与分析定义”编辑器验证：已发布的企企ERP外部来源可以预览金额合计，但分析模块显示 0 个可用维度；客户编码为自由文本，未被发布为指标可分组/筛选的维度。现有 SDK `queryAnalysis` 可执行已保存分析定义，但不能在此情况下把全租户合计安全地变为某个客户的金额。测试草稿已取消，没有创建无客户范围的指标。

因此当前财务区仍未完整还原，需要先解决外部来源的客户维度配置与稳定关联读取合同；不得复制快照到 bundle 或 App Setting 绕过外部来源权限。完整项目历程、ERP 状态 chip 和生命周期利润也未通过验收。一键问智客沿用此前确认的暂缓决定。

本轮类型检查、实际 App Toolchain 构建与 192 项 App 测试通过。浏览器验收及真实截图存放于 `.artifacts/conference-2026/app-install/restored-*`；以真实安装页面为交付证据，不以原型截图代替正式 App。


## 2026-10-10：渐进加载与服务端批量读取

页面先读取可访问的客户目录，显示客户名称、基础关联信息和详情入口。经营变化、状态、责任与下一步的单元格使用 Skeleton 占位，通过一次服务端批量读取完成后局部替换；汇总队列在全部读完前不把未加载数据统计为零。搜索与分页在补齐过程中可用。

Skeleton 是已获用户明确批准的最小 SDK/Host 展示组件补充，使用现有主题，属性只允许标签、1–3 行和三档宽度，兼容减少动态效果设置。没有改变 Agent、Open API、权限、事务、执行 Runtime 或后台调度机制。

Server Function 复用现有 Records Query，每种资源按最多 100 个 ID 分批，最多三个资源批次并行。验证返回集合、记录身份及客户关联；缺失、重复、范围外结果或权限失败均拒绝该批，不回退逐条请求，也不缓存授权。真实本地 API 已验证 27 条笔记和 54 条待办完整返回。全量一次函数调用的 81 次动态读取可合并为两次查询；当前界面先读目录，再通过一次函数调用补齐全部经营记录，对应两次动态查询；客户目录与配置读取另计。客户详情页的动态也使用同一批量读取实现。

201 项 App 测试、类型检查及实际 Toolchain 构建通过，包含乱序恢复、超过 100 条的分批、重复/缺失/错误关联、权限拒绝、分页异常，以及渐进页面失败与卸载边界。Skeleton 的 Runtime、SDK、真实 SDK 打包及桌面/移动 Host 合同检查已通过；移动设备页面尚未实测。

本地实际安装更新至 revision 14、generation 11；更新仅通过现有 Relay 投递目标安装的一条控制消息。浏览器验收期间曾出现连接及超时问题，按原有启动配置重启本地 Runner 后恢复；没有恢复其他 Worker 或周期任务。

最终安装页面连续三次刷新验收：客户表格出现耗时 1805 / 1675 / 1384 ms，全部经营内容补齐耗时 3431 / 3131 / 2689 ms，三次完成时无骨架、无错误提示，刷新可用。计时从点击刷新开始，包含浏览器观察开销；第二次包含截图保存，不包含首次 Host 路由启动时间，不据此宣称首次整站打开同样耗时。原完整读取基线为 7572 / 8796 / 8922 ms。当前两次 Server Function 调用分别负责目录和经营补齐，81 条经营记录按资源合并为两次正式查询。

验收记录：`.artifacts/conference-2026/app-install/read-performance-batch-final.json`；真实安装截图：`batch-loading-final.png`、`batch-complete-final.png`。本轮优化解决逐条读取和重复进入函数的等待；首次 Host 页面启动耗时单独保留为尚未优化的范围。

## 2026-10-10：原生 JSX 呈现

用户确认自由编写 HTML/CSS/JSX，逻辑继续在现有 Worker 中运行。本轮新增 `NativeDOM` 呈现合同，Host 使用 Shadow DOM 隔离样式；保留原有 reconciler、owner-scoped 回调、Server Function 和授权机制。原生元素、样式和事件快照有界校验，不把 App 脚本、真实 DOM ref 或浏览器文档交给 Host 执行。Desktop 与 H5 复用同一实现。

客户经营页面已使用 App 内的原生 JSX/CSS：五列表格按 21/25/17/19/18 比例展示，保留全文自然换行；搜索即时更新，管理视角分段切换，状态使用带图标的两枚 chips；单元格骨架按既有批次局部替换。经营历程使用日期、轨道和事件节点，沟通与行动使用声明式 SVG；月份选择沿用现有历程筛选。导航复用 SDK Link，图标复用 SDK Icon。没有引入另一套执行 Runtime。

完整 App 201 项测试通过，调整链接样式后 13 项运行测试再次通过；官方 Toolchain 构建、组件生成一致性检查及 Core 展示类型检查通过。NativeDOM 的负向校验、真实 Bundle、局部更新/卸载，以及双端注册均有专项验证。Impeccable 本轮布局扫描无发现。浏览器已验证真实搜索、客户成功视角、月份筛选和五列宽度。

本地目标安装为 revision 16、generation 13；仅通过既有 Relay 投递目标安装的更新消息，不恢复其他后台队列。真实截图保存在 `.artifacts/conference-2026/native-dom/`。当前 ERP 快照读取、ERP 状态语义和一键问答的未完成边界保持上述记录，原生呈现通过不代表完整产品复刻已验收。

## 2026-10-10：图表复用分析报表呈现

App 图表改为现有 SDK Chart，由 Host 的 TanStack Charts 绘制；复用分析报表的主题色和 ReportChartReadout 浮层组件。NativeDOM 仅增加现有受控 Chart 的嵌套许可，保留图表数据、回调和无子节点校验；没有把浏览器 DOM 或执行脚本交给 Worker。

修复 App 通用 SVG 尺寸规则导致画布缩为 16×16 的问题，客户分布显式使用柱状图。浮层在 Shadow DOM 中补齐共享读数组件的样式，去掉重复浮层边框；按用户要求去掉画布 focus 蓝框。图例与完整数据表的键盘入口保留。

本地安装更新至 revision 20、generation 17。真实浏览器验证：客户分布显示 9 / 18，点击第一组筛选为 9 个客户；农学院月份图表展示沟通与行动计划，点选九月后联动历程，显示 2026/09/24 的沟通。截图：`.artifacts/conference-2026/external-query/chart-timeline-final.jpg`。本轮 App 210 项测试、NativeDOM 4 项测试、Host 与报表展示 19 项测试通过，App 构建和 Core 类型检查通过。仅投递目标安装更新消息，已停止开发上传监听；上述验证不代表完整工作台复刻已通过。

### 正式项目经营来源

项目档案与项目全貌统计通过正式外部数据文件来源导入，粒度是一个项目在采集日的快照。使用 `record_key` 幂等唯一键；金额单位元、日期使用日期字段，来源未取得的值保持空值。保留项目毛利和客户生命周期利润的边界，不累加项目金额替代客户统计。

迁移到其他工作空间时，先完成客户导入，生成目标环境的映射回执 `{ workspaceId, customerCodes: { ERP客户编码: 智客客户记录ID } }`，运行：

```sh
python3 scripts/prepare-operating-project-import.py <原始项目CSV> <客户映射回执JSON> <目标上传CSV> --workspace-id <目标工作空间ID>
```

随后通过设置→外部数据正常导入、校验、发布，配置关联范围和字段读取权限。当前导入界面用客户名称匹配关联目标，发布前必须确认名称与ERP编码映射一致且唯一；发布后保留稳定记录引用。没有明确客户关联的项目保留数据，不猜测关联。

App 的 `customer-operations-erp-source` 引用配置可追加 `projects: { sourceId, fields }`，`fields` 的键由 `PROJECT_FIELD_TYPES` 定义，值使用目标来源公开 `fieldSlug`。仅保存来源和字段引用，不把数据复制进 App 设置。为该 App 的 API Client 单独配置来源只读和字段范围，不能依赖上传成员自身的权限。

`read-operating-projects` 先按当前 API Client 回读客户权限，再用“智客客户记录ID”和“客户编码”双条件查询正式项目来源。项目表格和项目快照读取同一结果；来源拒绝、字段错误、版本变化或客户不符均拒绝返回，不回退静态数据。

本地本轮导入：汤姆的工作空间，28 个项目，16 个明确关联、12 个未关联；原始数据采集日期 2026-10-09。本地来源ID及字段映射回执保留在 `.artifacts/customer-operations/project-import/`，生产环境必须重新生成，不复用本地记录ID。业务数据采用正常导入，不使用 data-fix。后台校验与发布仅将本批指定任务临时交由已有隔离 worker 执行，其他任务和周期保持隔离，无长期路由修改。

本轮完成用户批准的最小权限合同修复：外部来源接受指定 API Client 的只读对象授权，字段授权和客户关联范围继续独立执行；客户端写入、管理授权被合同拒绝，其他自定义对象仍拒绝客户端对象授权。项目来源没有工作空间全员读取授权，仅对本 App 客户端配置只读及所需字段。

实际安装更新至 Development revision 29、generation 26，正式来源配置通过正常 App 设置核对并保存。浏览器已验证思源清能的 3 个项目，以及 XM000016 的合同 120,000 元、收入 18,500 元、动态成本 500 元、项目毛利 18,000 元、毛利率 97.29%；XM000015 缺失金额保持待核实，XM000017 的零金额正常展示。截图 `.artifacts/customer-operations/projects-connected.png`。后端专项 28 项、真实 PostgreSQL 客户端读取 FIT 1 项、App 项目及客户来源 7 项通过，桌面类型检查和 App 构建通过；不据此宣称所有明细单据或完整原型已验收。

### 产品基础搜索与筛选

客户表格使用 SDK SearchInput、FilterSelect，Host 复用产品 Input 和 StandardSelect，不再使用 App 自写 input/select。搜索与筛选放在同一组，保留原有筛选规则。自由 DOM 页面中的产品控件通过 Host 的 slot 挂载使用宿主样式；App 样式仍隔离在 Shadow DOM 中，控件事件只将值传给原 Worker。App 不获得真实 DOM 或新的数据权限。

本地汤姆的工作空间已应用 revision 31、generation 28。真实浏览器验证搜索“思源”返回 1 个客户、合同金额大于零返回 9 个客户、清空后恢复 27 个客户，产品下拉选项及选中状态正常。截图 `.artifacts/customer-operations/product-filter-controls.png`。Runtime 控件测试 15 项、Shadow DOM/产品 slot 测试 4 项、Desktop 组件注册测试 3 项通过；Desktop UI 类型检查、App 类型检查与构建、生成合同一致性检查通过。移动端未做浏览器验收。
