/**
 * 兼容 wrapper（浮层 worker 改造）。
 * 保留原 props 签名；把「手动设计引物」的打开转交 gpOverlayStore，
 * 实际 UI 由 GpOverlays / PrimerEditorOverlay 统一渲染（手动设计再评估）。
 */
import { useEffect } from 'react';

import { useGpOverlayStore } from '../../store/gpOverlayStore';
import type { Range } from '../../types';

export interface PrimerEditorSheetProps {
  open: boolean;
  seqLength: number;
  /** 打开时的选区（用于预填序列与结合区间） */
  selection: Range | null;
  /** 选区序列（正向 5'→3'） */
  selectionSeq: string;
  onClose: () => void;
}

/** 手动引物编辑（兼容 wrapper） */
export function PrimerEditorSheet(props: PrimerEditorSheetProps): JSX.Element | null {
  useEffect(() => {
    if (props.open) {
      useGpOverlayStore.getState().open('primerEditor', { range: props.selection });
    }
  }, [props.open, props.selection]);
  return null;
}

export default PrimerEditorSheet;
