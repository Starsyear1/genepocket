/**
 * 序列导出模型：把「当前序列视图里能看到的全部元素」一次性收集好，
 * 交给 sequencePlan / sequenceDocument / pptx 渲染，保证 PDF 与 PPT 内容一致。
 *
 * 元素：双链碱基、刻度尺、注释条、引物、酶切位点、甲基化、翻译（氨基酸）、
 * 碱基着色、ORF 轨道。
 */
import { buildFeatureCodonMap } from '../core/codonUsage';
import { scanMethylation } from '../core/methylation';
import { useAnalysisStore } from '../store/analysisStore';
import {
  commonEnzymeNames,
  useEnzymeCommonStore,
} from '../store/enzymeCommonStore';
import { useEnzymeDisplayStore } from '../store/enzymeDisplayStore';
import { goldenGateEnzymeNames, useEnzymeGoldenGateStore } from '../store/goldenGateStore';
import { useMethylStore } from '../store/methylationStore';
import { useOrfStore } from '../store/orfStore';
import { useUiStore } from '../store/uiStore';
import type { BaseCase, Feature, PaintSpan, Primer, SequenceDoc } from '../types';
import { collectEnzymeMarks } from '../ui/map/enzymeDisplay';
import type { Orf } from '../core/orfs';

export interface SequenceExportEnzyme {
  name: string;
  /** 0-based 位点起点 */
  base: number;
  /** 识别序列长度 */
  length: number;
}

export interface SequenceExportModel {
  doc: SequenceDoc;
  features: Feature[];
  primers: Primer[];
  enzymes: SequenceExportEnzyme[];
  /** 0-based 甲基化碱基（按链） */
  methylTop: Set<number>;
  methylBottom: Set<number>;
  paints: PaintSpan[];
  /** 密码子最左碱基（0-based）→ 单字母氨基酸 */
  codonAa: ReadonlyMap<number, string>;
  orfs: Orf[];
  /** 序列碱基大小写 */
  baseCase: BaseCase;
  showTranslation: boolean;
  showEnzymes: boolean;
  showRuler: boolean;
  showFeatures: boolean;
  showMethylation: boolean;
}

/**
 * 收集导出模型。会先等待酶切位点缓存就绪（未计算时自动计算），
 * 因此必须在分享文件前 await。
 */
export async function buildSequenceExportModel(doc: SequenceDoc): Promise<SequenceExportModel> {
  await useAnalysisStore.getState().ensureSites();

  const seqView = useUiStore.getState().settings.seqView;
  const enzymeDisplay = useEnzymeDisplayStore.getState();
  const commonNames = commonEnzymeNames(useEnzymeCommonStore.getState().custom);
  const goldenGateNames = goldenGateEnzymeNames(useEnzymeGoldenGateStore.getState().custom);
  const methyl = useMethylStore.getState();
  const orfState = useOrfStore.getState();
  const analysis = useAnalysisStore.getState();

  const features = doc.features.filter(
    (feature) => feature.hidden !== true && feature.end !== feature.start,
  );
  const primers = [...doc.primers];

  // 酶切位点：与序列视图共用 collectEnzymeMarks（显示开关 / 酶池 / 筛选方案 /
  // 手动模式 / 自定义酶 / 24 个上限 / <4bp 过滤全部一致），
  // 取样窗口改为整条序列（导出内容就是整条序列）。
  const enzymeMarks = collectEnzymeMarks({
    sitesByEnzyme: analysis.sitesByEnzyme,
    siteTotals: analysis.siteTotals,
    prefs: {
      libs: enzymeDisplay.libs,
      filters: enzymeDisplay.filters,
      priceMax: enzymeDisplay.priceMax,
      manualMode: enzymeDisplay.manualMode,
      manualSelected: enzymeDisplay.manualSelected,
      custom: enzymeDisplay.custom,
      archived: enzymeDisplay.archived,
      commonNames,
      goldenGateNames,
    },
    showOnSeq: enzymeDisplay.showOnSeq,
    emphasis: new Set(useUiStore.getState().enzymeEmphasis),
    window: { start: 0, end: doc.sequence.length },
  });
  const enzymes: SequenceExportEnzyme[] = enzymeMarks.map((mark) => ({
    name: mark.name,
    base: mark.base,
    length: Math.max(4, mark.siteEnd - mark.siteStart),
  }));

  // 甲基化：与序列视图同口径 —— 打开「在序列中显示」、至少勾选一个系统、
  // 且扫描到位点时才显示；否则导出也不显示。
  const methylActive =
    methyl.showInSequence && Object.values(methyl.selections).some(Boolean);
  const methylScan = methylActive
    ? scanMethylation(doc.sequence, doc.topology, methyl.selections)
    : null;
  const showMethylation = methylScan !== null && methylScan.sites.length > 0;

  const codonAa =
    seqView.showTranslation === true
      ? buildFeatureCodonMap({ ...doc, features })
      : new Map<number, string>();

  const orfs =
    orfState.showInSequence && orfState.docId === doc.id ? orfState.orfs : [];

  return {
    doc,
    features,
    primers,
    enzymes,
    methylTop: showMethylation && methylScan !== null ? methylScan.topBases : new Set<number>(),
    methylBottom:
      showMethylation && methylScan !== null ? methylScan.bottomBases : new Set<number>(),
    paints: doc.paint ?? [],
    codonAa,
    orfs,
    baseCase: seqView.baseCase,
    showTranslation: seqView.showTranslation === true,
    // 序列区没有可见酶位点（总开关关闭 / 筛选后为空）时导出也不画酶名行
    showEnzymes: seqView.showEnzymeTrack === true && enzymes.length > 0,
    showRuler: seqView.showRuler === true,
    showFeatures: seqView.showFeatureTrack === true,
    showMethylation,
  };
}
