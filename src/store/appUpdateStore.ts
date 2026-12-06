/**
 * App 版本检查 store（设置页「检查更新」+ 启动自动检查）。
 *
 * 持久化：localStorage `gp.appUpdate.v1`，只记录上次检查时间（轻量）。
 * 自动检查每天最多一次；手动检查不受限制。
 * 检查失败只记录时间，不弹窗（自动检查完全静默）。
 */
import { create } from 'zustand';

import { checkForUpdate, type UpdateInfo } from '../core/update';

const KEY = 'gp.appUpdate.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

interface Persisted {
  lastCheckedAt: number | null;
}

function loadPersisted(): Persisted {
  if (typeof window === 'undefined') {
    return { lastCheckedAt: null };
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return { lastCheckedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    return {
      lastCheckedAt: typeof parsed.lastCheckedAt === 'number' ? parsed.lastCheckedAt : null,
    };
  } catch {
    return { lastCheckedAt: null };
  }
}

function saveLastCheckedAt(lastCheckedAt: number): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ lastCheckedAt }));
  } catch {
    // localStorage 不可用（隐私模式等）：只影响自动检查频率，不影响功能
  }
}

export interface AppUpdateState {
  lastCheckedAt: number | null;
  checking: boolean;
  /** 最近一次检查发现的更新；null = 已是最新或尚未检查 */
  info: UpdateInfo | null;
  /** 设置 Tab 红点：发现更新且用户还没点开过 */
  dot: boolean;
  markChecking: () => void;
  /** 检查成功：info = null 表示已最新 */
  applyInfo: (info: UpdateInfo | null) => void;
  /** 检查失败：只更新时间，不清掉之前发现的更新 */
  markChecked: () => void;
  /** 用户已打开更新弹窗：清红点 */
  markSeen: () => void;
}

export const useAppUpdateStore = create<AppUpdateState>((set) => ({
  ...loadPersisted(),
  checking: false,
  info: null,
  dot: false,
  markChecking: () => set({ checking: true }),
  applyInfo: (info) => {
    const now = Date.now();
    saveLastCheckedAt(now);
    set({ checking: false, info, dot: info !== null, lastCheckedAt: now });
  },
  markChecked: () => {
    const now = Date.now();
    saveLastCheckedAt(now);
    set({ checking: false, lastCheckedAt: now });
  },
  markSeen: () => set({ dot: false }),
}));

export type AppUpdateResult =
  | { kind: 'update'; info: UpdateInfo }
  | { kind: 'latest' }
  | { kind: 'error' }
  | { kind: 'skipped' }
  | { kind: 'busy' };

/**
 * 检查更新。
 * @param mode manual = 设置页点击（总是请求）；auto = 启动自动检查（每天最多一次）
 */
export async function checkAppUpdate(
  mode: 'manual' | 'auto',
  currentVersion: string,
): Promise<AppUpdateResult> {
  const state = useAppUpdateStore.getState();
  if (state.checking) {
    return { kind: 'busy' };
  }
  if (
    mode === 'auto' &&
    state.lastCheckedAt !== null &&
    Date.now() - state.lastCheckedAt < DAY_MS
  ) {
    return { kind: 'skipped' };
  }
  state.markChecking();
  try {
    const info = await checkForUpdate(currentVersion);
    useAppUpdateStore.getState().applyInfo(info);
    return info === null ? { kind: 'latest' } : { kind: 'update', info };
  } catch {
    useAppUpdateStore.getState().markChecked();
    return { kind: 'error' };
  }
}

/** 启动自动检查（AppShell 挂载时延迟调用；结果只体现为红点，不打断用户） */
export async function maybeAutoCheckAppUpdate(currentVersion: string): Promise<void> {
  await checkAppUpdate('auto', currentVersion);
}
