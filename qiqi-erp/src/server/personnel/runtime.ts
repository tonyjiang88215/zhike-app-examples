import * as platform from '../zhike-open-api.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { createPersonnelService } from './service.js';

export function runtimePersonnel() {
  return createPersonnelService({ platform, directory: runtimeDirectory(), environmentKey: ERP_ENVIRONMENT_KEY });
}
