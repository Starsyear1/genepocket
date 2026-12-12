/**
 * 计算器草稿（localStorage）。
 *
 * 目的：离开计算器页面（切 Tab / 返回工具列表）再回来时，恢复上一次填写的内容
 * 以及正在编辑的历史记录，不重新初始化。卸载应用或清除数据后草稿才会消失。
 */
const PREFIX = 'gp.calcDraft.v1.';

export interface CalcDraft<T> {
  payload: T;
  /** 当前正在编辑的历史记录 id（null = 全新体系） */
  editingId: string | null;
  updatedAt: number;
}

/** 读取草稿；没有或格式非法返回 null */
export function loadCalcDraft<T>(kind: string): CalcDraft<T> | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + kind);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') {
      return null;
    }
    const item = parsed as { payload?: unknown; editingId?: unknown; updatedAt?: unknown };
    if (item.payload === null || typeof item.payload !== 'object') {
      return null;
    }
    return {
      payload: item.payload as T,
      editingId: typeof item.editingId === 'string' ? item.editingId : null,
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function saveCalcDraft<T>(kind: string, payload: T, editingId: string | null): void {
  try {
    const draft: CalcDraft<T> = { payload, editingId, updatedAt: Date.now() };
    window.localStorage.setItem(PREFIX + kind, JSON.stringify(draft));
  } catch {
    // 存储配额不足 / 隐私模式：草稿不持久化，不影响计算
  }
}

export function clearCalcDraft(kind: string): void {
  try {
    window.localStorage.removeItem(PREFIX + kind);
  } catch {
    // 忽略
  }
}
