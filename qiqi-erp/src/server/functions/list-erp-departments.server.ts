import { runtimeDirectory } from '../erp/runtime.js';

export default async function (input: { offset?: number; limit?: number; query?: string }) {
  return runtimeDirectory().listDepartments(input);
}
