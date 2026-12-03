import { defineTool } from '@77-zhike/app-sdk/server';
import { readCustomerBusinessAction } from '../../server/read-customer-business-action.js';
import type { CustomerBusinessInput } from '../../server/customer-business-action.js';

export default defineTool({
  key: 'customer-business', name: '企企客户经营',
  description: '读取一个企企 ERP 客户的应收合同、开票、回款和财务概况。先用企企客户名称或编码定位候选，确认后传入 customerReference（企企 Customer.id）；forceRefresh 默认 false，level 默认 summary（涉及收入、开票、应收账款或投入时用 financial）。结果中的缺口不是零，成本不全不能计算完整利润。',
  inputSchema: {
    "type": "object",
    "properties": {
      "customerQuery": {
        "type": "string",
        "maxLength": 100,
        "description": "企企 ERP 客户名称或编码；模糊或多条结果需先请用户确认。"
      },
      "customerReference": {
        "type": "string",
        "maxLength": 100,
        "pattern": "^[A-Za-z0-9_-]{1,100}$",
        "description": "仅使用本 Action 返回候选中经用户确认的 reference（企企客户 ID）。"
      },
      "level": {
        "type": "string",
        "enum": ["summary", "financial"],
        "description": "默认 summary；涉及收入、开票、应收账款或投入时用 financial。"
      },
      "forceRefresh": {
        "type": "boolean",
        "description": "默认 false；用户要求实时或重新读取时为 true。"
      },
      "show": {
        "type": "boolean",
        "description": "默认 true；内部补充取数可为 false。"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  outputSchema: {
  "type": "object",
  "properties": {
    "status": {
      "type": "string",
      "enum": [
        "ready",
        "needs-selection",
        "not-found",
        "not-visible"
      ]
    },
    "customer": {
      "type": "object",
      "properties": {
        "recordId": {
          "type": "string",
          "maxLength": 100
        },
        "name": {
          "type": "string",
          "maxLength": 200
        }
      },
      "required": [
        "recordId",
        "name"
      ],
      "additionalProperties": false
    },
    "candidates": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "reference": {
            "type": "string",
            "maxLength": 100
          },
          "name": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "reference",
          "name"
        ],
        "additionalProperties": false
      }
    },
    "level": {
      "type": "string",
      "enum": [
        "summary",
        "financial"
      ]
    },
    "asOfDate": {
      "type": "string",
      "maxLength": 32
    },
    "capturedAt": {
      "type": "string",
      "maxLength": 64
    },
    "cacheHit": {
      "type": "boolean"
    },
    "costComplete": {
      "type": "boolean",
      "const": false
    },
    "currencyCode": {
      "type": "string",
      "maxLength": 12
    },
    "projectCount": {
      "type": "integer",
      "minimum": 0
    },
    "contractCount": {
      "type": "integer",
      "minimum": 0
    },
    "contractAmount": {
      "type": "number"
    },
    "invoicedAmount": {
      "type": "number"
    },
    "receivedAmount": {
      "type": "number"
    },
    "outstandingAmount": {
      "type": "number"
    },
    "overdueAmount": {
      "type": "number"
    },
    "warnings": {
      "type": "array",
      "maxItems": 16,
      "items": {
        "type": "string",
        "maxLength": 600
      }
    },
    "financial": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "properties": {
          "currencyCode": {
            "type": "string",
            "maxLength": 12
          },
          "income": {
            "type": "number"
          },
          "invoice": {
            "type": "number"
          },
          "receipt": {
            "type": "number"
          },
          "ledgerNet": {
            "type": "number"
          }
        },
        "required": [
          "currencyCode"
        ],
        "additionalProperties": false
      }
    },
    "sharedProjectCount": {
      "type": "integer",
      "minimum": 0
    },
    "unassignedIncomeCount": {
      "type": "integer",
      "minimum": 0
    },
    "projects": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 200
          },
          "shared": {
            "type": "boolean"
          },
          "ownershipUnknown": {
            "type": "boolean"
          },
          "currencies": {
            "type": "array",
            "maxItems": 20,
            "items": {
              "type": "object",
              "properties": {
                "currencyCode": {
                  "type": "string",
                  "maxLength": 12
                },
                "knownInvestment": {
                  "type": "number",
                  "description": "缺失来源未计入的已知投入小计，不能当完整成本或利润。"
                },
                "hours": {
                  "type": "number"
                },
                "laborUnpriced": {
                  "type": "boolean"
                }
              },
              "required": [
                "currencyCode",
                "knownInvestment",
                "hours",
                "laborUnpriced"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "name",
          "shared",
          "ownershipUnknown",
          "currencies"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "status"
  ],
  "additionalProperties": false
},
  aiExposure: {
    effect: 'query',
    subjectTypes: [],
    usage: '查询企企 ERP 客户的应收合同、开票、回款与项目财务概况。',
    limitations: '仅当前成员在企企 ERP 中可见的数据；名称歧义须先确认，不回退管理员凭据，不提供完整客户利润。',
  },
  toolRenderer: { key: 'customer-business', showByDefault: true, dedupeBy: 'customer.recordId' },
  async execute(input: CustomerBusinessInput) { return JSON.parse(JSON.stringify(await readCustomerBusinessAction(input))); },
});
