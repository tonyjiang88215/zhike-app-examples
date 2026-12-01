# 本地自动调度与最终计量结算实测

日期：2026-10-27。真实宿主「企企智客体验营」，沿用本地已安装 App revision14 / generation10、原当前商机、用户已批准的本地安装管理员＋原销售角色。没有更新 App 权限、提交、推送或发布。

## 结果

标准 Scheduler 与两个 platform Worker 常驻。用户正常添加资料、保存和导出 PDF 后，原三段 loop 自动 intake / dispatch，Worker 自动执行，App 正常就绪；最终复验没有手工定向派发或直接调用 executor/结算 service。

| 最终复验 | Backend | 实际结果 |
|---|---|---|
| 客户沟通资料，5 个原文片段 | 5205560 | 自动整理并保存，原受理至完成约 5.64 秒 |
| 该资料真实用量结算 | 5205561 | 系统原结算任务成功，受理至入账约 8.51 秒，唯一 Charge / consume 分录 |
| 同一 Agent 再处理企业产品资料，2 个片段 | 5205562 | 自动整理并保存，约 3.32 秒；归属 company，前份仍为 customer |
| 该资料真实用量结算 | 5205563 | 自动使用正确优先级、原串行锁，受理至入账约 5.10 秒 |
| 仅改模拟标题后第 7 版 PDF | 5205564 | 自动执行约 6.35 秒，正常下载 5 页，保存版与文件关联 |

上述耗时来自本机小型模拟资料，不能作为大文件或并发吞吐承诺。

两份资料使用同一个 Main 实例（启动于 09:13:27 UTC）和同一个注册 Agent，未在两次之间重启。每份各 1 次真实模型 generation，均有 ai.background 确认用量、责任成员和已释放 background quota。原件/解析版本、不可变整理结果与 App 来源引用持久，重开显示 8 份资料全部可用。新增资料不自动改正文；原稿仍关联原 4 份来源，供后续明确修订使用。

## 常驻执行面

- Scheduler：原 `savior-scheduler`，本地端口 18110，planner/intake/dispatch 三段真实 loop 均运行，原 release hold 和 Billing readiness 保留。
- 文档/资料 Worker：原 `savior-worker --worker-profile platform --queue platform.app-documents.v1`，实例 local-app-documents-20261027，诊断 18135。
- 结算 Worker：同一标准 CLI，`--worker-profile platform --queue local.platform-credit-settlement.v1`，实例 local-credit-settlement-20261027，诊断 18136。
- 本地 Scheduler 只扫描租户 01KR55E99FJ8RZV9J7SK2EGSJJ 的 base.input_material.prepare、base.document.render、billing.settle_credit_usage。SQL 求交先于 limit/lock，dispatch 单项取锁也遵守范围。默认未配置时沿原完整扫描；格式缺损、空/通配列表、无效租户、非 development 或非本机 truthloop 数据库拒绝启动，不能回退全量。
- 当前允许的三类均为事件任务，本机使用原可选 periodic preflight 关闭配置；没有 eligible periodic。不是关闭执行身份、商业准入、租约或数据库检查。原 release hold 初始就为显式 false，恢复自动执行没有弱化 fail-closed。
- 两个实际 Worker 装配日志均为 platform，无 CRM manifest；资料/PDF 通过原签名 HTTP 请求 Main owning 服务，当前成员及安装/文件权限仍重验。Main 正常保留 CRM 宿主能力。

资料和 PDF 仍以原当前成员执行，tenant_required / revision1 准入未改；Billing 后结算沿原 system 身份与 system_exempt / revision2，不把后台结算身份说成销售成员。Charge 的用量责任成员仍为原用户。三个执行入口均有真实 lease owner、心跳和 terminal task run / PG job 状态。

## 两个实测问题与修复

1. 队列隔离不等于锁隔离。原 Procrastinate fetch 函数还会检查其他队列中同锁更早的 todo。本机有 5 条旧 shared.heavy 结算任务，阻挡本轮新队列。保留 tenant_task_serial、原租约及旧任务状态，只在原精确结算 routing rule 将本地优先级改为 high。最初 12 条已入队项一次性调整 priority，锁、payload、状态不改；原 retry API 对 todo 拒绝且未更新，失败记录保留。该恢复不是常驻执行器，也没有手动结算；之后的新用量正常由原 Scheduler 自动赋予 priority10 并由标准 Worker 执行。真实 PG 测试同时证明高优先级不会越过 doing 中的同锁任务。
2. 资料工具闭包缓存了第一份请求的 state。复用 Agent 后，模型提交写入旧字典，当前任务仍 captured=None，出现 material_analysis_incomplete。先补“同一个工具、两个不同段落集合”的异步复现，旧代码稳定失败；改为工具执行时从原 ContextVar 取当前 state。没有换模型、强制工具参数或增加提示词。真实两次连续整理的用途和段落集合正确分离，前一份不可变结果不被后次覆盖。两次失败任务/真实消耗保留，没有把模型 completed 当成资料成功。

补充安全诊断只记录 preparation ID 与受控 reason code，不记录上传原文、模型输出、签名或凭据。

## 最终结算实物

本轮实际新增 5 条模型 Raw Usage（含 2 次失败整理的真实消耗），加此前已确认未结算的 11 条，共 16 条已生成 posted Charge。每条用量唯一一笔，16 笔 consume Ledger 与 Allocation 对应，客户实际扣减合计 22,191,430 microcredits，流水合计 -22,191,430，平台承担 0；全部符合 calculated = customer_debited + platform_covered。这是本机测试积分，不是外部支付。

修复后的两份资料分别扣减 24,530 / 41,070 microcredits。没有把失败的模型成本隐藏成零，也没有对同一用量重复扣记。当前目标三类 pending_intake 和 pending_dispatch 都为 0；PDF 使用定稿 HTML，无新增模型调用。

真实错签名返回 401，真实已失效租约返回 403；前后模型 Raw Usage 仍为 5 条、当前租户 Charge 总数仍为 46（原 30＋本轮 16）。重开资料和复用原 PDF 不新增模型或 Charge。

## PDF 与版本

第 6、7 版均由真实自动调度生成。最终文件：`output/pdf/presales-automatic-settlement-20261027/售前方案-第7版.pdf`。

SHA256：adb87bad7b33e1f4bef81e1efae96a47f11ad1b65b97b29c8e5de818bbb2b7e0。

第7版 artifact 为 doc-15-0，document job 为 01M5YAC7VG7E52CY2WZBFQRJ48。下载 bytes 等于附件服务文件，PDF index 的 artifactId/sourceHash/pdfHash 一致；冻结 HTML 精确等于保存版编译。5 页逐页查看，130 个文字单元零遗漏；提取排除页底40pt页码，明确处理 PDF 字形 ⻆/角 等价。表格、流程 SVG、列表沿用原稿，前六版完全不变，正文结构/业务文字/原来源集合不变。末页留白仍沿用原排版，本轮不扩大为版式优化。

预览入口反馈“已打开 PDF”；工具未读取 blob 内的 PDF 查看器，不以该反馈代替可读性验证，实际下载同 bytes 并渲染逐页检查。截图位于 `.artifacts/presales-delivery-app/automatic-settlement-20261027/`。

## 隔离、备份与恢复

事前保存完整 Billing schema 归档、pg_restore 清单及 SHA256，同时备份目录、账本和调度投影；目录 `.local-runtime/backups/automatic-settlement-20261027T085142Z/`。Billing 归档 2,110,148 bytes，SHA256 a331a7036080bab369d2e302c2f943e2684f5d5524e35858e03f6efb410e879d。原完整库归档保留，没有 schema 或 migration。

事后逐行只读对照：234,215 条其他信封、629,594 条其他 intent、1,426 条 periodic、140,106 条原后端任务投影全部不变。原 30 条 Charge、原 Allocation/Ledger 不变，仅追加实际新结算。旧 5 条跨队列锁阻塞任务未搬移、取消或执行；其他 CRM/Automation/通知/历史队列不消费，不改其 enabled 或 periodic status。

暂停当前自动链路：只停止本轮标准 Scheduler 和结算 Worker，原资料/PDF Worker及其他宿主保持。恢复前一执行面：对照私有 before.json 恢复 billing.settle_credit_usage 的原 queue policy，按 priority-recovery-before.json 恢复原 routing priority，并恢复原 hold 值；保留队列历史、备份和新记账事实，不自动覆盖数据库或反向修改 Charge/Ledger。私有 env 与备份不作为提交产物；常驻链路只需要已配置的标准服务，不运行任何临时派发/执行脚本。

## 自动化与未覆盖项

- 调度相关组合 48 项通过；最终聚焦组合 27 项通过（资料16、本地范围10、真实跨队列串行锁1）。新闭包复用测试红转绿，标准 app 向三段 loop 接线、越界 intent/tenant、坏配置拒绝、原 hold、实际 PG 状态持久化均覆盖。
- Billing 任务单测7项、真实 PG 幂等/并发余额守恒/缺费率拒绝3项通过。隔离测试残留新正式费率种子导致冲突，已在仅允许随机 billing_processor_* 测试库的 fixture 中清理完整种子；不清理本机 truthloop 或生产费率；另有3项负例证明本机真实库、非专用库及远程地址在建立清理连接前即被拒绝。
- 两个旧 planner 用例把迁移内置的额外 periodic 计入“应只有1条”，以及一个旧 Billing RLS 用例仍使用已废弃 company_intelligence.query，扩大回归失败记录保留；没有修改产品逻辑来迁就这些旧用例，未声称全仓回归全部通过。旧测试用运行角色写 task catalog 的两处 fixture 已改用原初始化角色，不扩大数据库权限。
- Ruff、diff 检查和 OpenSpec 校验收尾执行。没有前端源码/契约变化，不重复全前端类型测试；本轮通过真实已安装 UI 验证。

可能出错点及对应保护：本地配置为空→拒绝；漏接某loop/先limit→真实PG范围测试；旧队列同锁→真实高优先级/doing串行测试；Agent缓存旧state→复用工具测试及同进程真实5/2片段；撤权/错租约→原资料自动化及真实401/403；重复结算→PG幂等/并发和唯一Charge实物；错PDF版本→源码/文字/bytes/index/旧版本联合核对。

三项自审：没有新增业务实体、知识库或审批；只补本地资料/PDF/结算主线；复用插件、原事务、RLS、身份、租约、计量和 Billing 分录，未改写第三方依赖实现。Verification Registry 复用既有资料/Worker与 Billing FIT；建议后续将“常驻扫描范围＋跨队列串行锁”及“复用 Agent 的请求状态隔离”提取到 `harness/docs/verification/` 与 `backend-agent-design.md`，限上述已验边界。未经确认不修改共享 Harness、Skill 或 CLI。
