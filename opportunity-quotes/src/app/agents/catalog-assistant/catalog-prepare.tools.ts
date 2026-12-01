import { defineTool } from '@77-zhike/app-sdk/server';
import catalogStorage from '../../../server/functions/catalog-storage.server.js';
export default defineTool({
  key: 'catalog-prepare', name: '整理待核对的目录变更',
  description: '将有来源的产品/服务与标准价整理为本成员待确认任务。不会提交执行或修改已有目录。已有项必须携带本轮读取的recordId与expectedRevision，新增不携带；同一内容重试复用requestKey，修改内容用新键。先读目录与附件并问清必要缺项。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['requestKey', 'sourceDescription'], properties: {
    requestKey: { type: 'string', minLength: 1, maxLength: 80 },
    sourceDescription: { type: 'string', minLength: 1, maxLength: 500 },
    changesChunks: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 8192 }, description: '长资料可将同一份完整变更 JSON 按顺序拆为字符串片段，拼接后须为原 JSON；与 changesJson 二选一，不截断内容。整表 Excel 优先用列映射，不逐行抄写。' },
    changesJson: { type: 'string', maxLength: 8192, description: 'JSON数组，最多20项，每项{item,recordId?,expectedRevision?,sourceRef?}。item.line.quantity、price、discount及tier中的数值全部为十进制字符串，例如quantity:"1"，不能传数字。已有item完整保留未改值。新增或更改价格/规格时必须提供对应来源。sourceRef为{version:1,fields:{unit_price:{kind:"message",conversationId,messageId,sha256,quote,method:"copied"}}}；每个字段的来源是平铺对象，没有source子对象。来源字段映射为数量default_quantity、单价unit_price、计费方式pricing_mode，不可用line子字段名quantity/price/kind。价格和结构化规格来源必须提供包含该值的逐字quote，并使用真正给出该值的原始消息定位，不能拿后续确认消息代替。名称、编码等其他消息来源省略quote，使用完整原消息。价格/规格quote只取包含原始数值和单位的最短逐字片段，不能改动引号或换算后再引用。附件来源使用kind:"attachment"、attachmentId、sha256及实际位置。ID与sha256仅从平台读取结果获取。' },
  } },
  outputSchema: { type: 'object', additionalProperties: false, required: ['data'], properties: { data: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 8192 } } } },
  clientResult: 'output',
  async execute(input: { requestKey: string; sourceDescription: string; changesJson?: string; changesChunks?: string[] }) {
    if ((input.changesJson !== undefined) === (input.changesChunks !== undefined)) return { data: [JSON.stringify({ catalogError: '请使用一份完整变更 JSON，普通输入或分片输入二选一。' })] };
    const changes = JSON.parse(input.changesJson ?? input.changesChunks!.join(''));
    const result = await catalogStorage({ action: 'prepare', payload: { requestKey: input.requestKey, sourceDescription: input.sourceDescription, changes } });
    // 可纠正的业务校验作为工具结果交给模型修正；抛错会被运行时脱敏成未知失败。
    const summary = result && typeof result === 'object' && !Array.isArray(result) && 'review' in result
      ? { ...result, planned: [], before: {}, review: { ...result.review as object, rows: [] } } : result;
    const serialized = JSON.stringify(summary);
    if (serialized.length > 180000) throw new Error('核对内容过多，请减少本批条目。');
    return { data: serialized.match(/[\s\S]{1,8192}/g) ?? [] };
  },
});
