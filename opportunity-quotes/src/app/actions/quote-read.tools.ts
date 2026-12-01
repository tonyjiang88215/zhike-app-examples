import { defineTool } from '@77-zhike/app-sdk/server';
import { quoteActions } from '../../server/quote-actions-runtime.js';
import { quoteActionOutput, catalogActionOutput } from '../../server/quote-action-output.js';
import type { ReadInput } from '../../server/quote-actions.js';
export default defineTool({
 key: "quote-read", name: "报价搭档｜读取已保存报价与版本",
 description: "读取当前成员已保存报价，不依赖打开App或活动草稿。operation=list列摘要，read读准确recordId与完整业务快照，versions读真实来源链；read/versions必须使用真实recordId。当前客户/商机范围由Host注入，列表在查询前过滤。quote为明确的报价业务字段，包含真实行ID、金额、条款与覆盖范围（金额为整数分字符串）；basis原样用于后续试算。最近保存不代表已发送。list的pending只是保存未完成，不得选作已保存初版或最新版；read必须排除pending。用户要求版本差异时使用quote-compare，不靠两次read自行推断完整差异，不把未核对的条款说成相同。无月费时quote省略months，内部默认值不是合同周期。pending与越成员版本拒绝。read成功时应用报价单会直接展示，最终回答简短概括状态与关键金额，不重复整份明细；行净额是未税金额。monthly的quantity是每月份数，billingPeriodMonths才是月数；netCents为每月净额，fullTermNetCents为全期净额，直接使用不得重算或把每月份数说成月数。保存时间直接使用savedAtDisplay，不把UTC当本地时间。打开入口已由报价单卡片提供；本工具不交付可拼接URL，最终回答不要额外输出Markdown链接、CRM引用或页面路径。recordId是App记录引用，不是内置CRM报价对象。",
 inputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "operation": {
      "type": "string",
      "enum": [
        "list",
        "read",
        "versions"
      ]
    },
    "recordId": {
      "type": "string",
      "maxLength": 100
    },
    "cursor": {
      "type": "string",
      "maxLength": 8192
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
    "operation"
  ]
},
 outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "status": {
      "type": "string",
      "maxLength": 40
    },
    "scope": {
      "type": "string",
      "maxLength": 40
    },
    "meaning": {
      "type": "string",
      "maxLength": 100
    },
    "items": {
      "type": "array",
      "maxItems": 24,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "recordId": {
            "type": "string",
            "maxLength": 100
          },
          "title": {
            "type": "string",
            "maxLength": 160
          },
          "currency": {
            "type": "string",
            "enum": [
              "CNY",
              "USD"
            ]
          },
          "totalCents": {
            "type": "string",
            "maxLength": 80
          },
          "savedAtDisplay": {"type": "string", "maxLength": 80, "description": "北京时间的保存时间，面向用户展示直接使用本字段。"},
        "savedAt": {
            "type": "string",
            "maxLength": 40
          },
          "opportunityId": {
            "type": "string",
            "maxLength": 100
          },
          "opportunityName": {
            "type": "string",
            "maxLength": 500
          },
          "state": {
            "type": "string",
            "enum": [
              "ready",
              "pending"
            ]
          }
        },
        "required": []
      }
    },
    "nextCursor": {
      "type": "string",
      "maxLength": 8192
    },
    "version": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "recordId": {
          "type": "string",
          "maxLength": 100
        },
        "title": {
          "type": "string",
          "maxLength": 160
        },
        "currency": {
          "type": "string",
          "enum": [
            "CNY",
            "USD"
          ]
        },
        "totalCents": {
          "type": "string",
          "maxLength": 80
        },
        "savedAtDisplay": {"type": "string", "maxLength": 80, "description": "北京时间的保存时间，面向用户展示直接使用本字段。"},
        "savedAt": {
          "type": "string",
          "maxLength": 40
        },
        "opportunityId": {
          "type": "string",
          "maxLength": 100
        },
        "opportunityName": {
          "type": "string",
          "maxLength": 500
        },
        "state": {
          "type": "string",
          "enum": [
            "ready",
            "pending"
          ]
        }
      },
      "required": []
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
    "quote": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "title": {
          "type": "string",
          "maxLength": 160
        },
        "currency": {
          "type": "string",
          "enum": [
            "CNY",
            "USD"
          ]
        },
        "mode": {
          "type": "string",
          "maxLength": 30
        },
        "validUntil": {
          "type": "string",
          "maxLength": 10
        },
        "taxPercent": {
          "type": "string",
          "maxLength": 16
        },
        "months": {
          "type": "string",
          "maxLength": 2
        },
        "volumeMode": {
          "type": "string",
          "enum": [
            "all",
            "graduated"
          ]
        },
        "totalCents": {
          "type": "string",
          "maxLength": 80
        },
        "baseCents": {
          "type": "string",
          "maxLength": 80
        },
        "taxCents": {
          "type": "string",
          "maxLength": 80
        },
        "onceCents": {
          "type": "string",
          "maxLength": 80
        },
        "monthlyCents": {
          "type": "string",
          "maxLength": 80
        },
        "discountCents": {
          "type": "string",
          "maxLength": 80
        },
        "lines": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "id": {
                "type": "string",
                "maxLength": 80
              },
              "catalogItemId": {
                "type": "string",
                "maxLength": 80
              },
              "catalogRecordId": {
                "type": "string",
                "maxLength": 100
              },
              "catalogRevision": {
                "type": "integer",
                "minimum": 0
              },
              "name": {
                "type": "string",
                "maxLength": 160
              },
              "description": {
                "type": "string",
                "maxLength": 1000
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
                "enum": [
                  "once",
                  "monthly",
                  "tier"
                ]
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
              "netCents": {
                "type": "string",
                "description": "未税行净额，整数分；monthly为每月净额，不能当全期金额。",
                "maxLength": 80
              },
              "fullTermNetCents": {"type": "string", "maxLength": 80, "description": "未税全期行金额，整数分；月费已乘billingPeriodMonths，不再乘quantity或周期。"},
              "billingPeriodMonths": {"type": "string", "maxLength": 16, "description": "仅monthly的合同月数；quantity是每月份数，不是服务月数。"}
            },
            "required": [
              "id",
              "name",
              "quantity",
              "price",
              "kind",
              "included"
            ]
          },
          "maxItems": 20
        },
        "payments": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "name": {
                "type": "string",
                "maxLength": 160
              },
              "percent": {
                "type": "string",
                "maxLength": 16
              },
              "amountCents": {
                "type": "string",
                "maxLength": 80
              }
            },
            "required": []
          },
          "maxItems": 5
        },
        "terms": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "delivery": {
              "type": "string",
              "maxLength": 3000
            },
            "warranty": {
              "type": "string",
              "maxLength": 3000
            },
            "note": {
              "type": "string",
              "maxLength": 3000
            },
            "internalNote": {
              "type": "string",
              "maxLength": 3000
            },
            "deliverables": {
              "type": "string",
              "maxLength": 3000
            },
            "acceptance": {
              "type": "string",
              "maxLength": 3000
            },
            "exclusions": {
              "type": "string",
              "maxLength": 3000
            }
          },
          "required": []
        },
        "serviceContract": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "start": {
              "type": "string",
              "maxLength": 10
            },
            "billing": {
              "type": "string",
              "enum": [
                "monthly",
                "quarterly",
                "annual",
                "prepaid"
              ]
            },
            "quota": {
              "type": "string",
              "maxLength": 3000
            },
            "overage": {
              "type": "string",
              "maxLength": 1000
            },
            "renewal": {
              "type": "string",
              "maxLength": 1000
            }
          },
          "required": []
        },
        "projectItems": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "lineId": {
                "type": "string",
                "maxLength": 80
              },
              "basis": {
                "type": "string",
                "enum": [
                  "quantity",
                  "fixed",
                  "effort"
                ]
              },
              "outcome": {
                "type": "string",
                "maxLength": 1000
              },
              "acceptance": {
                "type": "string",
                "maxLength": 1000
              }
            },
            "required": []
          },
          "maxItems": 20
        },
        "number": {
          "type": "string",
          "maxLength": 50
        },
        "issuedAt": {
          "type": "string",
          "maxLength": 30
        },
        "companyName": {
          "type": "string",
          "maxLength": 200
        },
        "customer": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "recordId": {
              "type": "string",
              "maxLength": 100
            },
            "name": {
              "type": "string",
              "maxLength": 500
            }
          },
          "required": []
        },
        "coverage": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "lineCount": {
              "type": "integer",
              "minimum": 0
            },
            "returnedLineCount": {
              "type": "integer",
              "minimum": 0
            },
            "includesInternalNotes": {
              "type": "boolean"
            },
            "complete": {
              "type": "boolean"
            },
            "truncatedFields": {
              "type": "array",
              "maxItems": 7,
              "items": {
                "type": "string",
                "maxLength": 50
              }
            }
          },
          "required": []
        }
      },
      "required": [
        "title",
        "currency",
        "totalCents",
        "baseCents",
        "taxCents",
        "lines",
        "payments",
        "terms",
        "coverage"
      ]
    }
  },
  "required": [
    "status"
  ]
},
 aiExposure: {"effect": "query", "subjectTypes": ["accounts", "opportunities"], "usage": "读取当前成员已保存报价、必要业务明细和真实版本来源链；用于核对既有报价，不读取临时草稿，也不试算。用户要求版本差异时必须选择本目录的版本比较能力，不用两次读取自行推断。", "limitations": "仅当前成员可见的准确保存版本；pending、跨业务对象范围或不可见记录拒绝。最近保存不代表已发送，不自动采用或发送；不能代替版本比较，不从快照自行计算不同周期的降幅。", "subjectInput": "subject"},
 toolRenderer: { key: "quote-document", showByDefault: true },
 async execute(input: ReadInput) { return quoteActionOutput(await quoteActions().read(input)); },
});
