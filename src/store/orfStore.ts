/**
 * ORF 预测结果显示开关（跨页面：ORF 页 → 序列页 ORF 轨道）。
 *
 * 只保存「当前文档 + 已应用的 ORF 结果」，不持久化：
 * 换文档 / 关闭文件时自动清空，避免把 A 质粒的 ORF 画到 B 上。
 */
import { create } from 'zustand';

import type { Orf } from '../core/orfs';

export interface OrfDisplayState {
  docId: string | null;
  orfs: Orf[];
  /** 是否在序列页显示 ORF 轨道 */
  showInSequence: boolean;
  setResult: (docId: string, orfs: Orf[]) => void;
  setShowInSequence: (show: boolean) => void;
  clear: () => void;
}

export const useOrfStore = create<OrfDisplayState>((set) => ({
  docId: null,
  orfs: [],
  showInSequence: true,
  setResult: (docId, orfs) => set({ docId, orfs }),
  setShowInSequence: (showInSequence) => set({ showInSequence }),
  clear: () => set({ docId: null, orfs: [] }),
}));

export default useOrfStore;
