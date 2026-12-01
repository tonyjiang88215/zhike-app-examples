import { defineTool } from '@77-zhike/app-sdk/server';
import { quoteActions } from '../../server/quote-actions-runtime.js';
import { quoteActionOutput, catalogActionOutput } from '../../server/quote-action-output.js';
import type { SimulateInput } from '../../server/quote-actions.js';
export default defineTool({
 key: "quote-simulate", name: "报价搭档｜试算报价方案与调整影响",
 description: "确定性假设试算，零写入。已存报价先quote-read取得basis，原样传入即可定位报价，无需重复填写顶层recordId；如填写必须与basis.recordId一致；新方案先catalog-query取得basis并明确mode/currency。basis必须原样引用；新目录选品优先changes.add携带同项catalogRecordId/catalogRevision，无须双重搬运内部ID；旧式catalogItemId仍须顶层catalogReferences。adjustments仅支持明确列出的字段与add/remove/update，不接收任意JSON patch、页面scenario或临时草稿。数量/单价用十进制字符串；已有行可改量价，新加行只使用真实已确认目录，不猜价格。结果未采用、未保存、未发送；needs-confirmation须向用户说明缺项。",
 inputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "recordId": {
      "description": "仅用于quote-read取得的已保存报价recordId；从目录新建或继续未保存方案时必须省略。绝不能填目录/价格recordId或planId；显式填写时须与basis.recordId一致。",
      "type": "string",
      "maxLength": 100
    },
    "mode": {
      "description": "从目录新建（包括重建未保存方案）时必须填写，不能省略。连续修订未保存方案时沿用上一回执quote.mode；项目中增加monthly明细不等于切换recurring，不得因此改变付款或服务合同。已有recordId时省略。",
      "type": "string",
      "enum": [
        "equipment",
        "distribution",
        "project",
        "recurring"
      ]
    },
    "currency": {
      "description": "从目录新建（包括继续未保存方案）必须填写目录/上一份quote的准确币种；已有正式保存版本recordId时省略。",
      "type": "string",
      "enum": [
        "CNY",
        "USD"
      ]
    },
    "basis": {
      "description": "从catalog-query取得的basis只含catalogRevision：新建和继续未保存方案只原样传此字段，并必填顶层mode/currency。只有quote-read读取已保存报价的basis才带recordId/snapshotFingerprint；禁止把目录recordId、planId或明细ID塞进basis。",
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "recordId": {
          "description": "仅quote-read实际返回的已保存报价引用；catalog-query新建/未保存方案不得填写。",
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
    "catalogReferences": {
      "description": "兼容旧式选品：changes.add使用catalogItemId时，把该行recordId/revision放入本数组。新目录优先逐项传catalogRecordId/catalogRevision，本数组可省略；混用须版本一致。",
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "recordId": {
            "type": "string",
            "maxLength": 100
          },
          "revision": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "recordId",
          "revision"
        ]
      }
    },
    "adjustments": {
      "description": "报价级条件的唯一位置。months直接位于本对象，与changes平级；绝不能放入changes的任何元素。连续修订未保存方案时逐一对照上一回执quote，保留未被用户要求修改的模式、币种、税率、标题及条款；不要为新增月费切换模式或补填serviceContract。",
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "title": {
          "type": "string",
          "maxLength": 160
        },
        "tax": {
          "description": "税率百分数的纯十进制字符串；用户明确不计税时传\"0\"，6%传\"6\"；未知则省略，禁止空字符串、百分号或把6%写成0.06。",
          "type": "string",
          "maxLength": 16
        },
        "delivery": {
          "description": "交付安排仅填写用户明确提出或明确沿用的条件；未知必须省略，不从目录名称推导，不为消除待确认提示补写承诺。",
          "type": "string",
          "maxLength": 1000
        },
        "note": {
          "type": "string",
          "maxLength": 3000
        },
        "deliverables": {
          "description": "交付成果仅填写用户明确提出或明确沿用的条件；未知必须省略，不从目录名称推导，不为消除待确认提示补写承诺。",
          "type": "string",
          "maxLength": 3000
        },
        "acceptance": {
          "description": "验收条件仅填写用户明确提出或明确沿用的条件；未知必须省略，不从目录名称推导，不为消除待确认提示补写承诺。",
          "type": "string",
          "maxLength": 3000
        },
        "exclusions": {
          "description": "排除范围仅填写用户明确提出或明确沿用的条件；未知必须省略，不从目录名称推导，不为消除待确认提示补写承诺。",
          "type": "string",
          "maxLength": 3000
        },
        "months": {
          "description": "完整路径只能是adjustments.months，与adjustments.changes平级；changes.add.months和changes.update.months均非法。计入月费明细的服务时长，1–60个月的整数字符串；不再乘入quantity。出现月费项目时必须由用户明确周期；未知先确认，不得使用模板默认月数。禁止空字符串。",
          "type": "string",
          "maxLength": 2
        },
        "serviceContract": {
          "description": "仅用户明确要求修改周期型报价的服务合同条件时填写。项目报价加入monthly明细只设months，不切换mode，不凭空补开始日期、续约或付款承诺。",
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
        "changes": {
          "description": "仅包含明细add/remove/update，元素绝不含months、tax、mode、currency、payments或serviceContract。服务N个月应写adjustments.months，monthly新增项省略quantity；仅明确购买多份并行服务时才改quantity。提交前逐项检查字段层级，不靠试错。",
          "type": "array",
          "maxItems": 40,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "action": {
                "type": "string",
                "enum": [
                  "add",
                  "remove",
                  "update"
                ]
              },
              "catalogRecordId": {
                "type": "string",
                "maxLength": 100,
                "description": "新增目录项优先原样复制catalog-query该项recordId，并同时传catalogRevision；App重读后取内部ID，无须再传catalogItemId或顶层catalogReferences。"
              },
              "catalogRevision": {
                "type": "integer",
                "minimum": 1,
                "description": "与catalogRecordId同一目录项实际返回的revision，不是basis.catalogRevision；禁止猜测。"
              },
              "catalogItemId": {
                "description": "旧目录使用catalog-query的itemId；新目录优先只传catalogRecordId和catalogRevision。若同时提供本字段，必须与准确记录一致；禁止编码或名称。",
                "type": "string",
                "maxLength": 80
              },
              "lineId": {
                "type": "string",
                "maxLength": 80
              },
              "quantity": {
                "description": "实际购买数量的正十进制字符串。monthly表示同时购买的服务份数或席位，时长单独填adjustments.months，单份服务不因多个月变成多份。",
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
              "description": {
                "type": "string",
                "maxLength": 1000
              },
              "included": {
                "type": "boolean"
              }
            },
            "required": [
              "action"
            ]
          }
        }
      },
      "required": []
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
    "basis",
    "adjustments"
  ]
},
 outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "status": {
      "description": "ready和needs-confirmation均已完成方案生成；后者仅表示正式保存前有待用户确认条件，不是失败，禁止自行补齐商务承诺或反复生成来消除questions。",
      "type": "string",
      "maxLength": 40
    },
    "saved": {
      "type": "boolean"
    },
    "title": {
      "type": "string",
      "maxLength": 160
    },
    "currency": {
      "type": "string",
      "maxLength": 3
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
    "baselineTotalCents": {
      "type": "string",
      "maxLength": 80
    },
    "deltaCents": {
      "type": "string",
      "maxLength": 80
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
    "questions": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "string",
        "maxLength": 1000
      }
    },
    "notice": {
      "type": "string",
      "maxLength": 500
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
    },
    "changeCoverage": {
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
    "status",
    "saved",
    "title",
    "currency",
    "totalCents",
    "basis"
  ]
},
 aiExposure: {"effect": "query", "subjectTypes": ["accounts", "opportunities"], "usage": "基于准确已保存报价或明确新方案及真实目录依据，确定性试算数量、价格和条款变化。月费的服务月数只填months；用户只说N个月时省略月费quantity，不重复乘周期。", "limitations": "仅假设试算，不采用、不保存、不更新目录、不登记发送；目录revision和报价basis逐次重验，未确认口径明确列为待确认。", "subjectInput": "subject"},
 toolRenderer: { key: "quote-simulation", showByDefault: true },
 async execute(input: SimulateInput) { return quoteActionOutput(await quoteActions().simulate(input)); },
});
