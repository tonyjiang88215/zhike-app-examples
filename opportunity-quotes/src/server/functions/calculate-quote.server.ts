import type { JsonValue } from '@77-zhike/app-sdk';
import { createSnapshot, publicDocument } from '../../domain/quote.js';

/** 仅校验与计算，不访问 Record、成员权限或安装配置。 */
export default async function calculateQuote(input: JsonValue) {
  const snapshot = createSnapshot(input);
  return { snapshot, publicDocument: publicDocument(snapshot) };
}
