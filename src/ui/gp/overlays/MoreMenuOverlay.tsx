/**
 * 更多菜单（顶部 ⋯）——共 19 项、3 组。
 * 第 1 组 9 项文件操作、第 2 组 8 项编辑、第 3 组 2 项注释。
 */
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import ContentPasteIcon from '@mui/icons-material/ContentPaste';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import RedoIcon from '@mui/icons-material/Redo';
import SaveIcon from '@mui/icons-material/Save';
import SelectAllIcon from '@mui/icons-material/SelectAll';
import SlideshowIcon from '@mui/icons-material/Slideshow';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import UndoIcon from '@mui/icons-material/Undo';
import Box from '@mui/material/Box';
import type { ReactNode } from 'react';

import { gpT } from '../../../i18n/gp';
import { exportSequenceDocument } from '../../../io/sequenceDocument';
import { useDocStore } from '../../../store/docStore';
import { useUiStore } from '../../../store/uiStore';
import { openAutoAnnotatePreview } from '../../autoAnnotatePreview';
import {
  closeOverlay,
  copySelection,
  cutRange,
  deleteRange,
  exportDoc,
  notify,
  openOverlay,
  paste,
  redo,
  resolveRange,
  reverseComplementSequence,
  saveDocToSource,
  selectAll,
  setOriginAt,
  undo,
} from './actions';
import {
  GpDivider,
  GpGroupTitle,
  GpMenuRow,
  OverlayFrame,
} from './ui';

const FILE_ICON = <InsertDriveFileIcon sx={{ fontSize: 17 }} />;

export interface MoreMenuOverlayProps {
  anchor?: { x: number; y: number } | null;
}

/** 更多菜单 */
export function MoreMenuOverlay(props: MoreMenuOverlayProps): JSX.Element {
  const canUndo = useDocStore((s) => s.undoStack.length > 0);
  const canRedo = useDocStore((s) => s.redoStack.length > 0);
  const doc = useDocStore((s) => s.current);
  const openConfirm = useUiStore((s) => s.openConfirm);
  const selectionRange = useUiStore((s) => s.selection.range);
  const singleBaseSelected =
    selectionRange !== null && selectionRange.end - selectionRange.start === 1;
  const range = resolveRange();

  /** 点击后关闭菜单再执行（async 行为用 void 吞掉 Promise） */
  const run = (fn: () => void | Promise<void>) => (): void => {
    closeOverlay();
    void fn();
  };

  const needRange = (fn: (r: { start: number; end: number }) => void | Promise<void>) => (): void => {
    if (range === null) {
      closeOverlay();
      notify(gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first'));
      return;
    }
    closeOverlay();
    void fn(range);
  };

  const row = (
    key: string,
    icon: ReactNode,
    label: string,
    onClick: () => void,
    opts: { disabled?: boolean; danger?: boolean; right?: ReactNode } = {},
  ): JSX.Element => (
    <GpMenuRow
      key={key}
      icon={icon}
      label={label}
      onClick={onClick}
      disabled={opts.disabled}
      danger={opts.danger}
      right={opts.right}
      dense
    />
  );

  /** 导出项统一前缀「导出为 …」 */
  const exportLabel = (name: string): string =>
    `${gpT('gp.menu.exportAs', '导出为', 'Export as')} ${name}`;

  /** 保存会覆盖原文件并清空该文件的修改历史：先二次确认 */
  const confirmSave = (): void => {
    closeOverlay();
    openConfirm({
      title: gpT(
        'gp.save.confirmTitle',
        '保存并覆盖原文件？',
        'Save and overwrite the original file?',
      ),
      body: gpT(
        'gp.save.confirmBody',
        '当前编辑结果将覆盖 GenePocket 中的原文件，并清除该文件的全部修改记录（无法恢复）。若只是想保留为新项目，建议改用「导出为 …」另存一份。请谨慎操作。',
        'The current edits will overwrite the original file in GenePocket, and all edit history for this file will be cleared (cannot be undone). To keep the result as a new project, use "Export as …" instead. Proceed with care.',
      ),
      confirmLabel: gpT('gp.save.confirm', '保存', 'Save'),
      destructive: true,
      onConfirm: () => {
        void saveDocToSource();
      },
    });
  };

  return (
    <OverlayFrame
      kind="anchor"
      anchor={props.anchor}
      width={300}
      maxHeightVh={76}
      onClose={closeOverlay}
      bodyPx={0.75}
    >
      <Box sx={{ px: 0.5, pb: 0.5 }}>
        {/* 第 1 组：文件（打开 / 新建在文件页已有入口，这里不再重复） */}
        {row(
          'save',
          <SaveIcon sx={{ fontSize: 17 }} />,
          gpT('gp.save', '保存', 'Save'),
          confirmSave,
          { disabled: !canUndo && !canRedo },
        )}
        {row(
          'gb',
          FILE_ICON,
          exportLabel(gpT('gp.menu.export.gb', 'GenBank (.gb) 文件', 'GenBank (.gb) file')),
          run(() => exportDoc('genbank')),
        )}
        {row(
          'fasta',
          FILE_ICON,
          exportLabel(gpT('gp.menu.export.fasta', 'FASTA (.fasta) 文件', 'FASTA (.fasta) file')),
          run(() => exportDoc('fasta')),
        )}
        {row(
          'pdf',
          <PictureAsPdfIcon sx={{ fontSize: 17 }} />,
          exportLabel(gpT('gp.menu.export.pdf', 'PDF（Letter 竖版）', 'PDF (Letter portrait)')),
          run(async () => {
            if (doc === null) {
              return;
            }
            try {
              const result = await exportSequenceDocument(doc, 'pdf');
              if (!result.canceled) {
                notify(
                  gpT('gp.toast.exportedPdf', '已生成 PDF 序列文档', 'PDF sequence document created'),
                );
              }
            } catch {
              notify(gpT('gp.toast.exportFailed', '导出失败，请重试', 'Export failed, please retry'));
            }
          }),
        )}
        {row(
          'pptx',
          <SlideshowIcon sx={{ fontSize: 17 }} />,
          exportLabel(gpT('gp.menu.export.pptx', 'PPT（16:9 宽屏）', 'PPT (16:9 widescreen)')),
          run(async () => {
            if (doc === null) {
              return;
            }
            try {
              const result = await exportSequenceDocument(doc, 'pptx');
              if (!result.canceled) {
                notify(
                  gpT('gp.toast.exportedPptx', '已生成 PPT 序列文档', 'PPT sequence document created'),
                );
              }
            } catch {
              notify(gpT('gp.toast.exportFailed', '导出失败，请重试', 'Export failed, please retry'));
            }
          }),
        )}

        <GpDivider />
        <GpGroupTitle>{gpT('gp.menu.edit', '编辑', 'Edit')}</GpGroupTitle>

        {/* 第 2 组：编辑（序列级操作置顶，避免长菜单滚动看不到） */}
        {row(
          'revcomp',
          <SwapVertIcon sx={{ fontSize: 17 }} />,
          gpT('gp.menu.revcomp', '反转整个序列（反向互补）', 'Reverse-complement whole sequence'),
          () => {
            closeOverlay();
            useUiStore.getState().openConfirm({
              title: gpT('gp.confirm.revcompTitle', '反转整个序列？', 'Reverse-complement the whole sequence?'),
              body: gpT(
                'gp.confirm.revcompBody',
                '整条序列会做反向互补，标注与引物的坐标/链方向同步反转。操作可用「撤销」恢复。',
                'The whole sequence will be reverse-complemented; feature and primer coordinates/strands will flip. You can undo this.',
              ),
              confirmLabel: gpT('gp.confirm.revcompOk', '反转', 'Reverse'),
              destructive: false,
              onConfirm: () => reverseComplementSequence(),
            });
          },
        )}
        {row(
          'origin',
          <MyLocationIcon sx={{ fontSize: 17 }} />,
          gpT('gp.menu.setOrigin', '将选中碱基设为 0 号', 'Set selected base as origin'),
          () => {
            closeOverlay();
            const range = useUiStore.getState().selection.range;
            if (range === null || range.end - range.start !== 1) {
              notify(gpT('gp.toast.originHint', '请先框选单个碱基，再点这里', 'Select exactly one base first'));
              return;
            }
            const base = range.start;
            useUiStore.getState().openConfirm({
              title: gpT('gp.confirm.originTitle', '设为 0 号碱基？', 'Set as origin?'),
              body: gpT(
                'gp.confirm.originBody',
                `将以该碱基为新原点旋转整条环状序列，标注与引物坐标同步旋转。操作可用「撤销」恢复。`,
                'The circular sequence will be rotated so this base becomes the new origin; feature and primer coordinates rotate too. You can undo this.',
              ),
              confirmLabel: gpT('gp.confirm.originOk', '确定', 'Confirm'),
              destructive: false,
              onConfirm: () => setOriginAt(base),
            });
          },
          { disabled: doc === null || doc.topology !== 'circular' || !singleBaseSelected },
        )}
        {row('undo', <UndoIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.undo', '撤销', 'Undo'), run(undo), { disabled: !canUndo })}
        {row('redo', <RedoIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.redo', '重做', 'Redo'), run(redo), { disabled: !canRedo })}
        {row('cut', <ContentCutIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.cut', '剪切', 'Cut'), needRange((r) => cutRange(r)))}
        {row('copySense', <ContentCopyIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.copySense', '复制正义链', 'Copy sense strand'), run(() => copySelection(range)))}
        {row('copyAnti', <ContentCopyIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.copyAntisense', '复制反义链', 'Copy antisense strand'), run(() => copySelection(range, true)))}
        {row('paste', <ContentPasteIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.paste', '粘贴', 'Paste'), run(() => paste()))}
        {row('delete', <DeleteOutlineIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.delete', '删除', 'Delete'), needRange((r) => deleteRange(r)), { danger: true })}
        {row('selectAll', <SelectAllIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.selectAll', '全选', 'Select all'), run(selectAll))}

        <GpDivider />
        <GpGroupTitle>{gpT('gp.menu.annotation', '注释', 'Annotation')}</GpGroupTitle>

        {/* 第 3 组：注释（3 项） */}
        {row('addPrimer', <ArrowForwardIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.addPrimer', '添加引物', 'Add primer'), run(() => openOverlay('primerEditor', { range })))}
        {row('addFeature', <AddIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.addFeature', '添加标注', 'Add feature'), run(() => openOverlay('featureEditor', { range })))}
        {row('autoAnnotate', <AutoAwesomeIcon sx={{ fontSize: 17 }} />, gpT('gp.menu.autoAnnotate', '自动标注全序列', 'Auto-annotate whole sequence'), run(openAutoAnnotatePreview))}
      </Box>
    </OverlayFrame>
  );
}

export default MoreMenuOverlay;
