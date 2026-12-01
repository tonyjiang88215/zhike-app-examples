import { runtimePersonnel } from '../personnel/runtime.js';

export default async function (input: { id: string }) {
  const member = await runtimePersonnel().readMember(input?.id);
  return member ? { ...member } : null;
}
