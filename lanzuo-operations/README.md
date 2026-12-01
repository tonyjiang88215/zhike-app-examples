# 上海蓝佐经营看板 App（PoC）

面向上海蓝佐电子科技有限公司的内置 JSON PoC 验证应用，拆分为两个独立导航页面：

1. **项目经营看板**（`src/app/pages/project-overview/page.tsx`）：提供老板与 PMO 视角的商机转化、四大存货映射收入分类、实绩毛利偏离、现金流曲线与在管项目矩阵，支持点击任意项目穿透至**单项目计划时间线与四维预算执行页**。
2. **部门经营工作台**（`src/app/pages/department-workspace/page.tsx`）：支持切换**市场销售中心、供应链与 PMC、技术服务与 IHE、仓库与关务物流、财务中心** 5 个按角色权限隔离的部门工作台，联动切换本部门 KPI、可视化图表、跨项目 WBS 待办与专项管理台账。

## 本地构建与校验

```bash
cd built-in-apps/lanzuo-operations
npm install
npm test
npm run typecheck
npm run build
npm run validate
```

PoC 数据全部由 `src/data/*.json` 提供，不请求外部 ERP/U8 接口，无需开放平台 API Scope。
