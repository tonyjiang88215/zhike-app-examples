import { defineTool } from '@77-zhike/app-sdk/server';
import { applySuggestion, hasQuoteChanges } from '../../../domain/assistant.js';
import { validateProposal, proposalChoices, companionInput, initialInput, type QuoteProposal } from '../../../domain/quote-proposals.js';
import { requireAssistantBasis } from '../../../server/assistant-source.js';
export default defineTool({
  key: 'suggest-quote', name: '整理报价方案与调整建议',
  description: '首次报价使用initial；出现initial时，title/delivery/deliverables/note等全部报价字段只放initial.patch，顶层仅basis/facts/questions/matches/checks，禁止顶层重复。必须原样复制read-quote返回的完整basis，含quoteId时绝不可省略；这同样适用于alternatives与companion。catalogItemId必须原样复制read-quote上下文catalog.items[].catalogItemId，禁止使用code、名称、recordId或自造ID。changes.add必填action/catalogItemId/quantity，可选description仅表达本次报价规格或服务范围；省略沿用目录说明。明细名称、单位、价格和计价类型由App复制，不得附加price等字段。按月预付用billing=monthly，全期预付才用prepaid。先调用 read-quote。携带其 basis 整理有原文依据的需求、待确认问题、目录候选、检查或报价调整；changes 可按已有行 ID 修改/移除，或按真实目录 ID 新增（含周期服务）。拆分使用修改原行加新增。未知规格不能推断。所有调整由用户采用，不保存正式报价；检查不代替人工商务复核。',
  inputSchema: {
  "type": "object",
  "additionalProperties": false,
  "required": [
    "basis"
  ],
  "properties": {
    "title": {
      "description": "仅用于已有报价调整；首次报价名称只放initial.patch.title，不得在顶层重复",
      "type": "string",
      "maxLength": 160
    },
    "tax": {
      "type": "string",
      "maxLength": 16,
      "description": "百分数，6表示6%"
    },
    "delivery": {
      "description": "只保留明示的交付时间和安排，不补年份或交付条件",
      "type": "string",
      "maxLength": 1000
    },
    "note": {
      "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
      "type": "string",
      "maxLength": 3000
    },
    "deliverables": {
      "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
      "type": "string",
      "maxLength": 3000
    },
    "acceptance": {
      "description": "仅填写用户明确给出的验收条件，未说明则省略",
      "type": "string",
      "maxLength": 3000
    },
    "exclusions": {
      "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
      "type": "string",
      "maxLength": 3000
    },
    "lines": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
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
            "maxLength": 20
          },
          "quantity": {
            "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
            "type": "string",
            "maxLength": 16
          },
          "price": {
            "type": "string",
            "maxLength": 16
          }
        },
        "required": [
          "name",
          "description",
          "unit",
          "quantity",
          "price"
        ]
      }
    },
    "basis": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "scenario": {
          "type": "string",
          "maxLength": 64
        },
        "draftVersion": {
          "type": "string",
          "maxLength": 64
        },
        "catalogRevision": {
          "type": "integer",
          "minimum": 0
        },
        "quoteId": {
          "type": "string",
          "maxLength": 80,
          "description": "仅原样复制read-quote.basis已有的quoteId；未返回则完全省略。绝不能填scenario、空值或自造ID。",
          "pattern": "^[A-Za-z0-9_-]{1,80}$",
          "minLength": 1
        }
      },
      "required": [
        "scenario",
        "draftVersion",
        "catalogRevision"
      ]
    },
    "facts": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "text": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "text",
          "source"
        ]
      }
    },
    "questions": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "string",
        "maxLength": 500
      }
    },
    "matches": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "catalogItemId": {
            "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
            "type": "string",
            "maxLength": 80
          },
          "reason": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          },
          "uncertainty": {
            "type": "string",
            "maxLength": 500
          }
        },
        "required": [
          "catalogItemId",
          "reason",
          "source",
          "uncertainty"
        ]
      }
    },
    "checks": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "label": {
            "type": "string",
            "maxLength": 500
          },
          "status": {
            "type": "string",
            "enum": [
              "pass",
              "pending",
              "conflict"
            ]
          },
          "detail": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "label",
          "status",
          "detail",
          "source"
        ]
      }
    },
    "changes": {
      "type": "array",
      "minItems": 1,
      "maxItems": 40,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "action": {
            "type": "string",
            "enum": [
              "add",
              "update",
              "remove"
            ]
          },
          "lineId": {
            "type": "string",
            "maxLength": 80
          },
          "catalogItemId": {
            "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
            "type": "string",
            "maxLength": 80
          },
          "quantity": {
            "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
            "type": "string",
            "maxLength": 13
          },
          "price": {
            "type": "string",
            "maxLength": 13
          },
          "discount": {
            "type": "string",
            "maxLength": 13
          },
          "description": {
            "type": "string",
            "maxLength": 1000,
            "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
          },
          "included": {
            "type": "boolean"
          }
        },
        "required": [
          "action"
        ]
      }
    },
    "months": {
      "type": "string",
      "maxLength": 2,
      "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
      }
    },
    "alternatives": {
      "type": "array",
      "minItems": 2,
      "maxItems": 3,
      "description": "同一草稿的2–3套替代方案；与顶层调整互斥，不相加。整批48KiB。",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "name",
          "reason",
          "patch"
        ],
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 40
          },
          "reason": {
            "type": "string",
            "maxLength": 300
          },
          "patch": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "title": {
                "description": "仅用于已有报价调整；首次报价名称只放initial.patch.title，不得在顶层重复",
                "type": "string",
                "maxLength": 160
              },
              "tax": {
                "type": "string",
                "maxLength": 16,
                "description": "百分数，6表示6%"
              },
              "delivery": {
                "description": "只保留明示的交付时间和安排，不补年份或交付条件",
                "type": "string",
                "maxLength": 1000
              },
              "note": {
                "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
                "type": "string",
                "maxLength": 3000
              },
              "deliverables": {
                "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
                "type": "string",
                "maxLength": 3000
              },
              "acceptance": {
                "description": "仅填写用户明确给出的验收条件，未说明则省略",
                "type": "string",
                "maxLength": 3000
              },
              "exclusions": {
                "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
                "type": "string",
                "maxLength": 3000
              },
              "lines": {
                "type": "array",
                "minItems": 1,
                "maxItems": 20,
                "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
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
                      "maxLength": 20
                    },
                    "quantity": {
                      "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                      "type": "string",
                      "maxLength": 16
                    },
                    "price": {
                      "type": "string",
                      "maxLength": 16
                    }
                  },
                  "required": [
                    "name",
                    "description",
                    "unit",
                    "quantity",
                    "price"
                  ]
                }
              },
              "changes": {
                "type": "array",
                "minItems": 1,
                "maxItems": 40,
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "action": {
                      "type": "string",
                      "enum": [
                        "add",
                        "update",
                        "remove"
                      ]
                    },
                    "lineId": {
                      "type": "string",
                      "maxLength": 80
                    },
                    "catalogItemId": {
                      "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                      "type": "string",
                      "maxLength": 80
                    },
                    "quantity": {
                      "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                      "type": "string",
                      "maxLength": 13
                    },
                    "price": {
                      "type": "string",
                      "maxLength": 13
                    },
                    "discount": {
                      "type": "string",
                      "maxLength": 13
                    },
                    "description": {
                      "type": "string",
                      "maxLength": 1000,
                      "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                    },
                    "included": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "action"
                  ]
                }
              },
              "months": {
                "type": "string",
                "maxLength": 2,
                "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
                }
              }
            }
          }
        }
      }
    },
    "companion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name",
        "mode",
        "patch"
      ],
      "description": "不同业务的配套报价建议，不是替代选项。用户显式创建后才暂存。与单份/alternatives互斥。",
      "properties": {
        "name": {
          "type": "string",
          "maxLength": 40
        },
        "mode": {
          "type": "string",
          "enum": [
            "equipment",
            "distribution",
            "project",
            "recurring"
          ]
        },
        "patch": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "tax": {
              "type": "string",
              "maxLength": 16,
              "description": "百分数，6表示6%"
            },
            "delivery": {
              "description": "只保留明示的交付时间和安排，不补年份或交付条件",
              "type": "string",
              "maxLength": 1000
            },
            "note": {
              "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
              "type": "string",
              "maxLength": 3000
            },
            "deliverables": {
              "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "acceptance": {
              "description": "仅填写用户明确给出的验收条件，未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "exclusions": {
              "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
              "type": "string",
              "maxLength": 3000
            },
            "lines": {
              "type": "array",
              "minItems": 1,
              "maxItems": 20,
              "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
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
                    "maxLength": 20
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 16
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 16
                  }
                },
                "required": [
                  "name",
                  "description",
                  "unit",
                  "quantity",
                  "price"
                ]
              }
            },
            "changes": {
              "type": "array",
              "minItems": 1,
              "maxItems": 40,
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "action": {
                    "type": "string",
                    "enum": [
                      "add",
                      "update",
                      "remove"
                    ]
                  },
                  "lineId": {
                    "type": "string",
                    "maxLength": 80
                  },
                  "catalogItemId": {
                    "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                    "type": "string",
                    "maxLength": 80
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 13
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "discount": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "description": {
                    "type": "string",
                    "maxLength": 1000,
                    "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                  },
                  "included": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "action"
                ]
              }
            },
            "months": {
              "type": "string",
              "maxLength": 2,
              "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
              }
            }
          }
        }
      }
    },
    "initial": {
      "description": "仅在read-quote返回preparing时使用。所有报价字段含title/delivery/deliverables/note/changes均只放initial.patch；顶层禁止重复任何报价字段，只允许basis和facts/questions/matches/checks。用户采用后才建草稿。",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode",
        "currency",
        "patch"
      ],
      "properties": {
        "mode": {
          "type": "string",
          "enum": [
            "equipment",
            "distribution",
            "project",
            "recurring"
          ]
        },
        "currency": {
          "type": "string",
          "enum": [
            "CNY",
            "USD"
          ]
        },
        "patch": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "title": {
              "description": "首份报价应填写清晰的业务名称：用户指定时原样沿用，否则根据真实需求与已选内容概括“业务主题＋报价”；客户已明确才可带客户名，不猜身份，不用计价模式、任务名、ID或日期串。后续修订首份候选保留已有名称，除非用户明确更名。",
              "type": "string",
              "maxLength": 160
            },
            "tax": {
              "type": "string",
              "maxLength": 16,
              "description": "百分数，6表示6%"
            },
            "delivery": {
              "description": "只保留明示的交付时间和安排，不补年份或交付条件",
              "type": "string",
              "maxLength": 1000
            },
            "note": {
              "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
              "type": "string",
              "maxLength": 3000
            },
            "deliverables": {
              "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "acceptance": {
              "description": "仅填写用户明确给出的验收条件，未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "exclusions": {
              "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
              "type": "string",
              "maxLength": 3000
            },
            "lines": {
              "type": "array",
              "minItems": 1,
              "maxItems": 20,
              "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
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
                    "maxLength": 20
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 16
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 16
                  }
                },
                "required": [
                  "name",
                  "description",
                  "unit",
                  "quantity",
                  "price"
                ]
              }
            },
            "changes": {
              "type": "array",
              "minItems": 1,
              "maxItems": 40,
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "action": {
                    "type": "string",
                    "enum": [
                      "add",
                      "update",
                      "remove"
                    ]
                  },
                  "lineId": {
                    "type": "string",
                    "maxLength": 80
                  },
                  "catalogItemId": {
                    "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                    "type": "string",
                    "maxLength": 80
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 13
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "discount": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "description": {
                    "type": "string",
                    "maxLength": 1000,
                    "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                  },
                  "included": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "action"
                ]
              }
            },
            "months": {
              "type": "string",
              "maxLength": 2,
              "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
              }
            }
          }
        }
      }
    }
  }
},
  outputSchema: {
  "type": "object",
  "additionalProperties": false,
  "required": [
    "basis"
  ],
  "properties": {
    "title": {
      "description": "仅在用户或资料明确指定方案名称时提供，不复述背景标题",
      "type": "string",
      "maxLength": 160
    },
    "tax": {
      "type": "string",
      "maxLength": 16,
      "description": "百分数，6表示6%"
    },
    "delivery": {
      "description": "只保留明示的交付时间和安排，不补年份或交付条件",
      "type": "string",
      "maxLength": 1000
    },
    "note": {
      "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
      "type": "string",
      "maxLength": 3000
    },
    "deliverables": {
      "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
      "type": "string",
      "maxLength": 3000
    },
    "acceptance": {
      "description": "仅填写用户明确给出的验收条件，未说明则省略",
      "type": "string",
      "maxLength": 3000
    },
    "exclusions": {
      "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
      "type": "string",
      "maxLength": 3000
    },
    "lines": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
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
            "maxLength": 20
          },
          "quantity": {
            "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
            "type": "string",
            "maxLength": 16
          },
          "price": {
            "type": "string",
            "maxLength": 16
          }
        },
        "required": [
          "name",
          "description",
          "unit",
          "quantity",
          "price"
        ]
      }
    },
    "basis": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "scenario": {
          "type": "string",
          "maxLength": 64
        },
        "draftVersion": {
          "type": "string",
          "maxLength": 64
        },
        "catalogRevision": {
          "type": "integer",
          "minimum": 0
        },
        "quoteId": {
          "type": "string",
          "maxLength": 80,
          "description": "仅原样复制read-quote.basis已有的quoteId；未返回则完全省略。绝不能填scenario、空值或自造ID。",
          "pattern": "^[A-Za-z0-9_-]{1,80}$",
          "minLength": 1
        }
      },
      "required": [
        "scenario",
        "draftVersion",
        "catalogRevision"
      ]
    },
    "facts": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "text": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "text",
          "source"
        ]
      }
    },
    "questions": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "string",
        "maxLength": 500
      }
    },
    "matches": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "catalogItemId": {
            "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
            "type": "string",
            "maxLength": 80
          },
          "reason": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          },
          "uncertainty": {
            "type": "string",
            "maxLength": 500
          }
        },
        "required": [
          "catalogItemId",
          "reason",
          "source",
          "uncertainty"
        ]
      }
    },
    "checks": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "label": {
            "type": "string",
            "maxLength": 500
          },
          "status": {
            "type": "string",
            "enum": [
              "pass",
              "pending",
              "conflict"
            ]
          },
          "detail": {
            "type": "string",
            "maxLength": 500
          },
          "source": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "label",
          "status",
          "detail",
          "source"
        ]
      }
    },
    "changes": {
      "type": "array",
      "minItems": 1,
      "maxItems": 40,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "action": {
            "type": "string",
            "enum": [
              "add",
              "update",
              "remove"
            ]
          },
          "lineId": {
            "type": "string",
            "maxLength": 80
          },
          "catalogItemId": {
            "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
            "type": "string",
            "maxLength": 80
          },
          "quantity": {
            "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
            "type": "string",
            "maxLength": 13
          },
          "price": {
            "type": "string",
            "maxLength": 13
          },
          "discount": {
            "type": "string",
            "maxLength": 13
          },
          "description": {
            "type": "string",
            "maxLength": 1000,
            "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
          },
          "included": {
            "type": "boolean"
          }
        },
        "required": [
          "action"
        ]
      }
    },
    "months": {
      "type": "string",
      "maxLength": 2,
      "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
      }
    },
    "alternatives": {
      "type": "array",
      "minItems": 2,
      "maxItems": 3,
      "description": "同一草稿的2–3套替代方案；与顶层调整互斥，不相加。整批48KiB。",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "name",
          "reason",
          "patch"
        ],
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 40
          },
          "reason": {
            "type": "string",
            "maxLength": 300
          },
          "patch": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "title": {
                "description": "仅在用户或资料明确指定方案名称时提供，不复述背景标题",
                "type": "string",
                "maxLength": 160
              },
              "tax": {
                "type": "string",
                "maxLength": 16,
                "description": "百分数，6表示6%"
              },
              "delivery": {
                "description": "只保留明示的交付时间和安排，不补年份或交付条件",
                "type": "string",
                "maxLength": 1000
              },
              "note": {
                "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
                "type": "string",
                "maxLength": 3000
              },
              "deliverables": {
                "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
                "type": "string",
                "maxLength": 3000
              },
              "acceptance": {
                "description": "仅填写用户明确给出的验收条件，未说明则省略",
                "type": "string",
                "maxLength": 3000
              },
              "exclusions": {
                "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
                "type": "string",
                "maxLength": 3000
              },
              "lines": {
                "type": "array",
                "minItems": 1,
                "maxItems": 20,
                "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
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
                      "maxLength": 20
                    },
                    "quantity": {
                      "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                      "type": "string",
                      "maxLength": 16
                    },
                    "price": {
                      "type": "string",
                      "maxLength": 16
                    }
                  },
                  "required": [
                    "name",
                    "description",
                    "unit",
                    "quantity",
                    "price"
                  ]
                }
              },
              "changes": {
                "type": "array",
                "minItems": 1,
                "maxItems": 40,
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "action": {
                      "type": "string",
                      "enum": [
                        "add",
                        "update",
                        "remove"
                      ]
                    },
                    "lineId": {
                      "type": "string",
                      "maxLength": 80
                    },
                    "catalogItemId": {
                      "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                      "type": "string",
                      "maxLength": 80
                    },
                    "quantity": {
                      "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                      "type": "string",
                      "maxLength": 13
                    },
                    "price": {
                      "type": "string",
                      "maxLength": 13
                    },
                    "discount": {
                      "type": "string",
                      "maxLength": 13
                    },
                    "description": {
                      "type": "string",
                      "maxLength": 1000,
                      "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                    },
                    "included": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "action"
                  ]
                }
              },
              "months": {
                "type": "string",
                "maxLength": 2,
                "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
                }
              }
            }
          }
        }
      }
    },
    "companion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name",
        "mode",
        "patch"
      ],
      "description": "不同业务的配套报价建议，不是替代选项。用户显式创建后才暂存。与单份/alternatives互斥。",
      "properties": {
        "name": {
          "type": "string",
          "maxLength": 40
        },
        "mode": {
          "type": "string",
          "enum": [
            "equipment",
            "distribution",
            "project",
            "recurring"
          ]
        },
        "patch": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "tax": {
              "type": "string",
              "maxLength": 16,
              "description": "百分数，6表示6%"
            },
            "delivery": {
              "description": "只保留明示的交付时间和安排，不补年份或交付条件",
              "type": "string",
              "maxLength": 1000
            },
            "note": {
              "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
              "type": "string",
              "maxLength": 3000
            },
            "deliverables": {
              "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "acceptance": {
              "description": "仅填写用户明确给出的验收条件，未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "exclusions": {
              "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
              "type": "string",
              "maxLength": 3000
            },
            "lines": {
              "type": "array",
              "minItems": 1,
              "maxItems": 20,
              "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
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
                    "maxLength": 20
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 16
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 16
                  }
                },
                "required": [
                  "name",
                  "description",
                  "unit",
                  "quantity",
                  "price"
                ]
              }
            },
            "changes": {
              "type": "array",
              "minItems": 1,
              "maxItems": 40,
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "action": {
                    "type": "string",
                    "enum": [
                      "add",
                      "update",
                      "remove"
                    ]
                  },
                  "lineId": {
                    "type": "string",
                    "maxLength": 80
                  },
                  "catalogItemId": {
                    "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                    "type": "string",
                    "maxLength": 80
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 13
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "discount": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "description": {
                    "type": "string",
                    "maxLength": 1000,
                    "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                  },
                  "included": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "action"
                ]
              }
            },
            "months": {
              "type": "string",
              "maxLength": 2,
              "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
              }
            }
          }
        }
      }
    },
    "initial": {
      "description": "仅在read-quote返回preparing时使用。所有报价字段含title/delivery/deliverables/note/changes均只放initial.patch；顶层禁止重复任何报价字段，只允许basis和facts/questions/matches/checks。用户采用后才建草稿。",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode",
        "currency",
        "patch"
      ],
      "properties": {
        "mode": {
          "type": "string",
          "enum": [
            "equipment",
            "distribution",
            "project",
            "recurring"
          ]
        },
        "currency": {
          "type": "string",
          "enum": [
            "CNY",
            "USD"
          ]
        },
        "patch": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "title": {
              "description": "首份报价应填写清晰的业务名称：用户指定时原样沿用，否则根据真实需求与已选内容概括“业务主题＋报价”；客户已明确才可带客户名，不猜身份，不用计价模式、任务名、ID或日期串。后续修订首份候选保留已有名称，除非用户明确更名。",
              "type": "string",
              "maxLength": 160
            },
            "tax": {
              "type": "string",
              "maxLength": 16,
              "description": "百分数，6表示6%"
            },
            "delivery": {
              "description": "只保留明示的交付时间和安排，不补年份或交付条件",
              "type": "string",
              "maxLength": 1000
            },
            "note": {
              "description": "只记录明示事实；已含不另收费与本次未计入须区分。多行使用真实换行",
              "type": "string",
              "maxLength": 3000
            },
            "deliverables": {
              "description": "仅填写资料明确承诺的交付成果；服务名称不能推导报告、材料或文档。未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "acceptance": {
              "description": "仅填写用户明确给出的验收条件，未说明则省略",
              "type": "string",
              "maxLength": 3000
            },
            "exclusions": {
              "description": "仅填写明确排除或本次不计入的内容，不推导额外收费或服务边界；已含服务不得排除",
              "type": "string",
              "maxLength": 3000
            },
            "lines": {
              "type": "array",
              "minItems": 1,
              "maxItems": 20,
              "description": "只新增一次性费用；数量和单价为十进制字符串，单价单位为元",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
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
                    "maxLength": 20
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 16
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 16
                  }
                },
                "required": [
                  "name",
                  "description",
                  "unit",
                  "quantity",
                  "price"
                ]
              }
            },
            "changes": {
              "type": "array",
              "minItems": 1,
              "maxItems": 40,
              "items": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "action": {
                    "type": "string",
                    "enum": [
                      "add",
                      "update",
                      "remove"
                    ]
                  },
                  "lineId": {
                    "type": "string",
                    "maxLength": 80
                  },
                  "catalogItemId": {
                    "description": "原样复制read-quote的catalog.items[].catalogItemId；不是code产品编码，也不是名称或recordId",
                    "type": "string",
                    "maxLength": 80
                  },
                  "quantity": {
                    "description": "购买数量；monthly行表示同时购买的服务份数或席位数，不是月数。服务时长只填months，单份服务三个月用quantity=1、months=3",
                    "type": "string",
                    "maxLength": 13
                  },
                  "price": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "discount": {
                    "type": "string",
                    "maxLength": 13
                  },
                  "description": {
                    "type": "string",
                    "maxLength": 1000,
                    "description": "已有行说明，或目录新增项的本单规格/服务范围；仅按明确需求填写，省略沿用目录标准说明，不改变目录来源或计价。"
                  },
                  "included": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "action"
                ]
              }
            },
            "months": {
              "type": "string",
              "maxLength": 2,
              "description": "用户明确确认的1–60个整月服务时长，月费全期=单价×quantity×months。单份服务3个月：quantity=1、months=3；不能将时长再写入quantity"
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
              }
            }
          }
        }
      }
    },
    "preparedAt": {
      "type": "string",
      "maxLength": 30,
      "description": "App生成的固定日期种子"
    }
  }
}, clientResult: 'output',
  async execute(input: QuoteProposal) {
    const patch = validateProposal(input);
    if (!patch.basis) throw new Error('请先读取当前报价，再生成有版本依据的建议。');
    if (patch.basis) {
      const source = await requireAssistantBasis(patch.basis);
      const { catalog } = source;
      if (source.state === 'preparing') {
        if (patch.companion || patch.alternatives || !patch.initial && hasQuoteChanges(patch)) throw new Error('尚无报价，请先澄清需求或用initial提出首份候选。');
        if (patch.initial) { patch.preparedAt = new Date().toISOString(); initialInput(patch, catalog.catalog, () => `initial_${crypto.randomUUID().replaceAll('-', '')}`); }
        for (const match of patch.matches ?? []) if (!catalog.catalog.items.some(item => item.line.id === match.catalogItemId && (!patch.initial || item.currency === patch.initial.currency))) throw new Error('目录候选不存在或币种不符。');
        if (patch.checks?.some(check => check.status === 'pass') && (!catalog.catalog.confirmed || !catalog.catalog.items.length)) throw new Error('目录尚未就绪，不能报告检查通过。');
        return patch;
      }
      const draft = source.draft;
      if (patch.initial) throw new Error('当前任务已有报价，请使用调整或配套建议。');
      for (const match of patch.matches ?? []) if (!catalog.catalog.items.some(item => item.line.id === match.catalogItemId && item.currency === draft.input.currency)) throw new Error('候选不在当前目录或币种不符，请重新选型。');
      if (patch.checks?.some(check => check.status === 'pass') && (!catalog.catalog.confirmed || !catalog.catalog.items.length)) throw new Error('目录尚未就绪，不能报告检查通过。');
      if (patch.companion) { patch.preparedAt = new Date().toISOString(); companionInput(patch, draft.input, catalog.catalog, () => `preview-${crypto.randomUUID()}`); return patch; }
      for (const choice of proposalChoices(patch)) if (hasQuoteChanges(choice.patch)) applySuggestion(draft.input, choice.patch, () => `line_${crypto.randomUUID().replaceAll('-', '')}`, catalog.catalog);
    }
    return patch;
  },
});
