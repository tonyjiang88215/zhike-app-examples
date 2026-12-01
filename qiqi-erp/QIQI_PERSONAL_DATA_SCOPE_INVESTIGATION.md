# 企企 OpenAPI 个人身份数据权限排查单

> 整理日期：2026-09-26
>
> 环境：release-db 测试环境
>
> 目的：请企企研发确认个人 access token 调用 OpenAPI `/v2/list` 时，是否应执行当前人员的角色及单据数据权限。

## 1. 问题摘要

智客已成功通过 Workspace 管理员的 OIDC `id_token`，调用企企 IDPS `POST /admin/user-token` 换取指定企企人员的短期个人 `access_token`。

经 `userinfo` 和 token claims 双重核验，管理员与普通用户的身份确实不同；普通用户 token 中 `is_dev_manager=false`，没有回退或误用管理员 token。

但使用两枚 token 分别直接调用企企 OpenAPI `/v2/list`，查询同一客户下的 `Project` 和 `ArContract` 时，两名用户返回了完全相同的单据。普通用户仍能读到管理员名下的项目和合同。

因此当前需要企企侧协助确认的问题不是“是否成功换取个人 token”，而是：

1. `/admin/user-token` 签发的个人 access token 是否携带并应用该人员的角色及数据权限；
2. `/v2/list` 是否会按当前人员执行 `Project`、`ArContract` 的对象数据权限；
3. 当前结果属于缺少额外配置、既定的 OpenAPI 授权语义，还是 release-db 环境的权限执行问题。

## 2. 测试环境

| 项目 | 值 |
|---|---|
| 企企环境 | `release-db-aws-1` |
| 企业 | `财务/项目灰度0-单组织` |
| Tenant ID | `C0MQEQ505P70001` |
| IDPS Issuer | `https://test-clm-idps.e7link.com/idps` |
| OpenAPI Origin | `https://test-clm-openapi.e7link.com` |
| OAuth/OIDC Client ID | `qt3lfas3sywqxwzdsdgu2fapf` |

Client Secret、Workspace token、个人 token 均未写入本文。

## 3. 测试身份与角色

| 身份 | 企企人员 ID | 角色状态 | token 核验结果 |
|---|---|---|---|
| Workspace 管理员 | `LMJGE86424V00B9` | 管理员 | `userinfo.user_id=LMJGE86424V00B9`，`is_dev_manager=true` |
| 普通用户 | `NMML0T50ECG000G` | 仅保留“销售员” | `userinfo.user_id=NMML0T50ECG000G`，`is_dev_manager=false` |

普通用户的角色子表已经清空后重新读取确认，再只添加以下角色：

| 字段 | 值 |
|---|---|
| 角色名称 | 销售员 |
| 角色编码 | `SA-050` |
| 角色 ID | `U89R5361E6X008B` |
| 人员角色关系 ID | `TXGHDG6321P00BA` |

补充现象：使用普通用户登录企企前端后，访问角色管理和客户相关管理入口会被拒绝或返回 403，说明企企前端功能权限确实区分了该用户与管理员；但 OpenAPI 读取结果未体现预期的数据差异。

## 4. 受控测试数据

所有单据均归属于同一个客户，分别由两名人员持有，用来排除“查询了不同客户”或“单据负责人相同”的干扰。

### 客户

| 字段 | 值 |
|---|---|
| Customer ID | `0WDDDG6321P00AX` |
| 名称 | `个人身份验证-郭俊-0925-194436` |

### 项目

| 项目 ID | 项目编码 | 项目名称 | 负责人 ID |
|---|---|---|---|
| `P54DDG6321P0018` | `xmfl01111111000006` | `共享验证-郭俊项目` | `NMML0T50ECG000G` |
| `P54DDG6321P002M` | `xmfl01100104000008` | `同客异权-Tony项目` | `LMJGE86424V00B9` |

### 应收合同

| 合同 ID | 合同编码 | 合同名称 | 负责人 ID | 原币金额 |
|---|---|---|---|---:|
| `D64DDG6321P002W` | `CM80000006` | `共享验证-郭俊合同` | `NMML0T50ECG000G` | 11,111 |
| `D64DDG6321P0058` | `CM80000008` | `同客异权-Tony合同` | `LMJGE86424V00B9` | 33,333 |

## 5. 最小复现步骤

以下示例中的 token 均为占位符。请勿在群聊或工单中粘贴真实 token。

### 步骤一：换取普通用户个人 token

```http
POST https://test-clm-idps.e7link.com/idps/admin/user-token
Authorization: Bearer <workspace-id-token>
Content-Type: application/json

{"userId":"NMML0T50ECG000G"}
```

接口成功返回个人 `access_token`。

### 步骤二：核验个人身份

```http
GET https://test-clm-idps.e7link.com/idps/userinfo
Authorization: Bearer <delegated-access-token>
```

关键结果：

```json
{
  "tenant_id": "C0MQEQ505P70001",
  "user_id": "NMML0T50ECG000G"
}
```

个人 token 的关键 claims：

```json
{
  "iss": "https://test-clm-idps.e7link.com/idps",
  "tenant_id": "C0MQEQ505P70001",
  "aud": "qt3lfas3sywqxwzdsdgu2fapf",
  "scope": "offline_access openid",
  "is_dev_manager": false
}
```

管理员 token 与之对比：`user_id=LMJGE86424V00B9`、`is_dev_manager=true`，且两枚 token 的 `sub` 不同。

### 步骤三：使用普通用户 token 查询项目

```http
POST https://test-clm-openapi.e7link.com/v2/list
Authorization: Bearer <delegated-access-token>
Content-Type: application/json

{
  "json": "{\"objectType\":\"Project\",\"fields\":[\"id\",\"code\",\"name\",\"customerId\",\"ownerUserId\"],\"criteriaStr\":\"customerId = '0WDDDG6321P00AX'\",\"firstResult\":0,\"maxResult\":100,\"page\":true}"
}
```

### 步骤四：使用普通用户 token 查询合同

```http
POST https://test-clm-openapi.e7link.com/v2/list
Authorization: Bearer <delegated-access-token>
Content-Type: application/json

{
  "json": "{\"objectType\":\"ArContract\",\"fields\":[\"id\",\"code\",\"name\",\"customerId\",\"ownerUserId\",\"originAmount\"],\"criteriaStr\":\"customerId = '0WDDDG6321P00AX'\",\"firstResult\":0,\"maxResult\":100,\"page\":true}"
}
```

### 步骤五：使用管理员 token 重复步骤三、四

除 `Authorization` token 外，请求体保持完全相同，以便比较权限执行结果。

## 6. 实际结果

直接调用 OpenAPI 的结果如下，不经过智客缓存或前端聚合：

| token 身份 | Customer 数量 | Project 数量 | ArContract 数量 | 返回的单据 |
|---|---:|---:|---:|---|
| 管理员 `LMJGE86424V00B9` | 1 | 2 | 2 | 两个项目、两个合同 |
| 普通用户 `NMML0T50ECG000G` | 1 | 2 | 2 | 同样的两个项目、同样的两个合同 |

普通用户的响应中同时包含：

- 自己负责的项目 `P54DDG6321P0018`；
- 管理员负责的项目 `P54DDG6321P002M`；
- 自己负责的合同 `D64DDG6321P002W`；
- 管理员负责的合同 `D64DDG6321P0058`。

智客使用该个人 token 查询后也得到 `projectCount=2`、`contractCount=2`、`contractAmount=44,444`，与企企 OpenAPI 的原始结果一致。

## 7. 预期与实际差异

| 场景 | 预期 | 实际 |
|---|---|---|
| 普通用户核验身份 | 返回普通用户本人 | 符合预期 |
| 普通用户 token 管理员标记 | `is_dev_manager=false` | 符合预期 |
| 管理员查询同一客户 | 按管理员权限返回可见单据 | 返回 2 个项目、2 个合同 |
| 普通用户查询同一客户 | 只返回该用户按企企权限可见的单据 | 返回与管理员完全相同的 2 个项目、2 个合同 |
| 智客页面展示 | 忠实反映企企按个人权限返回的数据 | 忠实展示了 OpenAPI 返回的全部单据，但未形成用户差异 |

## 8. 已排除项

1. **人员映射错误**：`userinfo.user_id` 已核对为普通用户 `NMML0T50ECG000G`。
2. **错误复用 Workspace 管理员 token**：两枚 token 的 `sub`、`user_id` 和 `is_dev_manager` 均不同。
3. **换取接口失败后回退管理员身份**：换取成功，智客链路记录的认证来源为 delegated；实现为 fail closed，不存在回退逻辑。
4. **旧 token 或缓存结果**：已刷新 Workspace 凭据并重新换取个人 token，直接请求 `/v2/list`，结果不变。
5. **单据负责人没有区分**：两组项目和合同的 `ownerUserId` 明确不同。
6. **智客前端筛选、聚合或缓存问题**：跳过智客，直接调用企企 OpenAPI 仍返回相同结果。

## 9. 请企企研发确认

1. `POST /idps/admin/user-token` 返回的 access token，在 OpenAPI 中代表“指定人员身份”，还是仅代表“当前企业中的应用身份”？
2. 使用个人 access token 调用 `/v2/list` 时，是否应执行该人员的功能权限、角色权限和对象数据范围？
3. `Project`、`ArContract`、`Customer` 三类对象是否支持按当前人员执行数据权限？不同对象的规则是否一致？
4. 自建应用配置的对象权限，与当前人员的数据权限是取交集、取并集，还是只校验应用权限？
5. “销售员”角色是否还需要单独配置对象数据范围？如果需要，应在哪个入口配置，如何验证该配置已经对 OpenAPI 生效？
6. 调用 OpenAPI 时，是否还需要额外的 scope、header 或参数，才能启用当前用户的数据权限？
7. 如果 `/v2/list` 按设计不执行人员数据权限，企企是否提供官方接口，可按个人身份返回其在 ERP 前端能够看到的单据？
8. 如果当前行为不是预期行为，请协助确认是否为 release-db 版本问题，以及修复版本和可验证时间。

## 10. 建议企企侧重点检查的链路

```text
Workspace OIDC id_token
  -> IDPS /admin/user-token（目标 userId=NMML0T50ECG000G）
  -> 个人 access_token
  -> OpenAPI 鉴权解析出的 tenant_id / user_id / is_dev_manager
  -> Project、ArContract 的对象权限与数据范围计算
  -> /v2/list 查询条件或数据权限谓词
  -> 返回结果
```

建议在上述每一段记录脱敏后的 `tenant_id`、`user_id`、应用 ID、对象类型、命中的角色/数据范围规则和最终权限谓词，重点确认 OpenAPI 查询阶段是否丢失了个人 `user_id`，或只执行了应用对象授权而没有执行人员数据范围。

## 11. 验收标准

1. 普通用户 token 的 `userinfo.user_id` 仍为 `NMML0T50ECG000G`。
2. 普通用户查询同一客户时，只返回其按企企权限应当看到的项目和合同。
3. 管理员查询同一客户时，仍能返回管理员权限范围内的项目和合同。
4. 两名用户的 API 结果与各自在企企前端的可见单据一致。
5. 智客使用两名用户的个人 token 后，客户 Overview 和“合同与回款”Tab 展示出相应的权限差异。

## 12. 不建议的临时处理

不建议智客按 `ownerUserId = 当前人员` 在客户端或 App 内自行过滤。企企的真实数据权限可能还包含部门、团队、共享、协作人、项目成员、代理关系等规则，仅按负责人过滤会产生越权或漏数，也无法成为可信的权限边界。

正确的边界应是：企企 OpenAPI 按个人身份执行企企自身的数据权限，智客只展示企企已经授权返回的数据。

## 13. 相关官方说明

- [OpenID 与企业、用户身份](https://openapi.77hub.com/doc/open_id.html)
- [IDPS 接入说明](https://openapi.77hub.com/doc/case_doc/idps-manual.html)

上述文档能够说明 access token、企业和用户身份的关系，但目前未找到 `/v2/list` 是否执行 ERP 行级数据权限的明确说明，因此将其列为本排查单的核心确认项。
