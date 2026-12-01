import { defineTool } from '@77-zhike/app-sdk/server';
import catalogStorage from '../../../server/functions/catalog-storage.server.js';
export default defineTool({
  key: 'catalog-specifications', name: '核对需要识别的规格',
  description: '在已有规格定义无法表达资料时，提出可复用参数名称和单位供用户选择。仅命名提示，不创建平台字段或写产品；不是整理新产品的必经步骤。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['definitionsJson'], properties: {
    definitionsJson: { type: 'string', maxLength: 6000, description: 'JSON数组，每项{fieldSlug:"spec_voltage",label:"工作电压",type:"number",unit:"V"}；type仅text/number/boolean，只有number可带单位。最多40项，优先少量必要属性；已有同义属性直接复用。' },
  } },
  outputSchema: { type: 'object', additionalProperties: false, required: ['data'], properties: { data: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 8192 } } } },
  clientResult: 'output',
  async execute(input: { definitionsJson: string }) {
    const result = await catalogStorage({ action: 'proposeSpecifications', payload: { definitions: JSON.parse(input.definitionsJson) } });
    return { data: JSON.stringify(result).match(/[\s\S]{1,8192}/g) ?? [] };
  },
});
