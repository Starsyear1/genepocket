/**
 * 酶切反应表 / 已保存的酶切记录。
 *
 * - 长按酶列表中的某个酶，或在「管理」里多选后查看，都会打开 `EnzymeDigestSheet`；
 * - 片段由 `core/digest` 纯算术计算（不重扫序列）；
 * - 每行右侧箭头 → 跳到序列页框选该片段，并强制显示 / 加粗参与反应的酶；
 * - 「保存记录」写入当前序列文档，记录弹层可随时打开或删除。
 */
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ScienceIcon from '@mui/icons-material/Science';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { analyzeDigest } from '../../core/digestCompat';
import { digestFragments, type DigestFragment } from '../../core/digest';
import { formatBase, groupThousands } from '../../core/format';
import { getEnzyme } from '../../data/enzymes';
import { gpT } from '../../i18n/gp';
import { t } from '../../i18n';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { EnzymeSite, Range, SavedDigest, SequenceDoc } from '../../types';
import BottomSheet from '../components/BottomSheet';
import GelSimulationDialog, { type GelLaneInput } from './GelSimulationDialog';

export interface EnzymeDigestSheetProps {
  open: boolean;
  /** 参与反应的酶名（1 个 = 单酶；多个 = 组合酶切） */
  enzymeNames: readonly string[];
  doc: SequenceDoc;
  /** 已计算的位点集合（analysisStore.sitesByEnzyme） */
  sitesByEnzyme: Record<string, EnzymeSite[]>;
  /** 当前酶组合是否已保存过 */
  saved: boolean;
  onClose: () => void;
  onSave: () => void;
  /** 跳到序列页：框选片段 + 强制显示 / 加粗边界切酶 */
  onJump: (range: Range, names: readonly string[]) => void;
}

interface CellProps {
  children: React.ReactNode;
  align?: 'left' | 'right';
  bold?: boolean;
}

function Cell(props: CellProps): JSX.Element {
  return (
    <Box
      component="td"
      sx={{
        px: 1,
        py: 0.75,
        fontSize: 11.5,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
        textAlign: props.align ?? 'left',
        color: props.bold === true ? 'text.primary' : 'text.secondary',
        fontWeight: props.bold === true ? 700 : 400,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {props.children}
    </Box>
  );
}

/** 突出端文案：5' / 3' / 平端；无切酶显示「—」 */
function overhangText(value: number, hasCutter: boolean): string {
  if (!hasCutter) {
    return '—';
  }
  if (value === 0) {
    return t('enzyme.digestBlunt');
  }
  return value < 0 ? "5'" : "3'";
}

function cutterText(names: readonly string[]): string {
  return names.length === 0 ? '—' : names.join(' / ');
}

/** 片段终点显示（环状跨原点时取模，转成 1-based 显示） */
function endDisplay(fragment: DigestFragment, seqLength: number): string {
  const lastBase = ((fragment.end - 1) % seqLength + seqLength) % seqLength;
  return formatBase(lastBase, seqLength);
}

/** 酶切反应表 */
export function EnzymeDigestSheet(props: EnzymeDigestSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const seqLength = props.doc.seqLength;
  const language = useUiStore((state) => state.language);
  const [confirmed, setConfirmed] = useState(false);
  const [gelOpen, setGelOpen] = useState(false);

  const enzymeKey = props.enzymeNames.join('|');
  const compat = useMemo(() => analyzeDigest(props.enzymeNames), [enzymeKey]);

  // 换酶组合后重新要求确认
  useEffect(() => {
    setConfirmed(false);
  }, [enzymeKey]);

  const fragments = useMemo<DigestFragment[]>(() => {
    const inputs = props.enzymeNames
      .map((name) => {
        const enzyme = getEnzyme(name);
        if (enzyme === undefined) {
          return null;
        }
        const sites = props.sitesByEnzyme[enzyme.name] ?? [];
        return { name: enzyme.name, overhang: enzyme.overhang, sites };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    return digestFragments(inputs, seqLength, props.doc.topology);
  }, [props.enzymeNames, props.sitesByEnzyme, props.doc.topology, seqLength]);

  /** 电泳模拟：只画当前反应（多酶时仅组合泳道，不再逐酶显示单酶切） */
  const gelLanes = useMemo<GelLaneInput[]>(
    () => [{ label: props.enzymeNames.join(' + ') || 'Digest', fragments }],
    [props.enzymeNames, fragments],
  );

  /** 单酶切只关心片段，切点没有信息量，不显示这一列 */
  const singleEnzyme = props.enzymeNames.length <= 1;

  const headers = [
    t('enzyme.digestStart'),
    t('enzyme.digestEnd'),
    t('enzyme.digestLength'),
    ...(singleEnzyme ? [] : [t('enzyme.digestCutters')]),
  ];

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      actions={
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button fullWidth variant="outlined" onClick={props.onClose}>
            {t('common.close')}
          </Button>
          <Button
            fullWidth
            variant="contained"
            disabled={props.saved || (compat.needsConfirm && !confirmed)}
            onClick={props.onSave}
          >
            {props.saved ? t('enzyme.digestSaved') : t('enzyme.digestSave')}
          </Button>
        </Box>
      }
    >
      <Box sx={{ mb: 1, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{t('enzyme.digestTitle')}</Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {props.enzymeNames.join(' + ')} · {t('enzyme.digestFragmentCount', { n: fragments.length })}
          </Typography>
        </Box>
        <Tooltip title={gpT('gp.gel.open', '查看电泳模拟图', 'Open gel simulation')}>
          <span>
            <Button
              size="small"
              variant="outlined"
              aria-label={gpT('gp.gel.open', '查看电泳模拟图', 'Open gel simulation')}
              disabled={fragments.length === 0}
              startIcon={<ScienceIcon fontSize="small" />}
              onClick={() => setGelOpen(true)}
              sx={{ mt: -0.25, minHeight: 32, fontSize: 11, whiteSpace: 'nowrap' }}
            >
              {gpT('gp.gel.button', '电泳', 'Gel')}
            </Button>
          </span>
        </Tooltip>
      </Box>

      {compat.messages.length > 0 && (
        <Box
          sx={{
            mb: 1.25,
            p: 1.25,
            borderRadius: '10px',
            border: `1px solid ${compat.needsConfirm ? tokens.warning : tokens.border}`,
            bgcolor: tokens.bg.surfaceAlt,
          }}
        >
          <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.5 }}>
            {gpT('gp.digest.compatTitle', '同管兼容性', 'One-tube compatibility')}
          </Typography>
          {compat.messages.map((message, index) => (
            <Typography
              key={`${message.tone}-${index}`}
              sx={{
                fontSize: 11.5,
                lineHeight: 1.5,
                color:
                  message.tone === 'warn'
                    ? tokens.warning
                    : message.tone === 'ok'
                      ? tokens.primary
                      : tokens.text.secondary,
                mb: 0.35,
              }}
            >
              {language === 'zh' ? message.zh : message.en}
            </Typography>
          ))}
          {compat.needsConfirm && (
            <FormControlLabel
              sx={{ mt: 0.5, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: 11.5 } }}
              control={
                <Checkbox
                  size="small"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                  sx={{ py: 0.25, px: 0.5 }}
                />
              }
              label={gpT(
                'gp.digest.confirm',
                '我已了解上述风险，仍要保存该反应',
                'I understand the risks and still want to save this reaction',
              )}
            />
          )}
        </Box>
      )}

      <Box sx={{ overflowX: 'auto', border: `1px solid ${tokens.border}`, borderRadius: '10px' }}>
        <Box
          component="table"
          sx={{
            borderCollapse: 'collapse',
            width: '100%',
            // 双酶把左/右切酶合并成一列，窄屏不用横向滚动，表头也不会被切掉
            tableLayout: 'auto',
          }}
        >
          <Box component="thead">
            <Box component="tr" sx={{ bgcolor: tokens.bg.surfaceAlt }}>
              {headers.map((header) => (
                <Box
                  key={header}
                  component="th"
                  scope="col"
                  sx={{
                    px: 1,
                    py: 0.85,
                    textAlign: 'left',
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: tokens.text.secondary,
                    whiteSpace: 'nowrap',
                    borderBottom: `1px solid ${tokens.border}`,
                  }}
                >
                  {header}
                </Box>
              ))}
              <Box component="th" scope="col" sx={{ width: 36 }} aria-label={t('enzyme.digestJump')} />
            </Box>
          </Box>
          <Box component="tbody">
            {fragments.map((fragment, index) => {
              const boundary = Array.from(new Set([...fragment.leftCutters, ...fragment.rightCutters]));
              const jumpNames = boundary.length > 0 ? boundary : props.enzymeNames;
              return (
                <Box
                  key={`${fragment.start}-${fragment.end}-${index}`}
                  component="tr"
                  sx={{
                    borderBottom:
                      index === fragments.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                    '&:active': { bgcolor: tokens.bg.surfaceAlt },
                  }}
                >
                  <Cell bold>{formatBase(fragment.start, seqLength)}</Cell>
                  <Cell bold>{endDisplay(fragment, seqLength)}</Cell>
                  <Cell bold>{groupThousands(fragment.length)}</Cell>
                  {!singleEnzyme && (
                    <Cell>
                      <Box component="span" sx={{ color: tokens.enzymeMark, fontWeight: 600 }}>
                        {cutterText(fragment.leftCutters)}
                        {fragment.leftCutters.length > 0
                          ? ` ${overhangText(fragment.leftOverhang, true)}`
                          : ''}
                        {' → '}
                        {cutterText(fragment.rightCutters)}
                        {fragment.rightCutters.length > 0
                          ? ` ${overhangText(fragment.rightOverhang, true)}`
                          : ''}
                      </Box>
                    </Cell>
                  )}
                  <Box component="td" sx={{ px: 0.25, textAlign: 'center' }}>
                    <IconButton
                      size="small"
                      aria-label={t('enzyme.digestJump')}
                      onClick={() => props.onJump({ start: fragment.start, end: fragment.end }, jumpNames)}
                    >
                      <ChevronRightIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>
      <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 1 }}>
        {t('enzyme.digestJumpHint')}
      </Typography>
      <GelSimulationDialog
        open={gelOpen}
        onClose={() => setGelOpen(false)}
        enzymeLabel={props.enzymeNames.join(' + ')}
        lanes={gelLanes}
      />
    </BottomSheet>
  );
}

export interface EnzymeDigestRecordsSheetProps {
  open: boolean;
  digests: readonly SavedDigest[];
  doc: SequenceDoc;
  /** 已计算的位点集合（analysisStore.sitesByEnzyme） */
  sitesByEnzyme: Record<string, EnzymeSite[]>;
  onClose: () => void;
  onOpen: (digest: SavedDigest) => void;
  onDelete: (digest: SavedDigest) => void;
}

/** 把一组合酶名换算成一条电泳泳道 */
function digestLane(
  names: readonly string[],
  sitesByEnzyme: Record<string, EnzymeSite[]>,
  seqLength: number,
  topology: SequenceDoc['topology'],
): GelLaneInput | null {
  const inputs = names
    .map((name) => {
      const enzyme = getEnzyme(name);
      if (enzyme === undefined) {
        return null;
      }
      return {
        name: enzyme.name,
        overhang: enzyme.overhang,
        sites: sitesByEnzyme[enzyme.name] ?? [],
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  if (inputs.length === 0) {
    return null;
  }
  return { label: names.join(' + '), fragments: digestFragments(inputs, seqLength, topology) };
}

/** 已保存的酶切反应记录 */
export function EnzymeDigestRecordsSheet(props: EnzymeDigestRecordsSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [gel, setGel] = useState<{ label: string; lanes: GelLaneInput[] } | null>(null);

  const openGel = (digest: SavedDigest): void => {
    const lane = digestLane(digest.enzymes, props.sitesByEnzyme, props.doc.seqLength, props.doc.topology);
    if (lane !== null) {
      setGel({ label: digest.enzymes.join(' + '), lanes: [lane] });
    }
  };

  /** 把全部已保存记录合并到同一张电泳图（每条记录一条泳道） */
  const openMergedGel = (): void => {
    const lanes = props.digests
      .map((digest) => digestLane(digest.enzymes, props.sitesByEnzyme, props.doc.seqLength, props.doc.topology))
      .filter((lane): lane is GelLaneInput => lane !== null);
    if (lanes.length > 0) {
      setGel({
        label: gpT('gp.gel.records', '已保存的酶切记录', 'Saved digest records'),
        lanes,
      });
    }
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      actions={
        <Button fullWidth variant="outlined" onClick={props.onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <Box sx={{ mb: 1, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{t('enzyme.records')}</Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {t('enzyme.recordsHint')}
          </Typography>
        </Box>
        <Tooltip title={gpT('gp.gel.mergeRecords', '把已保存记录合并成一张电泳图', 'Merge saved records into one gel')}>
          <span>
            <Button
              size="small"
              variant="outlined"
              aria-label={gpT('gp.gel.mergeRecords', '把已保存记录合并成一张电泳图', 'Merge saved records into one gel')}
              disabled={props.digests.length === 0}
              startIcon={<ScienceIcon fontSize="small" />}
              onClick={openMergedGel}
              sx={{ mt: -0.25, minHeight: 32, fontSize: 11, whiteSpace: 'nowrap' }}
            >
              {gpT('gp.gel.button', '电泳', 'Gel')}
            </Button>
          </span>
        </Tooltip>
      </Box>
      {props.digests.length === 0 ? (
        <Typography sx={{ py: 4, textAlign: 'center', fontSize: 13, color: tokens.text.secondary }}>
          {t('enzyme.recordsEmpty')}
        </Typography>
      ) : (
        <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
          {props.digests.map((digest, index) => (
            <Box
              key={digest.id}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                borderBottom: index === props.digests.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              }}
            >
              <ButtonBase
                onClick={() => props.onOpen(digest)}
                sx={{
                  flex: '1 1 auto',
                  minWidth: 0,
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  px: 1.25,
                  py: 1,
                  borderRadius: '8px',
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    noWrap
                    sx={{ fontSize: 13.5, fontWeight: 600, color: tokens.text.primary }}
                  >
                    {digest.enzymes.join(' + ')}
                  </Typography>
                  <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                    {new Date(digest.createdAt).toLocaleString()}
                  </Typography>
                </Box>
              </ButtonBase>
              <Tooltip title={gpT('gp.gel.open', '查看电泳模拟图', 'Open gel simulation')}>
                <IconButton
                  size="small"
                  aria-label={gpT('gp.gel.open', '查看电泳模拟图', 'Open gel simulation')}
                  onClick={() => openGel(digest)}
                >
                  <ScienceIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <IconButton
                size="small"
                aria-label={t('enzyme.recordsDelete')}
                onClick={() => props.onDelete(digest)}
                sx={{ mr: 0.75 }}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}
      <GelSimulationDialog
        open={gel !== null}
        onClose={() => setGel(null)}
        enzymeLabel={gel?.label ?? ''}
        lanes={gel?.lanes ?? []}
      />
    </BottomSheet>
  );
}

export default EnzymeDigestSheet;
