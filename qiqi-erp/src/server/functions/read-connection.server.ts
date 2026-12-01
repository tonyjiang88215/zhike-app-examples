import { runtimeDirectory } from '../erp/runtime.js';

export default async function () {
  return runtimeDirectory().getContext();
}
