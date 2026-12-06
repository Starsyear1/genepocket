/**
 * 选区多肽分析。
 *
 * 对当前框选区间按标准遗传密码翻译（可选正向/反向），给出
 * ProtParam 口径的分子量、pI、消光系数、不稳定指数、氨基酸频次和净电荷。
 * 分子量不考虑后修饰，Cys 按完全还原处理。
 */
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import { sliceRange } from '../../core/coords';
import { formatRange } from '../../core/format';
import { translate } from '../../core/geneticCode';
import {
  analyzeProtein,
  frequencyRows,
  proteinSummary,
} from '../../core/protein';
import { reverseComplementKeepCase } from '../../core/seq';
import { gpT } from '../../i18n/gp';
import { writeClipboard } from '../../native/clipboard';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { Range, SequenceDoc } from '../../types';

export interface PeptideAnalysisDialogProps {
  open: boolean;
  onClose: () => void;
  doc: SequenceDoc | null;
  range: Range | null;
}

type Strand = 'forward' | 'reverse';

/** 中文界面下的氨基酸全称（单字母缩写保留） */
const ZH_AA_NAMES: Record<string, string> = {
  A: '丙氨酸',
  C: '半胱氨酸',
  D: '天冬氨酸',
  E: '谷氨酸',
  F: '苯丙氨酸',
  G: '甘氨酸',
  H: '组氨酸',
  I: '异亮氨酸',
  K: '赖氨酸',
  L: '亮氨酸',
  M: '甲硫氨酸',
  N: '天冬酰胺',
  P: '脯氨酸',
  Q: '谷氨酰胺',
  R: '精氨酸',
  S: '丝氨酸',
  T: '苏氨酸',
  V: '缬氨酸',
  W: '色氨酸',
  Y: '酪氨酸',
  O: '吡咯赖氨酸',
  U: '硒代半胱氨酸',
};

export function PeptideAnalysisDialog(props: PeptideAnalysisDialogProps): JSX.Element | null {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const [strand, setStrand] = useState<Strand>('forward');

  const data = useMemo(() => {
    if (props.doc === null || props.range === null) {
      return null;
    }
    const dna = sliceRange(props.doc.sequence, props.range, props.doc.topology);
    const oriented = strand === 'reverse' ? reverseComplementKeepCase(dna) : dna;
    const protein = translate(oriented);
    const analysis = analyzeProtein(protein);
    return {
      dna: oriented,
      protein,
      analysis,
      rows: frequencyRows(analysis),
      position: formatRange(props.range, props.doc.seqLength, props.doc.topology),
    };
  }, [props.doc, props.range, strand]);

  if (!props.open || data === null) {
    return null;
  }

  const { analysis, rows } = data;
  const summary = proteinSummary(data.protein);
  const partial = data.dna.length % 3 !== 0;

  const tableCell = {
    px: 1,
    py: 0.55,
    fontSize: 12,
    borderBottom: `1px solid ${tokens.border}`,
  } as const;

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <Box sx={{ px: 2, pt: 1.5, pb: 1, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography sx={{ fontSize: 17, fontWeight: 800 }}>
            {gpT('gp.peptide.title', '多肽分析', 'Peptide analysis')}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {data.position} ({strand === 'forward'
              ? gpT('gp.peptide.forward', '正向', 'Forward')
              : gpT('gp.peptide.reverse', '反向', 'Reverse')}) · {analysis.length} aa
          </Typography>
        </Box>
        <IconButton aria-label="close" size="small" onClick={props.onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      <Box sx={{ px: 2, pb: 2, overflowY: 'auto' }}>
        <Box
          sx={{
            p: 1.25,
            borderRadius: 2,
            border: `1px solid ${tokens.border}`,
            bgcolor: tokens.bg.surface,
            mb: 1.25,
          }}
        >
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
            {gpT('gp.peptide.summary', '摘要', 'Summary')}
          </Typography>
          <Typography sx={{ fontSize: 15, fontWeight: 700, mt: 0.25, wordBreak: 'break-all' }}>
            {summary}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
              {gpT('gp.peptide.length', '长度', 'Length')} {analysis.length} aa
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={strand}
              onChange={(_, value: Strand | null) => {
                if (value !== null) {
                  setStrand(value);
                }
              }}
              sx={{ height: 28 }}
            >
              <ToggleButton value="forward" sx={{ px: 1, fontSize: 10 }}>
                {gpT('gp.peptide.forward', '正向', 'Forward')}
              </ToggleButton>
              <ToggleButton value="reverse" sx={{ px: 1, fontSize: 10 }}>
                {gpT('gp.peptide.reverse', '反向', 'Reverse')}
              </ToggleButton>
            </ToggleButtonGroup>
            <Button
              size="small"
              startIcon={<ContentCopyIcon fontSize="small" />}
              onClick={() => void writeClipboard(analysis.sequence)}
              sx={{ minHeight: 28, fontSize: 10.5 }}
            >
              {gpT('gp.peptide.copy', '复制多肽', 'Copy peptide')}
            </Button>
          </Box>
          {partial && (
            <Typography sx={{ fontSize: 10.5, color: tokens.warning, mt: 0.5 }}>
              {gpT(
                'gp.peptide.partial',
                '选区长度不是 3 的倍数，末尾 1–2 个碱基未翻译。',
                'Selection length is not a multiple of 3; the last 1–2 bases are not translated.',
              )}
            </Typography>
          )}
          {analysis.hasInternalStop && (
            <Typography sx={{ fontSize: 10.5, color: tokens.warning, mt: 0.5 }}>
              {gpT(
                'gp.peptide.stop',
                '序列内部存在终止密码子；性质计算已忽略终止符。',
                'Internal stop codon found; stop symbols are ignored in the calculations.',
              )}
            </Typography>
          )}
        </Box>

        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.5 }}>
          {gpT('gp.peptide.properties', '性质', 'Properties')}
        </Typography>
        <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 1.5, overflow: 'hidden', mb: 1.25 }}>
          {[
            [gpT('gp.peptide.mw', '分子量', 'Molecular weight'), `${analysis.molecularWeight.toFixed(2)} Da`],
            [gpT('gp.peptide.pi', '等电点 pI', 'Isoelectric point'), analysis.pI.toFixed(2)],
            [
              gpT('gp.peptide.extReduced', '消光系数（Cys 还原）', 'Extinction (Cys reduced)'),
              `${analysis.extinctionReduced.toFixed(2)} M⁻¹cm⁻¹`,
            ],
            [
              gpT('gp.peptide.absReduced', '吸光度 0.1%（1 g/L）', 'Abs 0.1% (1 g/l)'),
              analysis.abs01Reduced.toFixed(3),
            ],
            [
              gpT('gp.peptide.extOxidized', '消光系数（Cys 氧化）', 'Extinction (Cys oxidized)'),
              `${analysis.extinctionOxidized.toFixed(2)} M⁻¹cm⁻¹`,
            ],
            [
              gpT('gp.peptide.absOxidized', '吸光度 0.1%（1 g/L）', 'Abs 0.1% (1 g/l)'),
              analysis.abs01Oxidized.toFixed(3),
            ],
            [
              gpT('gp.peptide.instability', '不稳定指数', 'Instability index'),
              `${analysis.instabilityIndex.toFixed(2)} (${analysis.stable
                ? gpT('gp.peptide.stable', '稳定', 'stable')
                : gpT('gp.peptide.unstable', '不稳定', 'unstable')})`,
            ],
          ].map(([label, value], index) => (
            <Box
              key={`${label}-${index}`}
              sx={{
                display: 'flex',
                gap: 1,
                px: 1,
                py: 0.55,
                borderBottom: `1px solid ${tokens.border}`,
                '&:last-of-type': { borderBottom: 'none' },
              }}
            >
              <Typography sx={{ flex: '1 1 auto', fontSize: 12, color: tokens.text.secondary }}>
                {label}
              </Typography>
              <Typography sx={{ fontSize: 12, fontWeight: 600, textAlign: 'right' }}>{value}</Typography>
            </Box>
          ))}
        </Box>

        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.5 }}>
          {gpT('gp.peptide.freq', '氨基酸频次', 'Amino acid frequencies')}
        </Typography>
        <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 1.5, overflow: 'hidden', mb: 1.25 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 0.7fr 0.8fr', bgcolor: tokens.bg.surfaceAlt }}>
            {[
              gpT('gp.peptide.aa', '氨基酸', 'Amino acid'),
              gpT('gp.peptide.count', '数量', 'Count'),
              gpT('gp.peptide.percent', '百分比', 'Percent'),
            ].map((header) => (
              <Typography key={header} sx={{ ...tableCell, fontWeight: 700, color: tokens.text.secondary }}>
                {header}
              </Typography>
            ))}
          </Box>
          {rows.map((row) => (
            <Box key={row.aa} sx={{ display: 'grid', gridTemplateColumns: '1fr 0.7fr 0.8fr' }}>
              <Typography sx={tableCell}>
                {(language === 'zh' ? ZH_AA_NAMES[row.aa] ?? row.name : row.name)}{' '}
                <Box component="span" sx={{ color: tokens.text.secondary }}>{row.aa}</Box>
              </Typography>
              <Typography sx={tableCell}>{row.count}</Typography>
              <Typography sx={tableCell}>{row.percent.toFixed(1)}%</Typography>
            </Box>
          ))}
        </Box>

        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.5 }}>
          {gpT('gp.peptide.charge', '净电荷', 'Net charge')}
        </Typography>
        <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 1.5, overflow: 'hidden' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', bgcolor: tokens.bg.surfaceAlt }}>
            <Typography sx={{ ...tableCell, fontWeight: 700, color: tokens.text.secondary }}>pH</Typography>
            <Typography sx={{ ...tableCell, fontWeight: 700, color: tokens.text.secondary }}>
              {gpT('gp.peptide.chargeValue', '电荷', 'Charge')}
            </Typography>
          </Box>
          {analysis.netCharge.map((point) => (
            <Box key={point.pH} sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              <Typography sx={tableCell}>{point.pH.toFixed(1)}</Typography>
              <Typography sx={tableCell}>{point.charge.toFixed(2)}</Typography>
            </Box>
          ))}
        </Box>

        <Typography sx={{ fontSize: 10, color: tokens.text.secondary, mt: 1 }}>
          {gpT(
            'gp.peptide.note',
            '分子量不考虑后修饰，Cys 按完全还原计算；pI / 净电荷使用 Bjellqvist pKa。',
            'Molecular weight ignores post-translational modifications and assumes fully reduced Cys; pI / charge use Bjellqvist pKa values.',
          )}
        </Typography>
      </Box>
    </Dialog>
  );
}

export default PeptideAnalysisDialog;
