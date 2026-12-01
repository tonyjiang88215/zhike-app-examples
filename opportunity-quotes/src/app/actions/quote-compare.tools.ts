import { defineTool } from '@77-zhike/app-sdk/server';
import { quoteActions } from '../../server/quote-actions-runtime.js';
import { quoteActionOutput, catalogActionOutput } from '../../server/quote-action-output.js';
import type { CompareInput } from '../../server/quote-actions.js';
export default defineTool({
 key: "quote-compare", name: "报价搭档｜比较准确版本与已发基准",
 description: "比较两份已存报价。必须先读comparison.amountComparable；false时只能并列两份总额并说明reasons，不得自行相减、计算降幅或宣称降价/成本下降；范围或周期变化不等于同口径价格下降。只解释当前工具实际返回的差异，不能另用读取快照绕过此限制。currentRecordId加baselineRecordId，或baseline=previous沿真实来源链找前版；baseline=sent只使用有效手工发送登记，recipient用于缩小登记范围。missing-sent或ambiguous-sent须澄清，不能把最近保存当已发。歧义候选可用sentId再次核验；App链接也逐次重验。返回真实差异ID与前后原文，不接受模型提供金额或差异。不同比种、客户/商机或周期不可比时不返回deltaCents，只并列核对原因。不修改报价或页面任务。",
 inputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "currentRecordId": {
      "type": "string",
      "maxLength": 100
    },
    "baselineRecordId": {
      "type": "string",
      "maxLength": 100
    },
    "baseline": {
      "type": "string",
      "enum": [
        "previous",
        "sent"
      ]
    },
    "recipient": {
      "type": "string",
      "maxLength": 160
    },
    "sentId": {
      "type": "string",
      "maxLength": 100
    },
    "subject": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "object": {
          "type": "string",
          "enum": [
            "accounts",
            "opportunities"
          ]
        },
        "recordId": {
          "type": "string",
          "maxLength": 100
        }
      },
      "required": [
        "object",
        "recordId"
      ]
    }
  },
  "required": [
    "currentRecordId"
  ]
},
 outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "currentCurrency": {
      "type": "string",
      "enum": [
        "CNY",
        "USD"
      ]
    },
    "baselineCurrency": {
      "type": "string",
      "enum": [
        "CNY",
        "USD"
      ]
    },
    "status": {
      "type": "string",
      "maxLength": 40
    },
    "comparison": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "amountComparable": {"type": "boolean", "description": "金额能否按同一口径比较。false时只并列金额并解释reasons，禁止自行计算差额、降幅或宣称降价；不影响核对真实范围和条款差异。"},
        "kind": {
          "type": "string",
          "maxLength": 30
        },
        "left": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "id": {
              "type": "string",
              "maxLength": 100
            },
            "label": {
              "type": "string",
              "maxLength": 500
            },
            "savedAt": {
              "type": "string",
              "maxLength": 40
            },
            "opportunityId": {
              "type": "string",
              "maxLength": 100
            },
            "customerId": {
              "type": "string",
              "maxLength": 100
            }
          },
          "required": []
        },
        "right": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "id": {
              "type": "string",
              "maxLength": 100
            },
            "label": {
              "type": "string",
              "maxLength": 500
            },
            "savedAt": {
              "type": "string",
              "maxLength": 40
            },
            "opportunityId": {
              "type": "string",
              "maxLength": 100
            },
            "customerId": {
              "type": "string",
              "maxLength": 100
            }
          },
          "required": []
        },
        "currency": {
          "type": "string",
          "enum": [
            "CNY",
            "USD"
          ]
        },
        "leftTotalCents": {
          "type": "string",
          "maxLength": 80
        },
        "rightTotalCents": {
          "type": "string",
          "maxLength": 80
        },
        "deltaCents": {
          "type": "string",
          "maxLength": 80
        },
        "reasons": {
          "type": "array",
          "maxItems": 20,
          "items": {
            "type": "string",
            "maxLength": 500
          }
        },
        "changes": {
          "type": "array",
          "maxItems": 300,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "id": {
                "type": "string",
                "maxLength": 32
              },
              "path": {
                "type": "string",
                "maxLength": 200
              },
              "label": {
                "type": "string",
                "maxLength": 500
              },
              "before": {
                "type": "string",
                "maxLength": 8192
              },
              "after": {
                "type": "string",
                "maxLength": 8192
              },
              "beforeTruncated": {
                "type": "boolean"
              },
              "afterTruncated": {
                "type": "boolean"
              }
            },
            "required": [
              "id",
              "path",
              "label",
              "before",
              "after"
            ]
          }
        },
        "insights": {
          "type": "array",
          "maxItems": 300,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "changeId": {
                "type": "string",
                "maxLength": 32
              },
              "importance": {
                "type": "string",
                "maxLength": 20
              },
              "reason": {
                "type": "string",
                "maxLength": 800
              }
            },
            "required": []
          }
        },
        "source": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "id": {
              "type": "string",
              "maxLength": 100
            },
            "recordId": {
              "type": "string",
              "maxLength": 100
            },
            "recipient": {
              "type": "string",
              "maxLength": 160
            },
            "channel": {
              "type": "string",
              "maxLength": 30
            },
            "occurredOn": {
              "type": "string",
              "maxLength": 10
            },
            "period": {
              "type": "string",
              "maxLength": 20
            },
            "status": {
              "type": "string",
              "maxLength": 20
            },
            "source": {
              "type": "string",
              "maxLength": 30
            },
            "confirmedAt": {
              "type": "string",
              "maxLength": 40
            },
            "confirmedBy": {
              "type": "string",
              "maxLength": 100
            },
            "versionLabel": {
              "type": "string",
              "maxLength": 500
            },
            "voidedAt": {
              "type": "string",
              "maxLength": 40
            },
            "voidedBy": {
              "type": "string",
              "maxLength": 100
            }
          },
          "required": []
        },
        "coverage": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "totalChanges": {
              "type": "integer",
              "minimum": 0
            },
            "returnedChanges": {
              "type": "integer",
              "minimum": 0
            },
            "complete": {
              "type": "boolean"
            }
          },
          "required": [
            "totalChanges",
            "returnedChanges",
            "complete"
          ]
        }
      },
      "required": [
        "kind",
        "left",
        "right",
        "currency",
        "leftTotalCents",
        "rightTotalCents",
        "reasons",
        "changes",
        "insights"
      ]
    },
    "currentRecordId": {
      "type": "string",
      "maxLength": 100
    },
    "baselineRecordId": {
      "type": "string",
      "maxLength": 100
    },
    "sentId": {
      "type": "string",
      "maxLength": 100
    },
    "candidates": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string",
            "maxLength": 100
          },
          "recordId": {
            "type": "string",
            "maxLength": 100
          },
          "recipient": {
            "type": "string",
            "maxLength": 160
          },
          "channel": {
            "type": "string",
            "maxLength": 30
          },
          "occurredOn": {
            "type": "string",
            "maxLength": 10
          },
          "period": {
            "type": "string",
            "maxLength": 20
          },
          "status": {
            "type": "string",
            "maxLength": 20
          },
          "source": {
            "type": "string",
            "maxLength": 30
          },
          "confirmedAt": {
            "type": "string",
            "maxLength": 40
          },
          "confirmedBy": {
            "type": "string",
            "maxLength": 100
          },
          "versionLabel": {
            "type": "string",
            "maxLength": 500
          },
          "voidedAt": {
            "type": "string",
            "maxLength": 40
          },
          "voidedBy": {
            "type": "string",
            "maxLength": 100
          }
        },
        "required": []
      }
    }
  },
  "required": [
    "status"
  ]
},
 aiExposure: {"effect": "query", "subjectTypes": ["accounts", "opportunities"], "usage": "用户要求版本差异、和前版比较、金额或条款变化时必须使用本能力；比较两份准确保存版本或真实前版、已发基准，返回确定性差异和金额可比性。", "limitations": "无登记或多份已发基准时须确认；不能以最近保存冒充已发，不同口径只并列核对，不修改报价或登记。", "subjectInput": "subject"},
 toolRenderer: { key: "quote-comparison", showByDefault: true },
 async execute(input: CompareInput) { return quoteActionOutput(await quoteActions().compare(input)); },
});
