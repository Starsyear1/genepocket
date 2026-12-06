/**
 * 长按选区菜单。
 * 「复制序列」展开 6 种形式（DNA / DNA 反向 / RNA / RNA 反向 / 氨基酸 / 反向氨基酸），
 * 「BLAST 比对」展开 NCBI / CNCB。
 */
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import BiotechIcon from '@mui/icons-material/Biotech';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditNoteIcon from '@mui/icons-material/EditNote';
import FormatColorResetIcon from '@mui/icons-material/FormatColorReset';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import TravelExploreIcon from '@mui/icons-material/TravelExplore';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';

import { gpT } from '../../../i18n/gp';
import { useCalcLibraryStore } from '../../../store/calcLibraryStore';
import { useDocStore } from '../../../store/docStore';
import { useUiStore } from '../../../store/uiStore';
import type { Primer, Range } from '../../../types';
import {
  blastRange,
  closeOverlay,
  convertSelectionCase,
  copyPrimer,
  copyVariant,
  deleteRange,
  notify,
  openOverlay,
  paintRange,
  resetPaint,
  resolveRange,
  saveSelectionToLibrary,
  type CopyVariantKind,
} from './actions';
import { GpMenuRow, OverlayFrame, useGpPalette } from './ui';

/** 上色调色板（8 色，与截图一致；顺序：红橙黄绿青蓝紫粉） */
const PAINT_COLORS = [
  '#F04438',
  '#F79009',
  '#FDB022',
  '#12B76A',
  '#06AED4',
  '#2E90FA',
  '#7A5AF8',
  '#EE46BC',
] as const;


export interface ContextMenuOverlayProps {
  anchor?: { x: number; y: number } | null;
  range?: Range | null;
}

/** 长按选区菜单 */
export function ContextMenuOverlay(props: ContextMenuOverlayProps): JSX.Element {
  const p = useGpPalette();
  const [submenu, setSubmenu] = useState(false);
  const [blastMenu, setBlastMenu] = useState(false);
  const [caseMenu, setCaseMenu] = useState(false);
  /** 上色调色板（接管菜单内容，不关闭浮层） */
  const [palette, setPalette] = useState(false);
  const range = props.range ?? resolveRange();
  const doc = useDocStore((s) => s.current);
  /** 已保存的选区数量：菜单项直接显示「保存为选区 N」 */
  const savedCount = useCalcLibraryStore((s) => s.selections.length);
  useEffect(() => {
    void useCalcLibraryStore.getState().ensureLoaded();
  }, []);
  /** 当前选区正好是某条引物的结合区 → 菜单顶部单独给「复制引物（5′→3′）」 */
  const matchedPrimer: Primer | undefined =
    doc === null || range === null
      ? undefined
      : doc.primers.find(
          (primer) => primer.bindStart === range.start && primer.bindEnd === range.end,
        );
  // 长按 500ms 弹出时，手指通常仍按在屏幕上；抬起产生的 click 落在菜单上会误触。
  // 菜单刚出现的前 350ms 吞掉 click，避免「一松手就点到第一项」。
  const readyAtRef = useRef(Date.now() + 350);
  const mountedAtRef = useRef(Date.now());
  /** 菜单刚出现时忽略遮罩点击，避免长按松手直接关闭菜单 */
  const guardedClose = (): void => {
    if (Date.now() - mountedAtRef.current > 350) {
      closeOverlay();
    }
  };

  const needRange = (fn: (r: Range) => void | Promise<void>) => (): void => {
    if (range === null) {
      closeOverlay();
      notify(gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first'));
      return;
    }
    closeOverlay();
    void fn(range);
  };

  const go = (fn: () => void) => (): void => {
    closeOverlay();
    fn();
  };

  /** 删除碱基：二次确认 */
  const confirmDelete = (r: Range): void => {
    useUiStore.getState().openConfirm({
      title: gpT('gp.ctx.delete', '删除碱基', 'Delete bases'),
      body: gpT(
        'gp.ctx.deleteConfirm',
        `删除选中的 ${r.end - r.start} 个碱基？删除后可用撤销恢复。`,
        `Delete ${r.end - r.start} selected base(s)? You can undo this.`,
      ),
      confirmLabel: gpT('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => deleteRange(r),
    });
  };

  // ---- 上色调色板：三行（上下链 / 上链 / 下链）+ 每行清除 + 全局重置无色 ----
  if (palette) {
    const selectedBp = range === null ? 0 : Math.max(0, range.end - range.start);
    const strandRow = (label: string, strand: 0 | 1 | -1): JSX.Element => (
      <Box key={label} sx={{ mb: 1.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 600, color: p.sub }}>{label}</Typography>
          <IconButton
            size="small"
            title={gpT('gp.paint.eraseRow', '清除这一行的着色', 'Clear this row')}
            onClick={() => paintRange(range, strand, null)}
            sx={{ p: 0.25 }}
          >
            <FormatColorResetIcon sx={{ fontSize: 17, color: p.sub }} />
          </IconButton>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.75 }}>
          {PAINT_COLORS.map((color) => (
            <Box
              key={`${label}-${color}`}
              component="button"
              type="button"
              aria-label={color}
              onClick={() => paintRange(range, strand, color)}
              sx={{
                flex: '1 1 0',
                minWidth: 0,
                height: 26,
                p: 0,
                borderRadius: '6px',
                border: '1px solid rgba(16, 24, 40, 0.12)',
                bgcolor: color,
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
              }}
            />
          ))}
        </Box>
      </Box>
    );
    return (
      <OverlayFrame
        kind="anchor"
        anchor={props.anchor}
        width={300}
        onClose={closeOverlay}
        title={gpT('gp.ctx.color', '给 DNA 上色', 'Color DNA')}
        bodyPx={0.75}
      >
        <Box sx={{ px: 1, py: 0.75 }}>
          <Typography sx={{ fontSize: 11.5, color: p.sub, mb: 1 }}>
            {selectedBp > 0
              ? gpT(
                  'gp.paint.hint',
                  `已选 ${selectedBp} bp，点颜色即可上色`,
                  `${selectedBp} bp selected — tap a color`,
                )
              : gpT(
                  'gp.paint.hintEmpty',
                  '先在序列上选择一段，再点颜色',
                  'Select a range first, then tap a color',
                )}
          </Typography>
          {strandRow(gpT('gp.paint.both', '上下链', 'Both strands'), 0)}
          {strandRow(gpT('gp.paint.top', '上链', 'Top strand'), 1)}
          {strandRow(gpT('gp.paint.bottom', '下链', 'Bottom strand'), -1)}
          <Box
            component="button"
            type="button"
            onClick={resetPaint}
            sx={{
              width: '100%',
              height: 34,
              mt: 0.25,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              bgcolor: 'transparent',
              color: p.danger,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {gpT('gp.paint.reset', '重置无色', 'Reset all colors')}
          </Box>
          <Typography sx={{ fontSize: 10.5, color: p.sub, mt: 0.75, lineHeight: 1.5 }}>
            {gpT(
              'gp.paint.resetHint',
              '「重置无色」会清除整个序列的所有着色，无论之前是什么颜色。',
              '“Reset all colors” clears every color on this sequence.',
            )}
          </Typography>
        </Box>
      </OverlayFrame>
    );
  }

  return (
    <OverlayFrame kind="anchor" anchor={props.anchor} width={252} onClose={guardedClose} bodyPx={0.75}>
      <Box
        sx={{ px: 0.5, pb: 0.5 }}
        onClickCapture={(event) => {
          if (Date.now() < readyAtRef.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {/* 0. 复制引物（仅当前选区正好是一条引物的结合区时出现；单链 5′→3′） */}
        {matchedPrimer !== undefined && (
          <GpMenuRow
            icon={<ContentCopyIcon sx={{ fontSize: 17 }} />}
            label={gpT('gp.ctx.copyPrimer', '复制引物（5′→3′）', 'Copy primer (5′→3′)')}
            dense
            onClick={go(() => void copyPrimer(matchedPrimer))}
          />
        )}

        {/* 1. 复制序列（浅灰高亮底 + 右侧 ›，展开子菜单） */}
        <GpMenuRow
          icon={<ContentCopyIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.copy', '复制序列', 'Copy Sequence')}
          right="›"
          highlight
          dense
          onClick={() => setSubmenu((v) => !v)}
        />
        {submenu && (
          <Box sx={{ pl: 3, mt: 0.25, mb: 0.5, borderLeft: `2px solid ${p.border}`, ml: 1.5 }}>
            {(
              [
                ['dna', 'gp.ctx.copyDna', 'DNA 序列', 'DNA sequence'],
                ['dnaRev', 'gp.ctx.copyDnaRev', 'DNA 反向序列', 'DNA reverse'],
                ['rna', 'gp.ctx.copyRna', 'RNA 序列', 'RNA sequence'],
                ['rnaRev', 'gp.ctx.copyRnaRev', 'RNA 反向序列', 'RNA reverse'],
                ['aa', 'gp.ctx.copyAa', '氨基酸序列', 'Amino acids'],
                ['aaRev', 'gp.ctx.copyAaRev', '氨基酸反向序列', 'Amino acids (reverse)'],
              ] as Array<[CopyVariantKind, string, string, string]>
            ).map(([kind, key, zh, en]) => (
              <GpMenuRow
                key={kind}
                dense
                label={gpT(key, zh, en)}
                onClick={go(() => void copyVariant(range, kind))}
              />
            ))}
          </Box>
        )}

        {/* 2. BLAST 比对（复制序列并跳转浏览器） */}
        <GpMenuRow
          icon={<TravelExploreIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.blast', 'BLAST 比对', 'BLAST search')}
          right="›"
          dense
          onClick={() => setBlastMenu((v) => !v)}
        />
        {blastMenu && (
          <Box sx={{ pl: 3, mt: 0.25, mb: 0.5, borderLeft: `2px solid ${p.border}`, ml: 1.5 }}>
            <GpMenuRow
              dense
              label="NCBI BLAST"
              onClick={go(() => void blastRange(range, 'ncbi'))}
            />
            <GpMenuRow
              dense
              label="CNCB BLAST"
              onClick={go(() => void blastRange(range, 'cncb'))}
            />
          </Box>
        )}

        {/* 3. 添加标注 */}
        <GpMenuRow
          icon={<AddIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.addFeature', '添加标注', 'Add Feature')}
          dense
          onClick={go(() => openOverlay('featureEditor', { range }))}
        />
        {/* 3. 添加引物 */}
        <GpMenuRow
          icon={<ArrowForwardIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.addPrimer', '添加引物', 'Add Primer')}
          dense
          onClick={go(() => openOverlay('primerEditor', { range }))}
        />
        {/* 3.2 分析蛋白序列：翻译选区并给出多肽性质 */}
        <GpMenuRow
          icon={<BiotechIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.peptide', '分析蛋白序列', 'Analyze protein')}
          dense
          onClick={needRange((r) => useUiStore.getState().openPeptide(r))}
        />
        {/* 3.5 保存为选区：自动统计碱基数，计算器里可一键取用 */}
        <GpMenuRow
          icon={<BookmarkAddIcon sx={{ fontSize: 17 }} />}
          label={gpT(
            'gp.ctx.saveSelection',
            `保存为选区 ${savedCount + 1}`,
            `Save as selection ${savedCount + 1}`,
          )}
          dense
          onClick={needRange((r) => saveSelectionToLibrary(r))}
        />
        {/* 4. 替换碱基 */}
        <GpMenuRow
          icon={<EditNoteIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.replace', '替换碱基', 'Replace bases')}
          dense
          onClick={go(() => openOverlay('replace', { range, anchor: props.anchor ?? null }))}
        />
        {/* 5. 插入碱基（替换「剪切」） */}
        <GpMenuRow
          icon={<AddIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.insert', '插入碱基', 'Insert bases')}
          dense
          onClick={go(() => openOverlay('insert', { range, anchor: props.anchor ?? null }))}
        />
        {/* 5.5 选区大小写转换（只改选中碱基，不移动标注 / 原点） */}
        <GpMenuRow
          icon={<TextFieldsIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.case', '大小写转换', 'Change case')}
          right="›"
          dense
          onClick={() => setCaseMenu((v) => !v)}
        />
        {caseMenu && (
          <Box sx={{ pl: 3, mt: 0.25, mb: 0.5, borderLeft: `2px solid ${p.border}`, ml: 1.5 }}>
            <GpMenuRow
              dense
              label={gpT('gp.ctx.caseUpper', '全部大写', 'All uppercase')}
              onClick={needRange((r) => convertSelectionCase(r, 'upper'))}
            />
            <GpMenuRow
              dense
              label={gpT('gp.ctx.caseLower', '全部小写', 'All lowercase')}
              onClick={needRange((r) => convertSelectionCase(r, 'lower'))}
            />
          </Box>
        )}
        {/* 6. 给 DNA 上色（浮层内切换为调色板，不关闭） */}
        <GpMenuRow
          icon={<FormatColorResetIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.color', '给 DNA 上色', 'Color DNA')}
          right="›"
          dense
          onClick={() => setPalette(true)}
        />
        {/* 7. 删除碱基（红字，二次确认） */}
        <GpMenuRow
          icon={<DeleteOutlineIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.ctx.deleteBases', '删除碱基', 'Delete bases')}
          danger
          dense
          onClick={needRange((r) => confirmDelete(r))}
        />
      </Box>
    </OverlayFrame>
  );
}

export default ContextMenuOverlay;
