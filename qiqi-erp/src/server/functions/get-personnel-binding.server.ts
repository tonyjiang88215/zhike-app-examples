import { runtimePersonnel } from '../personnel/runtime.js';
import type { BindingIdentity } from '../personnel/service.js';

export default async function (input: BindingIdentity) {
  return { ...await runtimePersonnel().getBinding(input) };
}
