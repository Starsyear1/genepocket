/**
 * GenePad 全部浮层的统一渲染入口（由 AppShell 挂载，浮层 worker 独占）。
 *
 * 分发契约：
 * - 悬浮锚定型：more / context / replace
 * - 全屏型：enzyme / properties / annotations / primers / history / settings
 * - 底部抽屉型：primerEditor / featureEditor / goto
 *
 * 已按用户最新反馈取消四个增强功能面板（CRISPR / 电泳 / 上色 / BLAST），
 * 对应的 id 走到 default 分支返回 null，不再引用 GpFeaturePanels。
 */
import { useGpOverlayStore } from '../../store/gpOverlayStore';
import { useUiStore } from '../../store/uiStore';
import { ContextMenuOverlay } from './overlays/ContextMenuOverlay';
import {
  FeatureEditorOverlay,
  GotoOverlay,
  InsertOverlay,
  PrimerEditorOverlay,
  ReplaceOverlay,
} from './overlays/EditorOverlays';
import { EnzymeDetailOverlay } from './overlays/EnzymeDetailOverlay';
import { EnzymeQuickOverlay } from './overlays/EnzymeQuickOverlay';
import { EnzymeSettingsOverlay } from './overlays/EnzymeSettingsOverlay';
import {
  AnnotationsOverlay,
  HistoryOverlay,
  PropertiesOverlay,
  SettingsOverlay,
} from './overlays/InfoOverlays';
import { MoreMenuOverlay } from './overlays/MoreMenuOverlay';

/** 浮层分发器 */
export function GpOverlays(): JSX.Element | null {
  const id = useGpOverlayStore((s) => s.id);
  const payload = useGpOverlayStore((s) => s.payload);
  // 订阅语言：切换语言时让整个浮层树重渲染，gpT() 取到新字典
  useUiStore((s) => s.language);

  switch (id) {
    case 'more':
      return <MoreMenuOverlay anchor={payload.anchor} />;
    case 'context':
      return <ContextMenuOverlay anchor={payload.anchor} range={payload.range} />;
    case 'enzyme':
      return (
        <EnzymeDetailOverlay
          enzymeName={payload.enzymeName ?? ''}
          enzymeSite={payload.enzymeSite}
        />
      );
    case 'enzymeQuick':
      return (
        <EnzymeQuickOverlay
          anchor={payload.anchor ?? null}
          enzymeName={payload.enzymeName ?? ''}
          enzymeSite={payload.enzymeSite ?? null}
        />
      );
    case 'enzymeSettings':
      return <EnzymeSettingsOverlay />;
    case 'primerEditor':
      return <PrimerEditorOverlay range={payload.range} primerId={payload.primerId ?? null} />;
    case 'featureEditor':
      return <FeatureEditorOverlay range={payload.range} featureId={payload.featureId ?? null} />;
    case 'replace':
      return <ReplaceOverlay anchor={payload.anchor} range={payload.range} />;
    case 'insert':
      return <InsertOverlay anchor={payload.anchor} range={payload.range} />;
    case 'goto':
      return <GotoOverlay initialBase0={payload.range?.start ?? null} />;
    case 'properties':
      return <PropertiesOverlay />;
    case 'history':
      return <HistoryOverlay />;
    case 'annotations':
      return <AnnotationsOverlay mode="annotations" />;
    case 'primers':
      return <AnnotationsOverlay mode="primers" focusId={payload.primerId ?? null} />;
    case 'settings':
      return <SettingsOverlay />;
    // crispr / gel / color / blast 已取消；其余未知 id 一律不渲染
    default:
      return null;
  }
}

export default GpOverlays;
