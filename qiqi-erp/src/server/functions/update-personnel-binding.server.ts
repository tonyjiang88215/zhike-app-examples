import { runtimePersonnel } from '../personnel/runtime.js';
import type { UpdateBindingInput } from '../personnel/service.js';

export default async function (input: UpdateBindingInput) {
  return { ...await runtimePersonnel().updateBinding(input) };
}
