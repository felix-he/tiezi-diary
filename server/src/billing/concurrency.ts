/** 按用户串行化 AI 回合，防止并发请求绕过额度与费用上限。 */
import { JournalError } from "../journal-service";

const holders = new Map<number, number>();

/** 尝试占用该用户的进程内锁；已被占用时拒绝并发请求。 */
export function acquireUserLock(userId: number): void {
  const current = holders.get(userId) ?? 0;
  if (current > 0) {
    throw new JournalError(409, "铁子正在回复上一条消息，请稍后重试");
  }
  holders.set(userId, 1);
}

/** 释放该用户的进程内锁；重复释放视为空操作。 */
export function releaseUserLock(userId: number): void {
  holders.delete(userId);
}

/** 测试辅助：清空全部锁，避免用例互相干扰。 */
export function resetUserLocksForTests(): void {
  holders.clear();
}

/** 当前用户是否仍持有锁。 */
export function isUserLocked(userId: number): boolean {
  return (holders.get(userId) ?? 0) > 0;
}
