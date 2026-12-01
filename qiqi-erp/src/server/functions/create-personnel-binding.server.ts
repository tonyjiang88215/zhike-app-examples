import { runtimePersonnel } from '../personnel/runtime.js';
import type { CreateBindingInput } from '../personnel/service.js';

export default async function (input: CreateBindingInput) {
  return { ...await runtimePersonnel().createBinding(input) };
}
