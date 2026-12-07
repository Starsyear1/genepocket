/**
 * 编辑类浮层：primerEditor（手动设计再评估）/ featureEditor / replace / goto。
 * 逻辑复用现有 PrimerEditorSheet / FeatureEditor / EditDialog / GotoDialog 的交互，
 * 但容器与取色改用 浮层契约（gpPalette + gpT）。
 */
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import type { CSSObject } from '@mui/material/styles';
import ButtonBase from '@mui/material/ButtonBase';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import {
  fromDisplayBase,
  normalizeRange,
  sliceRange,
  splitRange,
  toDisplayBase,
} from '../../../core/coords';
import { applyInsert } from '../../../core/edits';
import { formatBase, formatRange } from '../../../core/format';
import { translate } from '../../../core/geneticCode';
import { applyEditCase, reverseComplement, sanitizeSequence } from '../../../core/seq';
import { calculateTm } from '../../../core/tm';
import { gpT } from '../../../i18n/gp';
import { FEATURE_TYPES, PALETTE_COLORS, normalizeColor, randomPaletteColor } from '../../../io/colorMap';
import { useDocStore } from '../../../store/docStore';
import { usePrimerLibraryStore } from '../../../store/primerLibraryStore';
import { useUiStore } from '../../../store/uiStore';
import type { Feature, FeatureType, Range, Strand, Topology } from '../../../types';
import {
  closeOverlay,
  jumpToBase,
  makeFeature,
  notify,
  replaceRange,
  resolveRange,
} from './actions';
import {
  GpGhostButton,
  GpPrimaryButton,
  GpSegmented,
  GpSwitchRow,
  OverlayFrame,
  useGpPalette,
} from './ui';

// ---------------------------------------------------------------------------
// primerEditor：手动设计 → 实时评估（长度 / Tm / GC）→ 写入注释
// ---------------------------------------------------------------------------

const ACGT_CLEAN = /[^ACGT]/g;

export interface PrimerEditorOverlayProps {
  range?: Range | null;
  /** 已有引物 id：传入则载入该引物进入编辑模式（保存写回），否则新建 */
  primerId?: string | null;
}

/** 引物位置草稿（1-based 闭区间）→ 0-based 半开区间；无效返回 null */
function parsePrimerDraft(
  start1Text: string,
  end1Text: string,
  len: number,
  topo: Topology,
): Range | null {
  const s1 = Number.parseInt(start1Text.replace(/[^0-9]/g, ''), 10);
  const e1 = Number.parseInt(end1Text.replace(/[^0-9]/g, ''), 10);
  if (!Number.isFinite(s1) || !Number.isFinite(e1) || s1 < 1 || e1 < 1 || len <= 0) {
    return null;
  }
  const start0 = fromDisplayBase(s1, len);
  const end0 = Math.min(len, e1);
  const norm = normalizeRange(start0, end0, len, topo);
  if (norm.end <= norm.start) {
    return null;
  }
  return norm;
}

/** 手动设计并评估引物 / 编辑已有引物 */
export function PrimerEditorOverlay(props: PrimerEditorOverlayProps): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const addPrimers = useDocStore((s) => s.addPrimers);
  const libraryEntries = usePrimerLibraryStore((state) => state.entries);
  const [useLibrary, setUseLibrary] = useState(false);
  const range = props.range ?? resolveRange();
  const len = doc?.seqLength ?? 0;
  const topo: Topology = doc?.topology ?? 'linear';

  // 编辑模式：按 primerId 载入已有引物；找不到则退回新建
  const editing = useMemo(() => {
    if (props.primerId == null || doc === null) {
      return null;
    }
    return doc.primers.find((primer) => primer.id === props.primerId) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.primerId]);
  const isEdit = editing !== null;

  const selectionSeq = useMemo(() => {
    if (doc === null || range === null) {
      return '';
    }
    return sliceRange(doc.sequence, range, doc.topology);
  }, [doc, range]);

  const [strand, setStrand] = useState<1 | -1>(() => (editing?.strand === -1 ? -1 : 1));
  const [name, setName] = useState(() => editing?.name ?? '');
  const [seq, setSeq] = useState(() => editing?.sequence ?? '');
  /** 引物颜色：默认随机取色板一色，可手动改 */
  const [color, setColor] = useState<string>(() => editing?.color || randomPaletteColor());
  const [hexText, setHexText] = useState<string>(color);
  /** 位置草稿（1-based 闭区间；仅编辑模式可改） */
  const [start1, setStart1] = useState(() =>
    editing !== null ? String(toDisplayBase(editing.bindStart, len)) : '',
  );
  const [end1, setEnd1] = useState(() =>
    editing !== null
      ? String(toDisplayBase(Math.max(editing.bindStart, editing.bindEnd - 1), len))
      : '',
  );

  useEffect(() => {
    if (isEdit) {
      return;
    }
    setSeq(selectionSeq.length >= 12 ? selectionSeq : '');
    setName('');
  }, [selectionSeq, isEdit]);

  const clean = seq.toUpperCase().replace(ACGT_CLEAN, '');
  /** 与引物库完全相同的序列 */
  const libraryMatch = useMemo(
    () => (clean.length >= 12 ? libraryEntries.find((entry) => entry.sequence === clean) : undefined),
    [clean, libraryEntries],
  );
  useEffect(() => {
    if (libraryMatch !== undefined) {
      setUseLibrary(true);
      setName((current) => (current.trim() === '' ? libraryMatch.name : current));
    } else {
      setUseLibrary(false);
    }
  }, [libraryMatch]);
  const stats = useMemo(() => {
    if (clean.length < 8) {
      return null;
    }
    const gcCount = (clean.match(/[GC]/g) ?? []).length;
    return {
      len: clean.length,
      gc: Math.round((1000 * gcCount) / clean.length) / 10,
      tm: calculateTm(clean),
    };
  }, [clean]);

  const nameAuto = name.trim().length > 0
    ? name.trim()
    : isEdit && editing !== null
      ? editing.name
      : `${strand === 1 ? 'F' : 'R'}-primer-${(range?.start ?? doc?.seqLength ?? 0) + 1}`;
  const bind: Range = range ?? {
    start: Math.max(0, (doc?.seqLength ?? 0) - clean.length),
    end: doc?.seqLength ?? 0,
  };
  const parsedEditRange = isEdit ? parsePrimerDraft(start1, end1, len, topo) : null;

  const save = (): void => {
    if (doc === null || clean.length < 12) {
      notify(gpT('gp.primer.tooShort', '引物序列至少 12 bp', 'Primer must be at least 12 bp'));
      return;
    }
    const chosenName =
      useLibrary && libraryMatch !== undefined ? libraryMatch.name : nameAuto;
    if (
      !(useLibrary && libraryMatch !== undefined) &&
      libraryEntries.some(
        (entry) => entry.name.toLowerCase() === chosenName.trim().toLowerCase(),
      )
    ) {
      notify(
        gpT(
          'gp.primer.nameTaken',
          '该名称已在引物库中，请改名或直接使用引物库条目',
          'This name is already in the primer library. Rename it or use the library entry.',
        ),
      );
      return;
    }
    const libraryId = useLibrary && libraryMatch !== undefined ? libraryMatch.id : undefined;
    if (isEdit && editing !== null) {
      if (parsedEditRange === null) {
        notify(
          gpT(
            'gp.primer.invalidRange',
            '请输入有效位置（1-based，起点不得大于终点）',
            'Enter a valid 1-based range (start must not exceed end)',
          ),
        );
        return;
      }
      useDocStore.getState().updatePrimer(editing.id, {
        name: chosenName,
        bindStart: parsedEditRange.start,
        bindEnd: parsedEditRange.end,
        strand,
        color,
        tm: stats?.tm ?? editing.tm,
        libraryId,
      });
      notify(gpT('gp.primer.saved', '已保存引物', 'Primer saved'));
      closeOverlay();
      return;
    }
    addPrimers([
      {
        name: chosenName,
        sequence: clean,
        bindStart: bind.start,
        bindEnd: bind.end,
        strand,
        tm: stats?.tm ?? null,
        color,
        libraryId,
      },
    ]);
    notify(gpT('gp.primer.added', '已写入引物', 'Primer added'));
    closeOverlay();
  };

  // 通用引物只读：名称与序列只能在设置 → 通用引物库中修改
  if (editing?.universal !== undefined) {
    return (
      <OverlayFrame
        kind="drawer"
        onClose={closeOverlay}
        title={gpT('gp.uniLib.detailTitle', '通用引物', 'Universal primer')}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{editing.name}</Typography>
          <Typography sx={{ fontSize: 12, color: p.sub, lineHeight: 1.6 }}>
            {gpT(
              'gp.uniLib.readonlyHint',
              '通用引物只可以在「设置 → 通用引物库」中编辑。序列与名称修改后，会同步更新所有文件中的注释。',
              'Universal primers can only be edited in Settings → Universal primers. Changes sync to annotations in every file.',
            )}
          </Typography>
          <Typography
            sx={{
              fontFamily: 'var(--gp-font-mono, monospace)',
              fontSize: 12,
              color: p.text,
              wordBreak: 'break-all',
            }}
          >
            {editing.sequence}
          </Typography>
          <GpGhostButton onClick={closeOverlay}>
            {gpT('gp.common.close', '关闭', 'Close')}
          </GpGhostButton>
        </Box>
      </OverlayFrame>
    );
  }

  const metric = (label: string, value: string, tone?: string): JSX.Element => (
    <Box sx={{ flex: 1, bgcolor: p.canvas, border: `1px solid ${p.border}`, borderRadius: '10px', py: 1, textAlign: 'center' }}>
      <Typography sx={{ fontSize: 11, color: p.sub }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color: tone ?? p.text, fontFamily: 'var(--gp-font-mono, monospace)' }}>
        {value}
      </Typography>
    </Box>
  );

  return (
    <OverlayFrame
      kind="drawer"
      onClose={closeOverlay}
      title={
        isEdit
          ? gpT('gp.primer.editTitle', '编辑引物', 'Edit primer')
          : gpT('gp.primer.title', '设计引物', 'Design primer')
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: 13, color: p.sub, width: 60 }}>{gpT('gp.primer.direction', '方向', 'Direction')}</Typography>
          <GpSegmented<'f' | 'r'>
            options={[
              { value: 'f', label: gpT('gp.primer.forward', '正向', 'Forward') },
              { value: 'r', label: gpT('gp.primer.reverse', '反向', 'Reverse') },
            ]}
            value={strand === 1 ? 'f' : 'r'}
            onChange={(v) => setStrand(v === 'f' ? 1 : -1)}
          />
        </Box>

        <TextField
          size="small"
          fullWidth
          label={gpT('gp.primer.name', '名称', 'Name')}
          placeholder={nameAuto}
          value={name}
          disabled={useLibrary && libraryMatch !== undefined}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          multiline
          minRows={3}
          fullWidth
          disabled={isEdit}
          label={gpT('gp.primer.sequence', '序列 (5′→3′)', 'Sequence (5′→3′)')}
          placeholder={strand === 1 ? 'ATG…' : reverseComplement(selectionSeq || 'ATG…')}
          value={seq}
          onChange={(e) => setSeq(e.target.value)}
          inputProps={{ 'aria-label': gpT('gp.primer.sequence', '序列', 'Sequence') }}
          sx={{ '& textarea': { fontFamily: 'var(--gp-font-mono, monospace)', letterSpacing: '1px' } }}
        />

        <Box sx={{ display: 'flex', gap: 1 }}>
          {metric(gpT('gp.primer.len', '长度', 'Length'), clean.length >= 8 ? `${clean.length} bp` : '—')}
          {metric(gpT('gp.primer.tm', 'Tm', 'Tm'), stats?.tm != null ? `${stats.tm} ℃` : '—', stats != null && stats.tm != null && stats.tm >= 55 && stats.tm <= 65 ? p.greenBar : p.orangeBar)}
          {metric(gpT('gp.primer.gc', 'GC', 'GC'), stats !== null ? `${stats.gc}%` : '—')}
        </Box>

        {libraryMatch !== undefined && (
          <GpSwitchRow
            label={gpT(
              'gp.primer.useLibrary',
              `使用引物库中的引物「${libraryMatch.name}」`,
              `Use “${libraryMatch.name}” from the primer library`,
            )}
            checked={useLibrary}
            onChange={setUseLibrary}
            hint={gpT(
              'gp.primer.nameTakenHint',
              '不选择时不能使用与引物库相同的名称。',
              'If disabled, the name must differ from every primer-library entry.',
            )}
          />
        )}

        {/* 颜色：与标注一致（15 色板 + 当前色 + hex） */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Typography sx={{ fontSize: 13, color: p.sub, width: 60, pt: 1 }}>
            {gpT('gp.feature.color', '颜色', 'Color')}
          </Typography>
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
              {PALETTE_COLORS.slice(0, 8).map((sw) => (
                <Swatch key={sw} color={sw} selected={color.toUpperCase() === sw} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center', flexWrap: 'wrap' }}>
              {PALETTE_COLORS.slice(8).map((sw) => (
                <Swatch key={sw} color={sw} selected={color.toUpperCase() === sw} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              ))}
              <Swatch color={color} selected={false} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              <TextField
                size="small"
                label="hex"
                placeholder="#808080"
                value={hexText}
                onChange={(e) => {
                  const text = e.target.value;
                  setHexText(text);
                  const normalized = normalizeColor(text);
                  if (normalized !== null) {
                    setColor(normalized);
                  }
                }}
                sx={{ width: 88, '& input': { fontFamily: 'var(--gp-font-mono, monospace)' } }}
              />
            </Box>
          </Box>
        </Box>

        {isEdit ? (
          <>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <TextField
                size="small"
                fullWidth
                label={gpT('gp.primer.start', '起点 (1-based)', 'Start (1-based)')}
                value={start1}
                inputProps={{ inputMode: 'numeric', 'aria-label': gpT('gp.primer.start', '起点', 'Start') }}
                onChange={(e) => setStart1(e.target.value)}
              />
              <TextField
                size="small"
                fullWidth
                label={gpT('gp.primer.end', '终点 (1-based)', 'End (1-based)')}
                value={end1}
                inputProps={{ inputMode: 'numeric', 'aria-label': gpT('gp.primer.end', '终点', 'End') }}
                onChange={(e) => setEnd1(e.target.value)}
              />
            </Box>
            <Typography sx={{ fontSize: 11, color: p.sub }}>
              {gpT(
                'gp.primer.editHint',
                '可修改位置、链方向、名称与颜色；长度 / Tm / GC 由序列自动计算，不可修改。',
                'Position, direction, name and color are editable; length / Tm / GC are computed from the sequence.',
              )}
            </Typography>
          </>
        ) : (
          range !== null && (
            <Typography sx={{ fontSize: 11.5, color: p.sub }}>
              {gpT('gp.primer.bind', '结合区间', 'Binding range')}: {formatRange(range, doc?.seqLength ?? range.end, doc?.topology ?? 'linear')}
            </Typography>
          )
        )}

        <GpPrimaryButton onClick={save} disabled={clean.length < 12}>
          {isEdit
            ? gpT('gp.primer.save', '保存修改', 'Save changes')
            : gpT('gp.primer.add', '添加引物', 'Add primer')}
        </GpPrimaryButton>
        <Typography sx={{ fontSize: 11, color: p.sub }}>
          {isEdit
            ? gpT('gp.primer.editFooter', '保存后引物、序列页与图谱同步更新，可用撤销恢复。', 'The primer, sequence view and map update after saving; undo is available.')
            : gpT('gp.primer.hint', '手动输入序列后实时评估长度 / Tm / GC。', 'Length / Tm / GC are evaluated live as you type.')}
        </Typography>
      </Box>
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// featureEditor：添加 / 编辑标注（按设计稿实现）
// ---------------------------------------------------------------------------

/** 分段草稿：1-based 显示字符串 */
interface SegmentDraft {
  start1: string;
  end1: string;
}

/** 限定符草稿行 */
interface QualifierDraft {
  key: string;
  value: string;
}

export interface FeatureEditorOverlayProps {
  range?: Range | null;
  /** 已有特征 id：传入则载入该特征进入编辑模式（保存写回），否则新建 */
  featureId?: string | null;
}

/**
 * 分段草稿 → 0-based 半开区间。
 * 1-based 显示（含）→ 0-based [start, end)；环状跨原点（起始 > 结束）与
 * 线性首尾颠倒均交给 normalizeRange 兜底。
 */
function parseSegmentDraft(
  draft: SegmentDraft,
  len: number,
  topo: Topology,
): Range | null {
  const rawStart = Number.parseInt(draft.start1.replace(/[^0-9]/g, ''), 10);
  const rawEnd = Number.parseInt(draft.end1.replace(/[^0-9]/g, ''), 10);
  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawStart < 1 || rawEnd < 1) {
    return null;
  }
  const start0 = fromDisplayBase(rawStart, len);
  const end0 = Math.min(len, rawEnd);
  const norm = normalizeRange(start0, end0, len, topo);
  if (norm.end <= norm.start) {
    return null;
  }
  return norm;
}

/**
 * 取标注对应的编码序列（按链方向；多段按 GenBank join 顺序拼接）。
 * 负链：段顺序反转 + 每段取反向互补。
 */
function codingSequenceOf(
  seq: string,
  ranges: readonly Range[],
  topo: Topology,
  strand: Strand,
): string {
  if (strand === -1) {
    return ranges
      .slice()
      .reverse()
      .map((r) => reverseComplement(sliceRange(seq, r, topo)))
      .join('');
  }
  return ranges.map((r) => sliceRange(seq, r, topo)).join('');
}

/** 0-based 半开区间 → 分段草稿（1-based 显示） */
function segmentToDraft(r: Range, len: number): SegmentDraft {
  return {
    start1: String(toDisplayBase(r.start, len)),
    end1: String(toDisplayBase(Math.max(r.start, r.end - 1), len)),
  };
}

/** Feature.qualifiers → 可编辑行（数组型 qualifier 每个值一行） */
function qualifiersToRows(f: Feature): QualifierDraft[] {
  const rows: QualifierDraft[] = [];
  for (const [key, raw] of Object.entries(f.qualifiers)) {
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      rows.push({ key, value });
    }
  }
  return rows;
}

/** 添加标注 / 编辑标注 */
export function FeatureEditorOverlay(props: FeatureEditorOverlayProps): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const len = doc?.seqLength ?? 0;
  const topo: Topology = doc?.topology ?? 'linear';
  const range = props.range ?? resolveRange();

  // 编辑模式：按 featureId 载入已有特征；找不到则退回新建
  const editing = useMemo(() => {
    if (props.featureId == null || doc === null) {
      return null;
    }
    return doc.features.find((f) => f.id === props.featureId) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.featureId]);

  const isEdit = editing !== null;
  const defaultName = `Feature ${(doc?.features.length ?? 0) + 1}`;

  const [name, setName] = useState(() => editing?.name ?? defaultName);
  const [showTranslation, setShowTranslation] = useState(() => editing?.showTranslation ?? false);
  /** 仅当「显示氨基酸」勾选时可用：第一个密码子一律翻译为 M */
  const [startCodonAsMet, setStartCodonAsMet] = useState(() => editing?.startCodonAsMet ?? false);
  const [segments, setSegments] = useState<SegmentDraft[]>(() => {
    if (editing !== null) {
      if (editing.segments !== undefined && editing.segments.length > 0) {
        return editing.segments.map((seg) => segmentToDraft(seg, len));
      }
      return [segmentToDraft({ start: editing.start, end: editing.end }, len)];
    }
    const pieces = range !== null ? splitRange(range, len) : [];
    return pieces.length > 0
      ? pieces.map((piece) => segmentToDraft(piece, len))
      : [{ start1: '1', end1: '1' }];
  });
  const [type, setType] = useState<FeatureType>(() => editing?.type ?? 'misc');
  const [strandKey, setStrandKey] = useState<'1' | '0' | '-1'>(() =>
    editing !== null ? (String(editing.strand) as '1' | '0' | '-1') : '1',
  );
  const [color, setColor] = useState<string>(() => editing?.color ?? randomPaletteColor());
  const [hexText, setHexText] = useState<string>(color);
  const [qualRows] = useState<QualifierDraft[]>(() =>
    editing !== null ? qualifiersToRows(editing) : [],
  );
  const [hidden, setHidden] = useState<boolean>(() => editing?.hidden ?? false);

  const parsedSegments = useMemo(
    () => segments.map((seg) => parseSegmentDraft(seg, len, topo)),
    [segments, len, topo],
  );
  const segmentsValid = parsedSegments.every((r) => r !== null);
  const valid = doc !== null && name.trim().length > 0 && segmentsValid;

  /** 显示氨基酸：按当前区间 / 链方向实时翻译（长度非 3 倍数时提示，不生成） */
  const translationInfo = useMemo(() => {
    if (!showTranslation || doc === null) {
      return null;
    }
    const ranges = parsedSegments.filter((r): r is Range => r !== null);
    if (ranges.length === 0 || ranges.length !== parsedSegments.length) {
      return null;
    }
    const strand = Number(strandKey) as Strand;
    const coding = codingSequenceOf(doc.sequence, ranges, doc.topology, strand);
    const ok = coding.length > 0 && coding.length % 3 === 0;
    const raw = ok ? translate(coding) : '';
    // 第一个密码子一律翻译为 M（如 GTG / TTG 等非 ATG 起始）
    const aa = ok && startCodonAsMet && raw.length > 0 ? `M${raw.slice(1)}` : raw;
    return { length: coding.length, valid: ok, aa };
  }, [showTranslation, doc, parsedSegments, strandKey, startCodonAsMet]);

  const save = (): void => {
    if (!valid || doc === null) {
      notify(gpT('gp.feature.invalid', '请填写名称与有效区间', 'Enter a name and a valid range'));
      return;
    }
    const ranges: Range[] = parsedSegments.filter((r): r is Range => r !== null);
    const start = ranges[0].start;
    const end = Math.max(...ranges.map((r) => r.end));
    const segmentsValue = ranges.length > 1 ? ranges : undefined;

    // 勾选「显示氨基酸」：必须为 3 的倍数，否则报错且不保存
    if (showTranslation && (translationInfo === null || !translationInfo.valid)) {
      notify(
        gpT(
          'gp.feature.notMultipleOf3',
          `序列长度 ${translationInfo?.length ?? 0} bp 不是 3 的倍数，无法生成氨基酸序列`,
          `Length ${translationInfo?.length ?? 0} bp is not a multiple of 3; cannot generate translation`,
        ),
      );
      return;
    }

    // 限定符行 → Record（同 key 多值合并为 string[]）
    const qualifiers: Record<string, string | string[]> = {};
    for (const row of qualRows) {
      const key = row.key.trim();
      const value = row.value.trim();
      if (key.length === 0 || value.length === 0) {
        continue;
      }
      const existing = qualifiers[key];
      if (existing === undefined) {
        qualifiers[key] = value;
      } else if (Array.isArray(existing)) {
        existing.push(value);
      } else {
        qualifiers[key] = [existing, value];
      }
    }
    // 新建标注至少带 label；translation 由软件自动维护
    if (qualifiers.label === undefined) {
      qualifiers.label = name.trim();
    }
    if (showTranslation && translationInfo !== null && translationInfo.valid) {
      qualifiers.translation = translationInfo.aa;
    } else if (editing?.fromFile !== true) {
      delete qualifiers.translation;
    }

    const strand = Number(strandKey) as Strand;
    const base = makeFeature({ name: name.trim(), type, start, end, strand });
    const common = {
      ...base,
      color,
      qualifiers,
      segments: segmentsValue,
      hidden,
      showTranslation,
      startCodonAsMet: showTranslation && startCodonAsMet,
    };
    if (isEdit && editing !== null) {
      useDocStore.getState().updateFeature(editing.id, { ...common, colorSource: 'user' });
    } else {
      useDocStore.getState().addFeature(common);
    }
    notify(
      isEdit
        ? gpT('gp.feature.saved', '已保存标注', 'Feature saved')
        : gpT('gp.feature.added', '已添加标注', 'Feature added'),
    );
    closeOverlay();
  };

  const updateSegment = (index: number, patch: Partial<SegmentDraft>): void => {
    setSegments((prev) => prev.map((seg, i) => (i === index ? { ...seg, ...patch } : seg)));
  };

  const addSegment = (): void => {
    setSegments((prev) => [...prev, { start1: '1', end1: '1' }]);
  };

  const removeSegment = (index: number): void => {
    setSegments((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  /** 删除当前标注（二次确认，可撤销） */
  const confirmDelete = (): void => {
    if (editing === null) {
      return;
    }
    const target = editing;
    useUiStore.getState().openConfirm({
      title: gpT('gp.feature.deleteTitle', '删除标注', 'Delete feature'),
      body: gpT(
        'gp.feature.deleteBody',
        `删除「${target.name}」？删除后可用撤销恢复。`,
        `Delete “${target.name}”? You can undo this.`,
      ),
      confirmLabel: gpT('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        useDocStore.getState().deleteFeature(target.id);
        notify(gpT('gp.feature.deleted', '已删除标注', 'Feature deleted'));
        closeOverlay();
      },
    });
  };

  const fieldLabel = (text: string): JSX.Element => (
    <Typography sx={{ fontSize: 13, color: p.sub }}>{text}</Typography>
  );

  return (
    <OverlayFrame
      kind="full"
      onClose={closeOverlay}
      title={
        isEdit
          ? gpT('gp.feature.editTitle', '编辑标注', 'Edit feature')
          : gpT('gp.feature.title', '添加标注', 'Add feature')
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, maxWidth: 520, mx: 'auto', width: '100%' }}>
        {/* 1. 名称 */}
        <TextField
          size="small"
          fullWidth
          label={gpT('gp.feature.name', '名称', 'Name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        {/* 2. 显示氨基酸：开启后序列页对该特征渲染翻译行（非 CDS 特征也可） */}
        <Box sx={softRowSx(p.border)}>
          <GpSwitchRow
            label={gpT('gp.feature.showTranslation', '显示氨基酸', 'Show amino acids')}
            checked={showTranslation}
            onChange={setShowTranslation}
          />
          {showTranslation && (
            <GpSwitchRow
              label={gpT('gp.feature.startAsMet', '第一个密码子一律翻译为 M', 'Translate first codon as M')}
              checked={startCodonAsMet}
              onChange={setStartCodonAsMet}
            />
          )}
        </Box>

        {/* 3/4. 起始 / 结束 + 分段（多段 join，至少支持 2 段） */}
        {segments.map((seg, i) => (
          <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {segments.length > 1 && fieldLabel(gpT('gp.feature.segmentN', `分段 ${i + 1}`, `Part ${i + 1}`))}
            <TextField
              size="small"
              fullWidth
              label={gpT('gp.feature.start', '起始', 'Start')}
              value={seg.start1}
              inputProps={{ inputMode: 'numeric' }}
              onChange={(e) => updateSegment(i, { start1: e.target.value })}
            />
            <TextField
              size="small"
              fullWidth
              label={gpT('gp.feature.end', '结束', 'End')}
              value={seg.end1}
              inputProps={{ inputMode: 'numeric' }}
              onChange={(e) => updateSegment(i, { end1: e.target.value })}
            />
            {segments.length > 1 && (
              <ButtonBase
                aria-label={gpT('gp.feature.removeSegment', '删除分段', 'Remove segment')}
                onClick={() => removeSegment(i)}
                sx={{ flex: '0 0 32px', width: 32, height: 32, borderRadius: '8px', color: p.danger }}
              >
                <DeleteOutlineIcon sx={{ fontSize: 18 }} />
              </ButtonBase>
            )}
          </Box>
        ))}
        <ButtonBase
          onClick={addSegment}
          sx={{
            alignSelf: 'flex-start',
            minHeight: 34,
            px: 1.25,
            borderRadius: '9px',
            border: `1px solid ${p.border}`,
            color: p.blue,
            fontSize: 13,
            fontWeight: 600,
            gap: 0.75,
          }}
        >
          <AddIcon sx={{ fontSize: 16 }} />
          {gpT('gp.feature.addSegment', '+ 添加分段', '+ Add segment')}
        </ButtonBase>

        {/* 5. 类型 */}
        <TextField
          size="small"
          select
          fullWidth
          label={gpT('gp.feature.type', '类型', 'Type')}
          value={type}
          onChange={(e) => setType(e.target.value as FeatureType)}
        >
          {FEATURE_TYPES.map((ft) => (
            <MenuItem key={ft} value={ft}>{gpT(`gp.feat.${ft}`, ft, ft)}</MenuItem>
          ))}
        </TextField>

        {/* 6. 方向：→ 正向 / ← 反向 / — 无 */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: 13, color: p.sub, width: 60 }}>
            {gpT('gp.feature.strand', '方向', 'Direction')}
          </Typography>
          <GpSegmented<'1' | '-1' | '0'>
            options={[
              { value: '1', label: gpT('gp.feature.forward', '→ 正向', '→ Forward') },
              { value: '-1', label: gpT('gp.feature.reverse', '← 反向', '← Reverse') },
              { value: '0', label: gpT('gp.feature.none', '— 无', '— None') },
            ]}
            value={strandKey}
            onChange={setStrandKey}
          />
        </Box>

        {/* 7. 颜色：15 色块（8+7 两行）+ 当前色块 + hex 输入 */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Typography sx={{ fontSize: 13, color: p.sub, width: 60, pt: 1 }}>
            {gpT('gp.feature.color', '颜色', 'Color')}
          </Typography>
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
              {PALETTE_COLORS.slice(0, 8).map((sw) => (
                <Swatch key={sw} color={sw} selected={color.toUpperCase() === sw} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center', flexWrap: 'wrap' }}>
              {PALETTE_COLORS.slice(8).map((sw) => (
                <Swatch key={sw} color={sw} selected={color.toUpperCase() === sw} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              ))}
              {/* 第 16 块：当前色 */}
              <Swatch color={color} selected={false} palette={p} onPick={(c) => { setColor(c); setHexText(c); }} />
              <TextField
                size="small"
                label="hex"
                placeholder="#808080"
                value={hexText}
                onChange={(e) => {
                  const text = e.target.value;
                  setHexText(text);
                  const normalized = normalizeColor(text);
                  if (normalized !== null) {
                    setColor(normalized);
                  }
                }}
                sx={{ width: 88, '& input': { fontFamily: 'var(--gp-font-mono, monospace)' } }}
              />
            </Box>
          </Box>
        </Box>

        {/* 8. 限定符（只读）：已有 + 自动生成的 translation；不支持手动编辑 */}
        <Box>
          <Typography sx={{ fontSize: 13, color: p.sub, mb: 0.75 }}>
            {gpT('gp.feature.qualifiers', '限定符', 'Qualifiers')}
          </Typography>
          <Box sx={softRowSx(p.border, true)}>
            {qualRows.filter((row) => !(showTranslation && row.key.toLowerCase() === 'translation')).length === 0 &&
            !(showTranslation && translationInfo !== null) ? (
              <Typography sx={{ fontSize: 12.5, color: p.faint, textAlign: 'center', py: 1 }}>
                {gpT('gp.feature.noQualifiers', '无限定符', 'No qualifiers')}
              </Typography>
            ) : (
              qualRows
                .filter((row) => !(showTranslation && row.key.toLowerCase() === 'translation'))
                .map((row, i) => (
                  <Box key={`${row.key}-${i}`} sx={{ py: 0.25 }}>
                    <Typography sx={{ fontSize: 12.5, color: p.text, wordBreak: 'break-word' }}>
                      <Box component="span" sx={{ fontWeight: 700 }}>{row.key}</Box>
                      {`: ${row.value}`}
                    </Typography>
                  </Box>
                ))
            )}

            {/* 自动生成的 translation（实时预览） */}
            {showTranslation && translationInfo !== null && (
              <Box sx={{ py: 0.25 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: p.text }}>
                  translation
                </Typography>
                {translationInfo.valid ? (
                  <Typography
                    sx={{
                      fontSize: 11.5,
                      mt: 0.25,
                      fontFamily: 'var(--gp-font-mono, monospace)',
                      lineHeight: 1.5,
                      wordBreak: 'break-all',
                      maxHeight: 120,
                      overflowY: 'auto',
                      color: p.text,
                    }}
                  >
                    {translationInfo.aa}
                  </Typography>
                ) : (
                  <Typography sx={{ fontSize: 11.5, color: p.danger, mt: 0.25 }}>
                    {gpT(
                      'gp.feature.notMultipleOf3Short',
                      `长度 ${translationInfo.length} bp 不是 3 的倍数，请调整区间`,
                      `Length ${translationInfo.length} bp is not a multiple of 3`,
                    )}
                  </Typography>
                )}
              </Box>
            )}

            <Typography sx={{ fontSize: 10.5, color: p.faint, mt: 0.75 }}>
              {gpT(
                'gp.feature.qualReadonly',
                '限定符由软件自动维护，无需手动编辑。',
                'Qualifiers are maintained automatically.',
              )}
            </Typography>
          </Box>
        </Box>

        {/* 9. 在图谱和序列中显示：关 = 图谱与序列都不渲染该特征 */}
        <Box sx={softRowSx(p.border)}>
          <GpSwitchRow
            label={gpT('gp.feature.visible', '在图谱和序列中显示', 'Show in map and sequence')}
            checked={!hidden}
            onChange={(next) => setHidden(!next)}
          />
        </Box>

        {/* 10. 删除（仅编辑模式，二次确认） */}
        {isEdit && (
          <ButtonBase
            onClick={confirmDelete}
            sx={{
              width: '100%',
              minHeight: 42,
              borderRadius: '10px',
              border: `1px solid ${p.danger}`,
              color: p.danger,
              fontSize: 13.5,
              fontWeight: 700,
            }}
          >
            {gpT('gp.feature.delete', '删除标注', 'Delete feature')}
          </ButtonBase>
        )}

        {/* 11. 取消 / 添加（编辑模式为「保存」） */}
        <Box sx={{ display: 'flex', gap: 1, pb: 1 }}>
          <GpGhostButton onClick={closeOverlay}>
            {gpT('gp.common.cancel', '取消', 'Cancel')}
          </GpGhostButton>
          <Box sx={{ flex: 1 }}>
            <GpPrimaryButton onClick={save} disabled={!valid}>
              {isEdit ? gpT('gp.feature.save', '保存', 'Save') : gpT('gp.feature.add', '添加', 'Add')}
            </GpPrimaryButton>
          </Box>
        </Box>
      </Box>
    </OverlayFrame>
  );
}

/** 行容器灰底样式（复用浮层 palette） */
function softRowSx(border: string, padded = false): CSSObject {
  return {
    bgcolor: 'rgba(143, 148, 158, 0.06)',
    border: `1px solid ${border}`,
    borderRadius: '10px',
    px: padded ? 1.25 : 1,
    py: padded ? 1 : 0.25,
  };
}

interface SwatchProps {
  color: string;
  selected: boolean;
  palette: { border: string; text: string };
  onPick: (color: string) => void;
}

/** 圆角色块（选中描边） */
function Swatch(props: SwatchProps): JSX.Element {
  return (
    <ButtonBase
      aria-label={props.color}
      onClick={() => props.onPick(props.color)}
      sx={{
        width: 30,
        height: 30,
        borderRadius: '9px',
        bgcolor: props.color,
        border: props.selected ? `2px solid ${props.palette.text}` : `1px solid ${props.palette.border}`,
        flex: '0 0 30px',
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// replace：替换选区（悬浮锚定型）
// ---------------------------------------------------------------------------

export interface ReplaceOverlayProps {
  anchor?: { x: number; y: number } | null;
  range?: Range | null;
}

/** 替换选区 */
export function ReplaceOverlay(props: ReplaceOverlayProps): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const range = props.range ?? resolveRange();
  const [text, setText] = useState('');
  const clean = sanitizeSequence(text);

  const submit = (): void => {
    if (range === null || clean.length === 0) {
      return;
    }
    replaceRange(range, clean);
    closeOverlay();
  };

  return (
    <OverlayFrame kind="anchor" anchor={props.anchor} width={300} onClose={closeOverlay} title={gpT('gp.ctx.replace', '替换', 'Replace')}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Typography sx={{ fontSize: 12, color: p.sub }}>
          {range !== null && doc !== null
            ? formatRange(range, doc.seqLength, doc.topology)
            : gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first')}
        </Typography>
        <TextField
          size="small"
          multiline
          minRows={2}
          fullWidth
          autoFocus
          label={gpT('gp.replace.text', '替换为', 'Replace with')}
          placeholder="ATG…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          inputProps={{ 'aria-label': gpT('gp.replace.text', '替换为', 'Replace with') }}
          sx={{ '& textarea': { fontFamily: 'var(--gp-font-mono, monospace)', letterSpacing: '1px' } }}
        />
        <GpPrimaryButton onClick={submit} disabled={range === null || clean.length === 0}>
          {gpT('gp.ctx.replace', '替换', 'Replace')}
        </GpPrimaryButton>
      </Box>
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// insert：在光标 / 选区起点插入碱基（与替换窗口同款）
// ---------------------------------------------------------------------------

export interface InsertOverlayProps {
  anchor?: { x: number; y: number } | null;
  range?: Range | null;
}

/** 插入碱基 */
export function InsertOverlay(props: InsertOverlayProps): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const range = props.range ?? resolveRange();
  const [text, setText] = useState('');
  const clean = sanitizeSequence(text);
  const baseCase = useUiStore((s) => s.settings.seqView.baseCase);
  const at = range?.start ?? 0;
  const len = doc?.seqLength ?? 0;

  const submit = (): void => {
    if (doc === null || clean.length === 0) {
      return;
    }
    const styled = applyEditCase(doc.sequence, at, clean, baseCase);
    useDocStore.getState().commit(applyInsert(doc, at, styled));
    notify(
      gpT('gp.toast.inserted', `已在 ${formatBase(at, len)} 位点插入 ${clean.length} bp`, `Inserted ${clean.length} bp`),
    );
    closeOverlay();
  };

  return (
    <OverlayFrame
      kind="anchor"
      anchor={props.anchor}
      width={300}
      onClose={closeOverlay}
      title={gpT('gp.ctx.insert', '插入碱基', 'Insert bases')}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Typography sx={{ fontSize: 12, color: p.sub }}>
          {doc !== null
            ? gpT(
                'gp.insert.at',
                `插入位置：${formatBase(at, len)} 之前（共 ${len.toLocaleString()} bp）`,
                `Insert before base ${formatBase(at, len)} (length ${len.toLocaleString()} bp)`,
              )
            : gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first')}
        </Typography>
        <TextField
          size="small"
          multiline
          minRows={2}
          fullWidth
          autoFocus
          label={gpT('gp.insert.text', '插入碱基', 'Bases to insert')}
          placeholder="ATG…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          inputProps={{ 'aria-label': gpT('gp.insert.text', '插入碱基', 'Bases to insert') }}
          sx={{ '& textarea': { fontFamily: 'var(--gp-font-mono, monospace)', letterSpacing: '1px' } }}
        />
        <GpPrimaryButton onClick={submit} disabled={doc === null || clean.length === 0}>
          {gpT('gp.ctx.insert', '插入碱基', 'Insert bases')}
        </GpPrimaryButton>
      </Box>
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// goto：跳转到坐标
// ---------------------------------------------------------------------------

export interface GotoOverlayProps {
  initialBase0?: number | null;
}

/** 跳转坐标 */
export function GotoOverlay(props: GotoOverlayProps): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const len = doc?.seqLength ?? 0;
  const focusBase = useUiStore((s) => s.focusBase);
  const initial = props.initialBase0 ?? focusBase ?? 0;
  const [draft, setDraft] = useState(() => String(toDisplayBase(initial, len)));
  const parsed = Number.parseInt(draft.replace(/[^0-9]/g, ''), 10);
  const valid = Number.isFinite(parsed) && parsed >= 1 && doc !== null;

  const confirm = (): void => {
    if (!valid) {
      return;
    }
    jumpToBase(fromDisplayBase(parsed, len));
  };

  return (
    <OverlayFrame kind="drawer" onClose={closeOverlay} title={gpT('gp.goto.title', '跳转到坐标', 'Go to position')}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <TextField
          size="small"
          fullWidth
          autoFocus
          label={gpT('gp.goto.label', '碱基坐标（1-based）', 'Base position (1-based)')}
          value={draft}
          inputProps={{ inputMode: 'numeric', 'aria-label': gpT('gp.goto.label', '坐标', 'Position') }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') confirm();
          }}
        />
        <Typography sx={{ fontSize: 12, color: p.sub }}>
          {gpT('gp.goto.range', '序列长度', 'Sequence length')}: {len.toLocaleString()} bp
        </Typography>
        <GpPrimaryButton onClick={confirm} disabled={!valid}>
          {gpT('gp.common.confirm', '确定', 'OK')}
        </GpPrimaryButton>
      </Box>
    </OverlayFrame>
  );
}
