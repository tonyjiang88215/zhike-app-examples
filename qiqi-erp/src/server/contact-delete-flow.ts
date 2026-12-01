/** 删除事件只作用于已经确认的配对；重复通知不重复写入。 */
export async function deleteContactPair(ports: {
  sourceExists: () => Promise<boolean>;
  targetExists: () => Promise<boolean>;
  deleteTarget: () => Promise<void>;
}) {
  if (await ports.sourceExists()) return { ignored: 'source_still_exists' };
  if (!await ports.targetExists()) return { deleted: false };
  await ports.deleteTarget();
  if (await ports.targetExists()) throw new Error('contact_delete_readback_failed');
  return { deleted: true };
}
