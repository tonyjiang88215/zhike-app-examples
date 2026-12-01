import { runtimePersonnel } from '../personnel/runtime.js';
import type { RemoveBindingInput } from '../personnel/service.js';

export default async function (input: RemoveBindingInput) {
  await runtimePersonnel().removeBinding(input);
  return { removed: true };
}
