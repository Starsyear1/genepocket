/**
 * 兼容 wrapper（浮层 worker 改造）。
 * 保留原 props 签名；把酶详情的打开转交 gpOverlayStore，
 * 实际 UI 由 GpOverlays / EnzymeDetailOverlay 统一渲染（7 分区详情）。
 */
import { useEffect, useRef } from 'react';

import { useGpOverlayStore } from '../../store/gpOverlayStore';
import type { EnzymeSite } from '../../types';

export interface EnzymeSiteSheetProps {
  open: boolean;
  enzymeName: string | null;
  sites: readonly EnzymeSite[];
  seqLength: number;
  showOnTrack: boolean;
  onToggleTrack: () => void;
  onClose: () => void;
  onJump: (base: number) => void;
}

/** 酶切位点详情（兼容 wrapper） */
export function EnzymeSiteSheet(props: EnzymeSiteSheetProps): JSX.Element | null {
  const overlayId = useGpOverlayStore((s) => s.id);

  useEffect(() => {
    if (props.open) {
      useGpOverlayStore.getState().open('enzyme', { enzymeName: props.enzymeName });
    }
  }, [props.open, props.enzymeName]);

  // 浮层被用户关掉后把 open 复位：否则再次点击同一个酶时 open 仍是 true，
  // effect 不触发 → 「第二次查看没反应」。
  const prevOverlayRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = overlayId;
    if (props.open && prev === 'enzyme' && overlayId !== 'enzyme') {
      props.onClose();
    }
  }, [props.open, overlayId, props.onClose]);

  return null;
}

export default EnzymeSiteSheet;
