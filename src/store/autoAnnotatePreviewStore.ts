/**
 * 自动注释预览弹窗的全局状态。
 *
 * 序列页的「更多 → 自动标注全序列」和图谱区的「自动注释」共用同一个弹窗，
 * 避免两个入口出现不同的行为。
 */
import { create } from 'zustand';

import type { AnnotationCandidate } from '../core/autoAnnotate';

export interface AutoAnnotatePreviewState {
  open: boolean;
  candidates: AnnotationCandidate[];
  show: (candidates: AnnotationCandidate[]) => void;
  close: () => void;
}

export const useAutoAnnotatePreviewStore = create<AutoAnnotatePreviewState>()((set) => ({
  open: false,
  candidates: [],
  show: (candidates) => set({ open: true, candidates }),
  close: () => set({ open: false, candidates: [] }),
}));
