import { runtimeDirectory } from '../erp/runtime.js';

export default async function (input: { id: string }) {
  return runtimeDirectory().getPerson(input?.id);
}
