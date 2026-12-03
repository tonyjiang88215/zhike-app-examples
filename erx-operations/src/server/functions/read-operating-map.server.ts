import { readOperatingMap } from '../operating-erp-map.js';

export default async function readOperatingMapFunction(input: { forceRefresh?: boolean }) {
  return readOperatingMap({ forceRefresh: Boolean(input?.forceRefresh) });
}

