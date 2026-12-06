/**
 * 常见元件预设（新增特征时的快捷选项，ARCHITECTURE §2 / T12）。
 * 颜色留空表示「按类型取默认色」（io/colorMap.ts）。
 */
import type { FeatureType } from '../types';

export interface FeaturePreset {
  /** i18n key 后缀，UI 用 `feature.preset.<id>` 取显示名 */
  id: string;
  name: string;
  type: FeatureType;
  /** 可选覆盖色；undefined = 用类型默认色 */
  color?: string;
}

export const FEATURE_PRESETS: readonly FeaturePreset[] = Object.freeze([
  { id: 'promoter', name: 'Promoter', type: 'promoter' },
  { id: 'cmv', name: 'CMV promoter', type: 'promoter' },
  { id: 't7', name: 'T7 promoter', type: 'promoter' },
  { id: 'cds', name: 'CDS', type: 'cds' },
  { id: 'egfp', name: 'EGFP', type: 'cds' },
  { id: 'terminator', name: 'Terminator', type: 'terminator' },
  { id: 'bgh', name: 'BGH poly(A)', type: 'polyA' },
  { id: 'ori', name: 'ori', type: 'ori' },
  { id: 'ampr', name: 'AmpR', type: 'resistance' },
  { id: 'kanr', name: 'KanR', type: 'resistance' },
  { id: 'his6', name: '6xHis', type: 'tag' },
  { id: 'misc', name: 'Misc feature', type: 'misc' },
]);
