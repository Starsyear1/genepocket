/**
 * ORF 预测页：六框扫描结果列表。
 * 每行：ORF 名 / 区间 / 氨基酸数 / 框与方向；支持跳转序列与一键加注释。
 */
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { findOrfs, orfLabel } from '../../core/orfs';
import { formatBase, formatLength } from '../../core/format';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useOrfStore } from '../../store/orfStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';

const PRESET_STARTS = ['ATG', 'CTG', 'GTG', 'TTG', 'ATA', 'ATC', 'ATT'] as const;

/** ORF 配置持久化（用户点「确定（保存配置）」后记住） */
interface OrfConfig {
  startCodons: string[];
  minAa: string;
  forward: boolean;
  reverse: boolean;
  showInSequence: boolean;
}
const ORF_CONFIG_KEY = 'gp.orfConfig.v1';

function loadOrfConfig(): Partial<OrfConfig> {
  try {
    const raw = window.localStorage.getItem(ORF_CONFIG_KEY);
    if (raw === null) {
      return {};
    }
    const parsed = JSON.parse(raw) as Partial<OrfConfig>;
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveOrfConfig(config: OrfConfig): void {
  try {
    window.localStorage.setItem(ORF_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

/** ORF 预测页 */
export function OrfPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const doc = useDocStore((state) => state.current);
  const addFeature = useDocStore((state) => state.addFeature);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const back = useUiStore((state) => state.back);
  const showToast = useUiStore((state) => state.showToast);

  const initialConfig = useMemo(loadOrfConfig, []);
  const [startCodons, setStartCodons] = useState<string[]>(
    initialConfig.startCodons !== undefined && initialConfig.startCodons.length > 0
      ? initialConfig.startCodons
      : ['ATG'],
  );
  const [customCodon, setCustomCodon] = useState('');
  const [minAaText, setMinAaText] = useState(initialConfig.minAa ?? '50');
  const [forward, setForward] = useState(initialConfig.forward ?? true);
  const [reverse, setReverse] = useState(initialConfig.reverse ?? true);
  // 回到本页时沿用上次「是否在序列模块中显示」的选择（同一文档或已保存配置）
  const [showInSequence, setShowInSequence] = useState(() => {
    const state = useOrfStore.getState();
    if (state.docId === doc?.id) {
      return state.showInSequence;
    }
    return initialConfig.showInSequence ?? true;
  });
  const [annotated, setAnnotated] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<string | null>(null);

  const setOrfResult = useOrfStore((state) => state.setResult);
  const setOrfShowInSequence = useOrfStore((state) => state.setShowInSequence);

  const minAa = Math.max(1, Number.parseInt(minAaText, 10) || 50);

  // 换文档 → 旧 ORF 结果不能画到新序列上（同文档返回 ORF 页时保留）
  useEffect(() => {
    const state = useOrfStore.getState();
    if (state.docId !== null && state.docId !== doc?.id) {
      state.clear();
    }
  }, [doc?.id]);

  const orfs = useMemo(() => {
    if (doc === null || startCodons.length === 0 || (!forward && !reverse)) {
      return [];
    }
    return findOrfs(doc.sequence, {
      minAa,
      startCodons,
      forward,
      reverse,
      circular: doc.topology === 'circular',
    });
  }, [doc, minAa, startCodons, forward, reverse]);

  const toggleStart = (codon: string): void => {
    setStartCodons((prev) =>
      prev.includes(codon) ? prev.filter((item) => item !== codon) : [...prev, codon],
    );
  };

  const addCustom = (): void => {
    const codon = customCodon.trim().toUpperCase();
    if (!/^[ACGT]{3}$/.test(codon)) {
      showToast({ message: t('orf.codon.invalid', { codon: codon || '—' }) });
      return;
    }
    setStartCodons((prev) => (prev.includes(codon) ? prev : [...prev, codon]));
    setCustomCodon('');
  };

  const applyToSequence = (): void => {
    if (doc === null) {
      return;
    }
    setOrfResult(doc.id, orfs);
    setOrfShowInSequence(showInSequence);
    saveOrfConfig({ startCodons, minAa: minAaText, forward, reverse, showInSequence });
    showToast({
      message: showInSequence
        ? t('orf.applied', { n: orfs.length })
        : t('orf.appliedHidden', { n: orfs.length }),
    });
  };

  const resetConfig = (): void => {
    setStartCodons(['ATG']);
    setCustomCodon('');
    setMinAaText('50');
    setForward(true);
    setReverse(true);
    setShowInSequence(true);
  };

  const jumpTo = (start: number, end: number): void => {
    if (doc === null) {
      return;
    }
    setSelection({ start, end: Math.min(doc.seqLength, end) });
    setHighlight({ start, end: Math.min(doc.seqLength, end) }, 'feature');
    setTab('seq');
  };

  const annotate = (index: number, start: number, end: number, strand: -1 | 0 | 1): void => {
    if (doc === null) {
      return;
    }
    const name = orfLabel({ start, end, strand: strand === 1 ? 1 : -1, frame: 0, aaLength: 0, hasStop: true });
    addFeature({
      name,
      type: 'cds',
      start,
      end,
      strand,
      color: '#0EA5E9',
      colorSource: 'user',
      note: `ORF prediction: ${end - start} bp / ${Math.round((end - start) / 3 - 1)} aa`,
      qualifiers: {},
      fromFile: false,
    });
    setAnnotated((prev) => new Set(prev).add(`${index}`));
    showToast({ message: t('orf.added') });
  };

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
        <TopBar title={t('orf.title')} onBack={() => void back()} />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<Typography sx={{ fontSize: 40 }}>🧬</Typography>}
            title={t('orf.empty.title')}
            message={t('orf.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
      </Box>
    );
  }

  const detailOrf = orfs.find((o) => o.start.toString() === detail) ?? null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar title={t('orf.title')} subtitle={formatLength(doc.seqLength)} onBack={() => void back()} />
      {/* ORF 配置 */}
      <Box
        sx={{
          mx: 1.5,
          mt: 1,
          p: 1.5,
          bgcolor: tokens.bg.surface,
          border: `1px solid ${tokens.border}`,
          borderRadius: '14px',
        }}
      >
        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.75 }}>
          {t('orf.startCodon')}
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.25, mb: 0.75 }}>
          {[...new Set([...PRESET_STARTS, ...startCodons])].map((codon) => (
            <Box
              key={codon}
              component="button"
              type="button"
              onClick={() => toggleStart(codon)}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 32,
                px: 0.75,
                border: 'none',
                bgcolor: 'transparent',
                cursor: 'pointer',
                fontFamily: 'var(--gp-font-mono)',
                fontSize: 13,
                color: tokens.text.primary,
              }}
            >
              <Checkbox
                size="small"
                checked={startCodons.includes(codon)}
                tabIndex={-1}
                sx={{ p: 0.4 }}
              />
              {codon}
            </Box>
          ))}
        </Box>
        <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center', mb: 1.25 }}>
          <TextField
            size="small"
            value={customCodon}
            onChange={(event) => setCustomCodon(event.target.value.toUpperCase())}
            placeholder={t('orf.customCodon')}
            inputProps={{ maxLength: 3, 'aria-label': t('orf.customCodon') }}
            sx={{ flex: 1, '& input': { fontFamily: 'var(--gp-font-mono)' } }}
          />
          <Button
            size="small"
            variant="outlined"
            onClick={addCustom}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            {t('orf.addCodon')}
          </Button>
        </Box>

        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.75 }}>
          {t('orf.minAa')}
        </Typography>
        <TextField
          size="small"
          type="number"
          value={minAaText}
          onChange={(event) => setMinAaText(event.target.value)}
          inputProps={{ min: 1, max: 100000, 'aria-label': t('orf.minAa') }}
          sx={{ width: 160, mb: 1.25 }}
        />

        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.5 }}>
          {t('orf.strand')}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5, mb: 1 }}>
          {[
            { label: t('orf.forward'), checked: forward, toggle: () => setForward((v) => !v) },
            { label: t('orf.reverse'), checked: reverse, toggle: () => setReverse((v) => !v) },
          ].map((item) => (
            <Box
              key={item.label}
              component="button"
              type="button"
              onClick={item.toggle}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.5,
                border: 'none',
                bgcolor: 'transparent',
                cursor: 'pointer',
                fontSize: 13,
                color: tokens.text.primary,
              }}
            >
              <Checkbox size="small" checked={item.checked} tabIndex={-1} sx={{ p: 0.4 }} />
              {item.label}
            </Box>
          ))}
        </Box>

        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            mb: 1.25,
          }}
        >
          <Typography sx={{ fontSize: 13 }}>{t('orf.showInSequence')}</Typography>
          <Switch
            size="small"
            checked={showInSequence}
            onChange={(event) => setShowInSequence(event.target.checked)}
            inputProps={{ 'aria-label': t('orf.showInSequence') }}
          />
        </Box>

        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button
            variant="contained"
            fullWidth
            disabled={startCodons.length === 0 || (!forward && !reverse)}
            onClick={applyToSequence}
            sx={{ minHeight: 44 }}
          >
            {t('orf.confirm')}
          </Button>
          <Button
            variant="outlined"
            onClick={resetConfig}
            sx={{ minHeight: 44, minWidth: 88 }}
          >
            {t('orf.reset')}
          </Button>
        </Box>
      </Box>

      <Typography sx={{ px: 2, py: 1, fontSize: 12, color: tokens.text.secondary }}>
        {t('orf.count', { n: orfs.length })}
      </Typography>

      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', px: 2, pb: 2 }}>
        {orfs.length === 0 ? (
          <Typography sx={{ fontSize: 13, color: tokens.text.secondary, py: 3, textAlign: 'center' }}>
            {t('orf.none')}
          </Typography>
        ) : (
          orfs.map((orf, index) => {
            const name = orfLabel(orf);
            const done = annotated.has(`${index}`);
            return (
              <ButtonBase
                key={`${orf.start}-${orf.strand}`}
                onClick={() => setDetail(`${orf.start}`)}
                sx={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  bgcolor: tokens.bg.surface,
                  border: `1px solid ${tokens.border}`,
                  borderRadius: '12px',
                  p: 1.5,
                  mb: 1,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: 14, fontWeight: 600, color: tokens.text.primary, flex: '1 1 auto' }}>
                    {name}
                  </Typography>
                  <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)', color: tokens.text.secondary }}>
                    {orf.strand === 1 ? '+' : '−'}{orf.frame + 1} {gpT('gp.orf.frame', '框', 'frame')}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
                  <Typography sx={{ fontSize: 12.5, fontFamily: 'var(--gp-font-mono)', color: tokens.text.secondary, flex: '1 1 auto' }}>
                    {formatBase(orf.start, doc.seqLength)}–{formatBase(Math.max(0, orf.end - 1), doc.seqLength)}
                  </Typography>
                  <Typography sx={{ fontSize: 12.5, color: tokens.text.primary }}>
                    {t('orf.aa', { n: orf.aaLength })}
                  </Typography>
                  {!orf.hasStop && (
                    <Typography sx={{ fontSize: 11, color: tokens.warning }}>
                      {t('orf.partial')}
                    </Typography>
                  )}
                  {orf.end > doc.seqLength && (
                    <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                      {t('orf.wrapped')}
                    </Typography>
                  )}
                </Box>
              </ButtonBase>
            );
          })
        )}
      </Box>

      <BottomSheet open={detailOrf !== null} onClose={() => setDetail(null)} title={detailOrf === null ? '' : orfLabel(detailOrf)}>
        {detailOrf !== null && (
          <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
              {[
                `${t('orf.range')}: ${formatBase(detailOrf.start, doc.seqLength)}–${formatBase(Math.max(0, detailOrf.end - 1), doc.seqLength)}`,
                `${t('orf.aa', { n: detailOrf.aaLength })}`,
                `${t('orf.bp', { n: detailOrf.end - detailOrf.start })}`,
                `${t('orf.frame')}: ${detailOrf.strand === 1 ? '+' : '−'}{${detailOrf.frame + 1}}`,
                detailOrf.hasStop ? t('orf.complete') : t('orf.partial'),
                ...(detailOrf.end > doc.seqLength ? [t('orf.wrapped')] : []),
              ].map((chip) => (
                <Box
                  key={chip}
                  sx={{
                    px: 1.25,
                    py: 0.5,
                    borderRadius: '999px',
                    bgcolor: tokens.bg.surfaceAlt,
                    fontSize: 12.5,
                    color: tokens.text.primary,
                    fontFamily: 'var(--gp-font-mono)',
                  }}
                >
                  {chip.replace('{', '').replace('}', '')}
                </Box>
              ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
              <Button
                fullWidth
                variant="outlined"
                startIcon={<ArrowForwardIcon />}
                onClick={() => {
                  jumpTo(detailOrf.start, detailOrf.end);
                  setDetail(null);
                }}
                sx={{ minHeight: 44 }}
              >
                {t('orf.jump')}
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => {
                  annotate(orfs.indexOf(detailOrf), detailOrf.start, detailOrf.end, detailOrf.strand);
                  setDetail(null);
                }}
                sx={{ minHeight: 44 }}
              >
                {t('orf.annotate')}
              </Button>
            </Box>
          </Box>
        )}
      </BottomSheet>
    </Box>
  );
}

export default OrfPage;
