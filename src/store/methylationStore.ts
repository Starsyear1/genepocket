/**
 * 甲基化位点预测的勾选状态（跨页面：工具页 → 序列页 / 图谱页）。
 *
 * CpG 与其他三个系统互斥：勾 CpG 会清掉前三个，勾前三个任一会清掉 CpG。
 * 不持久化：与 ORF 轨道一致，避免把上一个质粒的设置带到新文档。
 */
import { create } from 'zustand';

import {
  EMPTY_METHYL_SELECTIONS,
  type MethylSelections,
  type MethylSystem,
} from '../core/methylation';

export interface MethylState {
  selections: MethylSelections;
  /** 在序列页把被甲基化的碱基加粗 */
  showInSequence: boolean;
  toggle: (system: MethylSystem) => void;
  setShowInSequence: (show: boolean) => void;
  clear: () => void;
}

export const useMethylStore = create<MethylState>((set) => ({
  selections: { ...EMPTY_METHYL_SELECTIONS },
  showInSequence: true,
  toggle: (system) =>
    set((state) => {
      if (system === 'cpg') {
        const next = !state.selections.cpg;
        return {
          selections: {
            dam: false,
            dcm: false,
            typeI: false,
            cpg: next,
          },
        };
      }
      return {
        selections: {
          ...state.selections,
          [system]: !state.selections[system],
          cpg: false,
        },
      };
    }),
  setShowInSequence: (showInSequence) => set({ showInSequence }),
  clear: () =>
    set({ selections: { ...EMPTY_METHYL_SELECTIONS }, showInSequence: true }),
}));

export default useMethylStore;
