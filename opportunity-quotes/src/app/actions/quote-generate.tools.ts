import { defineTool } from '@77-zhike/app-sdk/server';
import { generateQuotePlan } from '../../server/quote-plans.js';
import type { SimulateInput } from '../../server/quote-actions.js';

export default defineTool({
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
  key: 'quote-generate',
  name: '报价搭档｜生成或调整完整报价方案',
  description: '先选正确输入形态：从目录新建或继续未保存方案，basis仅原样传catalogRevision，顶层mode和currency必填，recordId/snapshotFingerprint都省略；只有quote-read已保存版本才用其完整basis且不传mode/currency。planId不是已保存recordId。调用前核对层级：服务周期只写adjustments.months，它与adjustments.changes平级；任何changes元素都不允许months。新增月费仍沿用上一份quote.mode，不切换recurring，不重置付款/条款。先区分购买份数与服务时长：monthly目录项中，用户只提出N个月服务时，只传adjustments.months=N，changes.add省略quantity沿用目录每月服务份数；不得把N个月填成quantity=N，否则会重复乘周期。仅当用户明确购买多份并行服务或多席位时才改monthly的quantity；不明确先澄清。根据用户需求生成完整报价方案，或基于已保存报价生成调整方案。连续修订未保存方案时以刚才完整quote为对照，只表达用户要求的变化并保留其余条件；当前接口不接受planId作basis或recordId，不伪造引用。先用catalog-query取得真实目录、basis和价格依据；已有版本先quote-read，basis原样引用。新目录changes.add优先仅携带同项catalogRecordId/catalogRevision，由App重验后解析内部ID；旧式catalogItemId仍须catalogReferences。主模型填写明确的mode/currency和adjustments，复用确定性计价，不猜目录ID、标准价格或缺失商务条件。生成成功固定返回ready，即停止本轮生成；只向用户说明questions里的待确认条件，绝不自填交付、验收或重新生成来通过正式保存校验。生成结果以报价单展示，未确认条件明确列出。quote.validUntil是报价有效期，不是暂存方案的保留期限；暂存仅保留7天。仅App内当前成员暂存未保存方案，不创建正式报价、不覆盖正在编辑的草稿、不发送；通过报价单链接进入App预览，用户明确编辑后才带入工作草稿，正式保存走原核对流程。应用报价单会直接展示，最终回答简短概括状态与待确认项，不重复整份明细或输出技术引用；App入口使用实际报价单链接，不编造暂存列表导航。',
  outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "status": {
      "description": "ready只表示未保存候选已经生成，可查看；questions是正式保存前的待确认条件，不表示生成失败。禁止补写承诺或重复生成来清除questions。",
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
    },
    "reused": {"type": "boolean", "description": "相同方案已存在，返回同一引用，不再新增卡片；本次已重新校验权限、目录与版本。"},
    "planId": {
      "type": "string",
      "pattern": "^plan_[a-f0-9]{32}$"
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
  aiExposure: { effect: 'query', subjectTypes: ['accounts', 'opportunities'], subjectInput: 'subject', usage: '用户要求做一份报价、根据目录生成方案或基于已有报价出一份调整方案时使用；只看金额影响可用quote-simulate。', limitations: '不是正式保存或发送；只暂存当前成员方案，7天后失效，不覆盖已有工作草稿。' },
  toolRenderer: { key: 'quote-document', showByDefault: true },
  async execute(input: SimulateInput) { return generateQuotePlan(input); },
});
