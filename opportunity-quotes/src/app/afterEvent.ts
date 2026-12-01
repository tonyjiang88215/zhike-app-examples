/** NativeDOM 要求触发回调的节点在事件完成前仍存在，移除行在下一任务执行。 */
export function afterEvent(action: () => void): void { setTimeout(action, 0); }
