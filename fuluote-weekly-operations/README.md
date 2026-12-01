# 福络特周经营看板 App

福络特周会 JSON PoC 的独立内置 App 源码。老板与部门经理使用两个页面，均包含人员、长保项目、临保项目、财务四个页签；督导可查项目和检查项。

当前租户已安装正式版本 **18**：第17版合并可视化改版，第18版撤销两个页面不适配手机布局的全高设置，恢复纵向滚动。右侧经营分析、历史简报和手机独立分析页继续可用。远端改版重新带回了“问智客”“跟进与复查”和部分折叠入口，与此前确认要求仍有差异；本次发布不代表这些内容已重新验收。实际结果见[可视化改版与手机滚动修复](../../customer-validations/fuluote/weekly-operations/docs/app-v4/可视化改版与手机滚动修复.md)。

本目录只承接这次看板，不包含原外部工程中的其他 ERP 模板和试验代码。原始沟通、需求、静态稿、数据来源、设计与交付证据见[项目文档](../../customer-validations/fuluote/weekly-operations/docs/app-v4/README.md)。

版本16使用 App 自有工具生成简单人员简报：事实与图表由同源 JSON 计算，AI 选择核查对象，通过已有弹层打开，历史可重开。没有调用 `zhike-build-report`，不依赖新增产品代码，也没有发布平台服务。使用方式、边界和真实验收见[App 内人员简报](../../customer-validations/fuluote/weekly-operations/docs/app-v4/App内人员简报.md)；此前平台技能实验保留为历史记录。

## 本地开发与校验

在仓库根目录执行：

```bash
npm ci --prefix integration-app-runtime
npm ci --prefix developer-tools --workspace @77-zhike/app-sdk --ignore-scripts
cd built-in-apps/fuluote-weekly-operations
npm ci
npm test
npm run typecheck
npm run build
npm run validate
```

依赖使用仓库内公开 `@77-zhike/app-sdk`，版本由仓库与 lockfile 固定。`.npmrc` 的 `install-links=true` 让本地 SDK 按普通包安装到当前项目；不改写 SDK 或第三方实现。构建与测试不需要生产登录或租户绑定。

前两条命令为真实 Guest 合同测试安装 Runtime 与 SDK 自身依赖；App 源码不导入平台内部实现。运行时测试使用实际 Guest 和 UI 校验，Host 请求及跟进存储使用明确的测试适配，不执行真实模型调用。

公开 CLI 的本地构建要求项目标识。`scripts/local-command.mjs` 沿用原工程的离线构建包装：缺少绑定时临时写入仅用于本地编译的占位标识，执行标准 `zhike build/validate` 后移除；已有真实绑定则直接使用并保留。该脚本不登录、不上传、不创建租户安装。

## 页面与数据

| 内容 | 入口 |
| --- | --- |
| 老板公司页 | `src/app/pages/weekly-leadership/page.tsx` |
| 部门经理页 | `src/app/pages/weekly-operations/page.tsx` |
| 四页签、同页依据、手机布局与详情 | `src/app/weekly-dashboard/` |
| App Agent 与只读数据工具声明 | `src/app/agents/weekly-analyst/` |
| 历史数据、演示数据、部门目录与跟进校验 | `src/server/dashboard/` |
| 读取看板、分析依据、读取跟进、保存跟进 | `src/server/functions/` |
| 数据、固定规则、不同成员与跟进存储回归 | `tests/weekly-dashboard.test.mjs` |
| 分析口径、只读工具、按需发送、范围隔离和同页依据 | `tests/weekly-analysis*.test.mjs` |
| 简报计算、缺失含义、完整分页与核查对象 | `tests/weekly-brief.test.mjs` |

当前是 JSON PoC，历史快照和演示补充在界面分别标记，未连接 ERP 实时刷新。App 不再维护账号白名单，沿用宿主的租户和应用访问权限；能进入 App 的成员可演示公司页与各部门。内部 `owner` 只表示页面能力，不提升平台账号角色。

旧人工跟进保存在当前安装的 SDK App Settings 内，按部门区分，保留实际操作者和过程记录。界面已不提供新增、修改、复查入口；只读 Agent 可按问题读取旧记录。原保存函数保留兼容，不授予 Agent 写入能力。本目录不携带生产跟进值、认证凭据或安装绑定。

## 绑定与发布

在需要发布的目标环境中，按公开 CLI `zhike init` 流程绑定对应 App；三个服务地址由 `ZHIKE_DEVELOPER_API_URL`、`ZHIKE_DEVELOPER_CONSOLE_URL`、`ZHIKE_WORKSPACE_APP_URL` 指定。`.zhike/` 仅为本地绑定，不提交。

`npm run upload` 更新 Development；正式发布和租户安装仍在开发者平台及标准安装页分别完成。将源码纳入 `built-in-apps` 不会自动为其他租户安装，也不会自动发布到生产。

版本 7 的发布信息与访问修复见[移除账号白名单](../../customer-validations/fuluote/weekly-operations/docs/app-v4/移除账号白名单.md)。移动端与先前真实租户验收见[界面精简记录](../../customer-validations/fuluote/weekly-operations/docs/app-v4/移动端与界面精简.md)。

## 复核要点

- 依赖安装后执行测试、类型检查、构建和源码校验；Manifest 应包含两个页面、`weekly-analyst` 及其读取依据、整理简报两个工具。
- 进入经理页检查管理二部人员、持证和超龄完整清单；切换部门时标题、数据与分析范围一起变化。
- 初次进入只显示建议问题；点击后才发送。切页签、部门、周次、打开依据和恢复历史都不应自动发起分析。
- 点信号或分析结果的“查看依据”应在同页显示数据；长保督导可以查两周原记录，再打开检查项。
- 不同已登录成员均能读取 PoC；当前界面不再显示跟进复查；历史人工记录不得被升级删除。
- 历史截图证明对应版本的实际检查，不替代修改后重验；实体手机和正式客户角色范围仍按项目文档的边界处理。
