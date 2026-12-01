import { catalogPresentation } from '../../../server/catalog-presentation.js';
import { defineTool } from '@77-zhike/app-sdk/server';
import catalogStorage from '../../../server/functions/catalog-storage.server.js';
export default defineTool({
  key: 'catalog-excel', name: '整理整份 Excel 目录',
  description: '仅准备整表新增，必须先读取真实附件的表头、样本及明确行范围。让平台按映射读取全部行，不把完整Excel转写成模型输出。新增目录需用户核对后确认；不能用于覆盖已有目录。混合单位、合并单元格、含税价缺税率或公式列先澄清，不能猜映射。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['requestKey', 'description', 'planJson'], properties: {
    requestKey: { type: 'string', minLength: 1, maxLength: 70 }, description: { type: 'string', minLength: 1, maxLength: 500 },
    planJson: { type: 'string', maxLength: 8192, description: 'JSON对象{source:{attachmentId,sha256,sheetName,firstRow,lastRow},specifications:[{fieldSlug:"spec_voltage",label:"工作电压",type:"number",unit:"V"}],fields:{spec_voltage:{kind:"column",column:"G",valueType:"number"},公开字段:{kind:"column",column:"A",valueType:"text",blank:"reject"}或{kind:"constant",value:明确常量,valueType:"text"}}}。附件摘要从读取工具取得，范围排除表头。必须映射name,description,unit,currency,category,default_quantity,unit_price,pricing_mode,free。单价/数量用decimal，其余标准字段text，free用boolean（不允许免费为false）。currency CNY/USD，category equipment/distribution/project/recurring，pricing_mode once/monthly/tier。可选code；规格列在specifications:[{fieldSlug:"spec_voltage",label:"工作电压",type:"number",unit:"V"}]中说明本文件参数，并在fields映射同一spec_标识（数字用number，布尔用boolean，值须使用声明单位）。没有规格时specifications用空数组；用户要求保存的每个规格必须同时出现在specifications和fields中，不能为了通过校验删掉规格映射，也不能只在description声称包含。不要求先确认参数字典；规格含义与本次产品一起核对。catalog_key/product/enabled由服务处理，不传。未知范围、单位或税口径不能调用。' },
  } },
  outputSchema: { type: 'object', additionalProperties: false, required: ['data'], properties: { data: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 8192 } } } }, clientResult: 'output',
  async execute(input: { requestKey: string; description: string; planJson: string }) {
    const result = await catalogStorage({ action: 'bulkPrepare', payload: { requestKey: input.requestKey, description: input.description, plan: JSON.parse(input.planJson) } });
    return { data: JSON.stringify(catalogPresentation(result)).match(/[\s\S]{1,8192}/g) ?? [] };
  },
});
