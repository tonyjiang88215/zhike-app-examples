# 企企智客应用案例库（Zhike App Examples）

本仓库收录基于 `@77-zhike/app-sdk` 构建的企企智客业务应用案例源码，方便实施顾问、解决方案架构师及合作伙伴参考、演示与二次开发。

> **数据说明**：仓库中所有业务看板与场景 JSON 数据均已做脱敏/模拟处理，不包含真实客户、人员或财务明文信息。

## 案例一览

| 目录 | 案例名称 | 核心场景与亮点 |
| --- | --- | --- |
| [`qiqi-erp`](./qiqi-erp) | **企企 ERP 标准 App** | 客户双向同步、部门/人员按规则映射、客户详情中的合同/开票/回款经营视图，以及项目与经营工作台 |
| [`erx-operations`](./erx-operations) | **企企 ERX 经营工作台** | 纯 ERX 零配置示例（零 CRM 依赖、零 Workspace Scopes），基于个人身份换票与宿主直调免登实现多币种应收雷达、项目利润经营工作台与 AI 经营分析 |
| [`opportunity-quotes`](./opportunity-quotes) | **报价搭档** | 产品与服务目录管理，支持设备、分销、项目、周期四类模板计价、条款编辑、方案比较与报价助手 |
| [`presales-delivery`](./presales-delivery) | **售前交付 / 智客体验营** | 左侧会话 + 右侧多页签产物工作区，支持文档、Mermaid、图片与 PDF 协同审稿及自动调度结算 |
| [`feishu-minutes-next`](./feishu-minutes-next) | **飞书妙记** | 关联客户/商机的飞书会议预约、个人 OAuth 连接、Webhook 录制回调与定时自动归档 |
| [`security-weekly-operations`](./security-weekly-operations) | **安防/物业周经营看板** | 基于企企 `ai-gateway /erx/api/v1/graphql` 4 批参数化实时聚合的多角色周经营驾驶舱（人员、长保/临保项目、财务）与 AI 跨领域经营分析，含可配置 ERP 自定义 Schema 映射表 |
| [`lanzuo-operations`](./lanzuo-operations) | **上海蓝佐经营看板** | 项目经营看板（商机转化、收入毛利、现金流与单项目四维预算穿透）+ 5 大部门角色工作台 |

## 环境要求

- Node.js `>= 20`
- npm `>= 10`

## 快速开始

每个应用目录均为独立工程，进入对应案例目录安装依赖即可本地校验或构建：

```bash
cd opportunity-quotes
npm install
npm run typecheck
npm test
npm run build
```

> 各案例已配置公开 npm 包 `@77-zhike/app-sdk`（`0.2.0-d7b1.20`），可脱离主仓库独立安装。各应用的详细功能说明、配置路径及脚本命令，请查看对应子目录下的 `README.md`。
>
> **注意**：`feishu-minutes-next`、`security-weekly-operations`、`erx-operations` 等近期迭代案例使用了尚未发布到 npm 的新版 `@77-zhike/app-sdk` 能力（如 `kv.setIfAbsent`、`getUserConnection`、`getQiqiErpSession`、`openQiqiErpRecord`、`Button.size`、`SplitLayout.mainHidden` 等）；在对应新版 SDK 发布前，这些案例用于代码参考没问题，但本地执行 `tsc --noEmit` 会报类型缺失，待新版 SDK 发布后升级依赖版本即可。
