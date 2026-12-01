import { defineTool } from '@77-zhike/app-sdk/server';
import { quoteActions } from '../../server/quote-actions-runtime.js';
import { quoteActionOutput, catalogActionOutput } from '../../server/quote-action-output.js';
import type { CatalogInput } from '../../server/quote-actions.js';
export default defineTool({
 key: "catalog-query", name: "报价搭档｜查询产品服务目录与标准价格",
 description: "按1–5个名称queries查可用目录候选；已有真实recordId可传expectedRevision核验。返回真实itemId、recordId/revision、规格、计价和价格；结果basis原样用于新方案试算，新目录需把引用作为catalogReferences。按名称、编码或需求查候选；未命中只表示本次未查到，不得宣称全目录不存在。候选不保证技术适用，缺价不是免费，不代表库存或历史成交价。当前规格存于JSON，不支持全目录精确规格筛选，传规格条件会明确拒绝；可先按名称查候选后核对实际规格。读目录不写入选品或草稿。",
 inputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "queries": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "string",
        "maxLength": 160
      }
    },
    "recordId": {
      "type": "string",
      "maxLength": 100
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 0
    },
    "cursor": {
      "type": "string",
      "maxLength": 8192
    }
  },
  "required": []
},
 outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "status": {
      "type": "string",
      "maxLength": 40
    },
    "items": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "itemId": {
            "type": "string",
            "maxLength": 80
          },
          "recordId": {
            "type": "string",
            "maxLength": 100
          },
          "revision": {
            "type": "integer",
            "minimum": 0
          },
          "mode": {
            "type": "string",
            "maxLength": 30
          },
          "currency": {
            "type": "string",
            "maxLength": 3
          },
          "free": {
            "type": "boolean"
          },
          "code": {
            "type": "string",
            "maxLength": 160
          },
          "id": {
            "type": "string",
            "maxLength": 80
          },
          "name": {
            "type": "string",
            "maxLength": 160
          },
          "description": {
            "type": "string",
            "maxLength": 8192
          },
          "unit": {
            "type": "string",
            "maxLength": 32
          },
          "quantity": {
            "type": "string",
            "maxLength": 16
          },
          "price": {
            "type": "string",
            "maxLength": 16
          },
          "discount": {
            "type": "string",
            "maxLength": 16
          },
          "kind": {
            "type": "string",
            "maxLength": 20
          },
          "included": {
            "type": "boolean"
          },
          "tier": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "minimum": {
                "type": "string",
                "maxLength": 16
              },
              "threshold": {
                "type": "string",
                "maxLength": 16
              },
              "abovePrice": {
                "type": "string",
                "maxLength": 16
              }
            },
            "required": []
          },
          "specifications": {
            "type": "array",
            "maxItems": 40,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "fieldSlug": {
                  "type": "string",
                  "maxLength": 50
                },
                "label": {
                  "type": "string",
                  "maxLength": 50
                },
                "type": {
                  "type": "string",
                  "enum": [
                    "text",
                    "number",
                    "boolean"
                  ]
                },
                "unit": {
                  "type": "string",
                  "maxLength": 32
                },
                "value": {
                  "type": "string",
                  "maxLength": 8192
                },
                "truncated": {
                  "type": "boolean"
                }
              },
              "required": []
            }
          },
          "specificationCoverage": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "totalSpecifications": {
                "type": "integer",
                "minimum": 0
              },
              "returnedSpecifications": {
                "type": "integer",
                "minimum": 0
              },
              "complete": {
                "type": "boolean"
              }
            }
          }
        },
        "required": []
      }
    },
    "basis": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "recordId": {
          "type": "string",
          "maxLength": 100
        },
        "snapshotFingerprint": {
          "type": "string",
          "maxLength": 64
        },
        "catalogRevision": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "catalogRevision"
      ]
    },
    "pages": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "query": {
            "type": "string",
            "maxLength": 160
          },
          "nextCursor": {
            "type": "string",
            "maxLength": 8192
          },
          "resultScope": {
            "type": "string",
            "maxLength": 80
          },
          "retrievalStatus": {
            "type": "string",
            "maxLength": 80
          }
        },
        "required": []
      }
    },
    "specifications": {
      "type": "array",
      "maxItems": 40,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "fieldSlug": {
            "type": "string",
            "maxLength": 50
          },
          "label": {
            "type": "string",
            "maxLength": 50
          },
          "type": {
            "type": "string",
            "maxLength": 10
          },
          "unit": {
            "type": "string",
            "maxLength": 32
          }
        },
        "required": []
      }
    },
    "resultScope": {
      "type": "string",
      "maxLength": 80
    },
    "nextCursor": {
      "type": "string",
      "maxLength": 8192
    },
    "confirmed": {
      "type": "boolean"
    },
    "notice": {
      "type": "string",
      "maxLength": 1000
    }
  },
  "required": [
    "status",
    "items",
    "basis"
  ]
},
 aiExposure: {"effect": "query", "subjectTypes": [], "usage": "检索企业可用产品服务目录候选及标准价格、规格和计价依据；用于选品和核对标准价。", "limitations": "候选不代表技术适用、库存、交期或历史成交价；不修改目录或报价，也不把有限候选称为完整目录。"},
 async execute(input: CatalogInput) { return catalogActionOutput(await quoteActions().query(input)); },
});
