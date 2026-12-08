/**
 * 甲基化位点预测（工具页）。
 *
 * 勾选 dam / dcm / EcoBI / EcoKI / CpG 后，按当前序列扫出可能的甲基化位点：
 * - CpG 与其他三个系统互斥（真核 vs 大肠杆菌），互选时另一侧置灰；
 * - 「在序列中显示」勾选后，序列页把被甲基化的碱基浅蓝高亮；
 * - 图谱页只在**线性**视图标出位点，环形视图不显示。
 */
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import {
  METHYL_SYSTEM_LABEL,
  scanMethylation,
  selectionSummary,
  type MethylSystem,
} from '../../core/methylation';
import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useMethylStore } from '../../store/methylationStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import TopBar from '../components/TopBar';

interface SystemRow {
  system: MethylSystem;
  name: string;
  motif: string;
  noteZh: string;
  noteEn: string;
}

const SYSTEM_ROWS: SystemRow[] = [
  { system: 'dam', name: 'dam', motif: 'GATC', noteZh: '腺嘌呤 N6 甲基化', noteEn: 'Adenine N6 methylation' },
  { system: 'dcm', name: 'dcm', motif: 'CCWGG', noteZh: '内部胞嘧啶 C5 甲基化', noteEn: 'Internal cytosine C5 methylation' },
  { system: 'typeI', name: 'EcoBI / EcoKI', motif: 'I 型识别序列', noteZh: '每链 1 个腺嘌呤', noteEn: 'One adenine per strand' },
  { system: 'cpg', name: 'CpG', motif: 'CG', noteZh: '胞嘧啶 C5 甲基化（真核）', noteEn: 'Cytosine C5 methylation (eukaryotic)' },
];

/** 识别序列里把被甲基化的碱基加粗 */
function MotifText(props: { motif: string; offsets: number[] }): JSX.Element {
  const marks = new Set(props.offsets);
  return (
    <Typography
      component="span"
      sx={{ fontFamily: 'var(--gp-font-mono)', fontSize: 13, letterSpacing: 0.5 }}
    >
      {props.motif.split('').map((char, index) => (
        <Box component="span" key={index} sx={{ fontWeight: marks.has(index) ? 800 : 500 }}>
          {char}
        </Box>
      ))}
    </Typography>
  );
}

export function MethylationPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const doc = useDocStore((state) => state.current);
  const selections = useMethylStore((state) => state.selections);
  const showInSequence = useMethylStore((state) => state.showInSequence);
  const toggle = useMethylStore((state) => state.toggle);
  const setShowInSequence = useMethylStore((state) => state.setShowInSequence);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);

  const result = useMemo(
    () =>
      doc === null
        ? null
        : scanMethylation(doc.sequence, doc.topology, selections),
    [doc, selections],
  );

  const cpgLocked = selections.cpg;
  const ecoliSelected = selections.dam || selections.dcm || selections.typeI;

  const counts = useMemo(() => {
    const map: Partial<Record<MethylSystem, number>> = {};
    for (const site of result?.sites ?? []) {
      map[site.system] = (map[site.system] ?? 0) + 1;
    }
    return map;
  }, [result]);

  const jumpTo = (base: number): void => {
    if (doc === null) {
      return;
    }
    const end = Math.min(doc.seqLength, base + 1);
    setSelection({ start: base, end });
    setHighlight({ start: base, end }, 'enzyme');
    setTab('seq');
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={T('gp.methyl.title', '甲基化位点预测', 'Methylation site prediction')}
        subtitle={doc === null ? undefined : doc.name}
        onBack={() => void back()}
      />

      {doc === null ? (
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 3 }}>
          <Typography sx={{ color: tokens.text.secondary, fontSize: 14, textAlign: 'center' }}>
            {T('gp.methyl.noSeq', '请先打开一个序列', 'Open a sequence first')}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ flex: '1 1 auto', overflowY: 'auto', px: 2, py: 1.5 }}>
          <Box
            sx={{
              bgcolor: tokens.bg.surface,
              border: `1px solid ${tokens.border}`,
              borderRadius: 2,
              px: 1.5,
              py: 0.5,
            }}
          >
            {SYSTEM_ROWS.map((row) => {
              const checked = selections[row.system];
              const disabled =
                row.system === 'cpg' ? ecoliSelected : cpgLocked;
              return (
                <Box
                  key={row.system}
                  role="checkbox"
                  aria-checked={checked}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) {
                      toggle(row.system);
                    }
                  }}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    py: 0.75,
                    opacity: disabled ? 0.38 : 1,
                    cursor: disabled ? 'default' : 'pointer',
                  }}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    tabIndex={-1}
                    sx={{ p: 0.5, ml: -0.5 }}
                  />
                  <Box sx={{ minWidth: 0, flex: '1 1 auto' }}>
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                      <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{row.name}</Typography>
                      <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                        {row.motif}
                      </Typography>
                    </Box>
                    <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                      {language === 'zh' ? row.noteZh : row.noteEn}
                    </Typography>
                  </Box>
                  {counts[row.system] !== undefined && (
                    <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                      {T('gp.methyl.count', `${counts[row.system]} 个`, `${counts[row.system]} site(s)`)}
                    </Typography>
                  )}
                </Box>
              );
            })}
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, py: 0.75 }}>
              {T(
                'gp.methyl.exclusive',
                'CpG 与大肠杆菌甲基化系统互斥，只能二选一。',
                'CpG and E. coli methylation systems are mutually exclusive.',
              )}
            </Typography>
          </Box>

          <Box
            role="checkbox"
            aria-checked={showInSequence}
            onClick={() => setShowInSequence(!showInSequence)}
            sx={{
              mt: 1.5,
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              cursor: 'pointer',
            }}
          >
            <Checkbox checked={showInSequence} tabIndex={-1} sx={{ p: 0.5, ml: -0.5 }} />
            <Typography sx={{ fontSize: 13 }}>
              {T(
                'gp.methyl.showInSeq',
                '在序列中显示（被甲基化的碱基浅蓝高亮）',
                'Show in sequence (methylated bases highlighted in light blue)',
              )}
            </Typography>
          </Box>

          <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
              {T('gp.methyl.sites', '本系列位点', 'Sites in this series')}
            </Typography>
            <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
              {selectionSummary(selections)}
              {result === null || result.sites.length === 0
                ? ''
                : T('gp.methyl.total', ` · 共 ${result.sites.length} 个`, ` · ${result.sites.length} total`)}
            </Typography>
          </Box>
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.25 }}>
            {T(
              'gp.methyl.mapHint',
              '图谱页线性视图标出；环形视图不显示。',
              'Shown on the linear map only; not drawn in circular view.',
            )}
          </Typography>

          <Box sx={{ mt: 1, pb: 3 }}>
            {result === null || result.sites.length === 0 ? (
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary, py: 2, textAlign: 'center' }}>
                {ecoliSelected || cpgLocked
                  ? T('gp.methyl.emptyNone', '当前选择下没有找到甲基化位点', 'No methylation sites found for the current selection')
                  : T('gp.methyl.emptyPick', '请先勾选上面的甲基化系统', 'Select a methylation system above first')}
              </Typography>
            ) : (
              result.sites.map((site, index) => (
                <ButtonBase
                  key={`${site.enzyme}-${site.start}-${index}`}
                  onClick={() => jumpTo(site.start)}
                  sx={{
                    width: '100%',
                    justifyContent: 'flex-start',
                    gap: 1.5,
                    py: 0.75,
                    px: 0.5,
                    borderBottom: `1px solid ${tokens.border}`,
                    textAlign: 'left',
                  }}
                >
                  <Typography
                    sx={{
                      width: 62,
                      flex: '0 0 auto',
                      fontSize: 12,
                      fontWeight: 600,
                      color: tokens.primary,
                    }}
                  >
                    {site.enzyme}
                  </Typography>
                  <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                    <MotifText motif={site.motif} offsets={site.topOffsets} />
                  </Box>
                  <Typography
                    sx={{
                      flex: '0 0 auto',
                      fontSize: 12,
                      color: tokens.text.secondary,
                      fontFamily: 'var(--gp-font-mono)',
                    }}
                  >
                    {site.start + 1}
                  </Typography>
                </ButtonBase>
              ))
            )}
            {result?.truncated === true && (
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary, py: 1 }}>
                {T('gp.methyl.truncated', '位点过多，仅显示前 2000 个。', 'Too many sites; only the first 2000 are shown.')}
              </Typography>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
}

export default MethylationPage;
