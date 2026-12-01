import { runtimePersonnel } from '../personnel/runtime.js';
import type { ListBindingsInput } from '../personnel/service.js';

export default async function (input: ListBindingsInput) {
  const page = await runtimePersonnel().listBindings(input);
  return { items: page.items.map(link => ({ ...link })), nextCursor: page.nextCursor };
}
