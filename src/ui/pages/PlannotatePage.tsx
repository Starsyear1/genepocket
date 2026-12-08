/**
 * 在线深度注释（pLannotate）：
 * 1. 引导用户把序列上传到 pLannotate 网页（外部服务，无公开 API）；
 * 2. 把 pLannotate 导出的 CSV 导入当前文档，生成标注。
 *
 * 页面不限制上传内容：用户可以在网页上传任意 FASTA / GenBank 文件；
 * 本页的「导出当前文件」只是方便手机端拿到当前序列。
 */
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  evaluatePlannotateRow,
  isDuplicateOfExisting,
  isPlannotateRowPerfect,
  parsePlannotateCsv,
  plannotateRowNote,
  plannotateTypeToFeatureType,
  type PlannotateRow,
  type PlannotateRowCheck,
} from '../../core/plannotate';
import { gpT } from '../../i18n/gp';
import { featureColorFor } from '../../io/colorMap';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { FeatureType } from '../../types';
import TopBar from '../components/TopBar';
import { exportDoc } from '../gp/overlays/actions';

const PLANNOTATE_URL = 'https://plannotate.barricklab.org/';

const TYPE_LABELS: Readonly<Record<FeatureType, { zh: string; en: string }>> = {
  promoter: { zh: '启动子', en: 'Promoter' },
  cds: { zh: 'CDS', en: 'CDS' },
  terminator: { zh: '终止子', en: 'Terminator' },
  ori: { zh: '复制原点', en: 'Origin' },
  resistance: { zh: '抗性基因', en: 'Resistance' },
  tag: { zh: '标签', en: 'Tag' },
  primer_bind: { zh: '引物结合', en: 'Primer bind' },
  rbs: { zh: 'RBS', en: 'RBS' },
  polyA: { zh: 'polyA', en: 'polyA' },
  ltr: { zh: 'LTR', en: 'LTR' },
  misc: { zh: '其他元件', en: 'Misc' },
  other: { zh: '其他', en: 'Other' },
};

interface PreviewItem {
  row: PlannotateRow;
  check: PlannotateRowCheck;
}

interface PreviewState {
  items: PreviewItem[];
  /** 被跳过：CSV 非法行 + 坐标越界 + 已存在同名注释 */
  skipped: number;
  /** 序列与当前文档不一致的条目数（仍允许导入） */
  mismatched: number;
  fileName: string;
}

/** 步骤行 */
function StepRow(props: {
  index: number;
  title: string;
  body: string;
  action?: ReactNode;
}): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  return (
    <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
      <Box
        sx={{
          flex: '0 0 auto',
          width: 24,
          height: 24,
          borderRadius: '50%',
          bgcolor: `${tokens.primary}1A`,
          color: tokens.primary,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {props.index}
      </Box>
      <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>{props.title}</Typography>
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25, lineHeight: 1.55 }}>
          {props.body}
        </Typography>
        {props.action !== undefined && <Box sx={{ mt: 1 }}>{props.action}</Box>}
      </Box>
    </Box>
  );
}

/** 使用说明弹窗（i 图标） */
function InfoDialog(props: { open: boolean; onClose: () => void }): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  useUiStore((state) => state.language);
  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>
        {gpT('gp.plann.infoTitle', '如何使用在线深度注释', 'How to use online deep annotation')}
      </DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 12.5, color: tokens.text.secondary, lineHeight: 1.65 }}>
          {gpT(
            'gp.plann.infoIntro',
            '本功能不内置 pLannotate，也不调用它的 API：需要你在浏览器里把序列上传到 pLannotate 网页，运行完成后把结果 CSV 导回本应用。',
            'This app does not embed pLannotate or call its API. Upload your sequence on the pLannotate website in a browser, then import the resulting CSV back into the app.',
          )}
        </Typography>
        <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <StepRow
            index={1}
            title={gpT('gp.plann.infoStep1', '准备序列', 'Prepare a sequence')}
            body={gpT(
              'gp.plann.infoStep1Body',
              '可以点「导出当前文件 FASTA」把当前序列保存到手机；也可以直接在网页上传任意 FASTA / GenBank 文件，本应用不做限制。',
              'Export the current file as FASTA, or upload any FASTA / GenBank file directly on the website.',
            )}
          />
          <StepRow
            index={2}
            title={gpT('gp.plann.infoStep2', '在网页上传并运行', 'Upload and run on the website')}
            body={gpT(
              'gp.plann.infoStep2Body',
              '打开 plannotate.barricklab.org，上传序列。线性片段勾选 Linear plasmid annotation；想要更多蛋白 / 结构域命中可勾选 Detailed plasmid annotation（更慢、假阳性也更多）。',
              'Open plannotate.barricklab.org and upload the sequence. Tick “Linear plasmid annotation” for linear fragments; tick “Detailed plasmid annotation” for more protein/domain hits (slower, more false positives).',
            )}
          />
          <StepRow
            index={3}
            title={gpT('gp.plann.infoStep3', '下载结果 CSV', 'Download the result CSV')}
            body={gpT(
              'gp.plann.infoStep3Body',
              '运行完成后下载 CSV，文件名通常以 _pLann.csv 结尾。网页对序列大小有限制（约 50 kb / 1 MB）。',
              'Download the CSV (usually ends with _pLann.csv). The website limits sequence size (about 50 kb / 1 MB).',
            )}
          />
          <StepRow
            index={4}
            title={gpT('gp.plann.infoStep4', '回到本页导入', 'Import back into this app')}
            body={gpT(
              'gp.plann.infoStep4Body',
              '点「从 pLannotate 导入 CSV」。应用会核对坐标与序列，并让你勾选要写入的条目；导入后可整体撤销。',
              'Tap “Import pLannotate CSV”. Coordinates and sequences are verified, you choose which rows to add, and the whole import can be undone.',
            )}
          />
        </Box>
        <Alert severity="warning" sx={{ mt: 1.5, fontSize: 11.5 }}>
          {gpT(
            'gp.plann.privacy',
            '序列会被上传到 pLannotate 的第三方服务器，请不要上传敏感或未公开序列。',
            'Your sequence is uploaded to the third-party pLannotate server. Do not upload sensitive or unpublished sequences.',
          )}
        </Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>{gpT('gp.common.close', '关闭', 'Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

const rowKey = (item: PreviewItem): string =>
  `${item.row.start}|${item.row.end}|${item.row.strand}|${item.row.name}`;

/** 导入预览弹窗：逐条勾选 */
function ImportPreviewDialog(props: {
  open: boolean;
  state: PreviewState | null;
  onClose: () => void;
  onImport: (items: PreviewItem[]) => void;
}): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!props.open || props.state === null) {
      return;
    }
    // 默认只勾选 100% 一致的条目（序列 + identity + match length 均为 100%）
    setSelected(
      new Set(
        props.state.items
          .filter((item) => isPlannotateRowPerfect(item.row, item.check))
          .map(rowKey),
      ),
    );
  }, [props.open, props.state]);

  const items = props.state?.items ?? [];
  const picked = useMemo(() => items.filter((item) => selected.has(rowKey(item))), [items, selected]);
  const perfectCount = useMemo(
    () => items.filter((item) => isPlannotateRowPerfect(item.row, item.check)).length,
    [items],
  );

  const toggle = (item: PreviewItem, checked: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(rowKey(item));
      } else {
        next.delete(rowKey(item));
      }
      return next;
    });
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>
        {gpT('gp.plann.importTitle', '从 pLannotate 导入', 'Import from pLannotate')}
      </DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {gpT(
            'gp.plann.importSummary',
            `共 ${items.length} 条可导入（${perfectCount} 条 100% 一致）${props.state !== null && props.state.skipped > 0 ? `，已跳过 ${props.state.skipped} 条` : ''}。`,
            `${items.length} row(s) to import (${perfectCount} at 100%)${props.state !== null && props.state.skipped > 0 ? `, ${props.state.skipped} skipped` : ''}.`,
          )}
        </Typography>
        {props.state !== null && props.state.mismatched > 0 && (
          <Alert severity="warning" sx={{ mt: 1, fontSize: 11.5 }}>
            {gpT(
              'gp.plann.mismatchWarn',
              `有 ${props.state.mismatched} 条的序列与当前文件不一致，CSV 可能来自另一条序列；这些条目默认不勾选。`,
              `${props.state.mismatched} row(s) do not match the current sequence. The CSV may come from a different file; they are unselected by default.`,
            )}
          </Alert>
        )}
        <Typography sx={{ mt: 1, mb: 0.5, fontSize: 10, color: tokens.text.secondary }}>
          {gpT(
            'gp.plann.columnHint',
            'Feature · Type · 位置 / 链 · percent identity · percent match length · 数据库',
            'Feature · Type · location / strand · percent identity · percent match length · database',
          )}
        </Typography>
        <Box
          sx={{
            mt: 0.5,
            border: `1px solid ${tokens.border}`,
            borderRadius: 1.5,
            maxHeight: '46vh',
            overflowY: 'auto',
          }}
        >
          {items.map((item, index) => {
            const type = plannotateTypeToFeatureType(item.row);
            const typeLabel = language === 'zh' ? TYPE_LABELS[type].zh : TYPE_LABELS[type].en;
            const perfect = isPlannotateRowPerfect(item.row, item.check);
            const identity =
              item.row.identity === null ? '—' : `${Number(item.row.identity.toFixed(1))}%`;
            const matchLength =
              item.row.coverage === null ? '—' : `${Number(item.row.coverage.toFixed(1))}%`;
            const detail = [
              typeLabel,
              `${item.row.start + 1}–${item.row.end}`,
              item.row.strand === 1 ? '+' : '−',
              `Identity ${identity}`,
              `Match length ${matchLength}`,
              item.row.database === '' ? '' : item.row.database,
              item.check.kind === 'protein' ? 'AA' : '',
            ]
              .filter((text) => text !== '')
              .join(' · ');
            return (
              <Box
                key={rowKey(item)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.75,
                  px: 1,
                  py: 0.75,
                  borderBottom: index === items.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                }}
              >
                <Checkbox
                  size="small"
                  checked={selected.has(rowKey(item))}
                  onChange={(event) => toggle(item, event.target.checked)}
                />
                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600 }} noWrap>
                    {item.row.name}
                  </Typography>
                  <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                    {detail}
                  </Typography>
                </Box>
                {item.check.status === 'mismatch' ? (
                  <Chip
                    size="small"
                    color="warning"
                    label={gpT('gp.plann.mismatch', '序列不一致', 'Mismatch')}
                    sx={{ height: 20, fontSize: 10 }}
                  />
                ) : perfect ? (
                  <Chip
                    size="small"
                    color="success"
                    label="100%"
                    sx={{ height: 20, fontSize: 10 }}
                  />
                ) : (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={gpT('gp.plann.notPerfect', '非 100%', 'Not 100%')}
                    sx={{ height: 20, fontSize: 10 }}
                  />
                )}
              </Box>
            );
          })}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 2, pb: 1.5, gap: 1 }}>
        <ButtonBase
          onClick={() =>
            setSelected(
              selected.size === items.length ? new Set() : new Set(items.map((item) => rowKey(item))),
            )
          }
          sx={{ mr: 'auto', px: 1, py: 0.5, borderRadius: 1, fontSize: 12, color: tokens.primary }}
        >
          {selected.size === items.length
            ? gpT('gp.plann.selectNone', '全不选', 'Select none')
            : gpT('gp.plann.selectAll', '全选', 'Select all')}
        </ButtonBase>
        <Button onClick={props.onClose}>{gpT('gp.common.cancel', '取消', 'Cancel')}</Button>
        <Button
          variant="contained"
          disabled={picked.length === 0}
          onClick={() => props.onImport(picked)}
        >
          {gpT('gp.plann.doImport', `导入（${picked.length}）`, `Import (${picked.length})`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** 在线深度注释页 */
export function PlannotatePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  // 订阅语言，切换语言时重渲染（gpT 不是响应式 hook）
  useUiStore((state) => state.language);
  const doc = useDocStore((state) => state.current);
  const inputRef = useRef<HTMLInputElement>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [busy, setBusy] = useState(false);

  const notify = (message: string): void => {
    useUiStore.getState().showToast({ message });
  };

  const readCsv = async (file: File): Promise<void> => {
    const current = useDocStore.getState().current;
    if (current === null) {
      notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = parsePlannotateCsv(text);
      if (parsed.invalidHeader) {
        notify(
          gpT(
            'gp.plann.badCsv',
            '无法识别该 CSV，请选择 pLannotate 导出的结果文件',
            'Unrecognized CSV; choose a pLannotate result file',
          ),
        );
        return;
      }
      if (parsed.rows.length === 0) {
        notify(gpT('gp.plann.emptyCsv', 'CSV 中没有可导入的注释', 'No importable rows in this CSV'));
        return;
      }
      let skipped = parsed.skipped;
      let mismatched = 0;
      const items: PreviewItem[] = [];
      for (const row of parsed.rows) {
        const check = evaluatePlannotateRow(row, current.sequence, current.topology);
        if (check.status === 'outside') {
          skipped += 1;
          continue;
        }
        if (check.status === 'mismatch') {
          mismatched += 1;
        }
        if (isDuplicateOfExisting(row, current.features)) {
          skipped += 1;
          continue;
        }
        items.push({ row, check });
      }
      if (items.length === 0) {
        notify(
          gpT(
            'gp.plann.nothing',
            '没有可导入的条目（坐标越界或已存在同名注释）',
            'Nothing to import (out of range or already annotated)',
          ),
        );
        return;
      }
      setPreview({ items, skipped, mismatched, fileName: file.name });
    } catch {
      notify(gpT('gp.plann.readFailed', '读取 CSV 失败', 'Failed to read the CSV'));
    } finally {
      setBusy(false);
    }
  };

  const applyImport = (picked: PreviewItem[]): void => {
    if (picked.length === 0) {
      return;
    }
    useDocStore.getState().addFeatures(
      picked.map(({ row }) => {
        const type = plannotateTypeToFeatureType(row);
        return {
          name: row.name.slice(0, 60),
          type,
          start: row.start,
          end: row.end,
          strand: row.strand,
          color: featureColorFor(type, resolvedMode),
          colorSource: 'default' as const,
          note: plannotateRowNote(row),
          qualifiers: {},
          fromFile: false,
        };
      }),
    );
    setPreview(null);
    notify(
      gpT(
        'gp.plann.imported',
        `已导入 ${picked.length} 个标注`,
        `${picked.length} feature(s) imported`,
      ),
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={gpT('gp.plann.title', '在线深度注释', 'Online deep annotation')}
        subtitle={doc?.name}
        onBack={() => useUiStore.getState().back()}
        actions={
          <IconButton
            aria-label={gpT('gp.plann.info', '使用说明', 'How to use')}
            onClick={() => setInfoOpen(true)}
          >
            <InfoOutlinedIcon />
          </IconButton>
        }
      />

      <Box
        sx={{
          flex: '1 1 auto',
          overflowY: 'auto',
          px: 2,
          py: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
        }}
      >
        <Box
          sx={{
            p: 2,
            borderRadius: 2,
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: `${tokens.primary}1A`,
                color: tokens.primary,
                flex: '0 0 auto',
              }}
            >
              <CloudUploadIcon />
            </Box>
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                {gpT('gp.plann.cardTitle', 'pLannotate 在线深度注释', 'pLannotate deep annotation')}
              </Typography>
              <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
                {gpT(
                  'gp.plann.cardBody',
                  '在网页做深度注释，再把 CSV 结果导回本应用',
                  'Annotate on the website, then import the CSV back',
                )}
              </Typography>
            </Box>
            <IconButton
              aria-label={gpT('gp.plann.info', '使用说明', 'How to use')}
              onClick={() => setInfoOpen(true)}
            >
              <InfoOutlinedIcon fontSize="small" />
            </IconButton>
          </Box>

          <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
            <StepRow
              index={1}
              title={gpT('gp.plann.step1', '准备序列', 'Prepare a sequence')}
              body={gpT(
                'gp.plann.step1Body',
                '导出当前文件为 FASTA；也可以直接在网页上传任意 FASTA / GenBank 文件。',
                'Export the current file as FASTA, or upload any FASTA / GenBank file on the website.',
              )}
              action={
                <Button
                  variant="outlined"
                  size="small"
                  disabled={doc === null}
                  onClick={() => void exportDoc('fasta')}
                >
                  {gpT('gp.plann.exportFasta', '导出当前文件 FASTA', 'Export current file as FASTA')}
                </Button>
              }
            />
            <StepRow
              index={2}
              title={gpT('gp.plann.step2', '打开 pLannotate 上传', 'Open pLannotate and upload')}
              body={gpT(
                'gp.plann.step2Body',
                '需要联网，序列会上传到 pLannotate 的第三方服务器。',
                'Requires internet; the sequence is uploaded to the third-party pLannotate server.',
              )}
              action={
                <Button
                  variant="contained"
                  size="small"
                  endIcon={<OpenInNewIcon fontSize="small" />}
                  onClick={() => window.open(PLANNOTATE_URL, '_blank', 'noopener')}
                >
                  {gpT('gp.plann.openSite', '打开 pLannotate 官网', 'Open pLannotate website')}
                </Button>
              }
            />
            <StepRow
              index={3}
              title={gpT('gp.plann.step3', '导入结果 CSV', 'Import the result CSV')}
              body={gpT(
                'gp.plann.step3Body',
                '选择 pLannotate 下载的 CSV（通常以 _pLann.csv 结尾），核对后写入当前文件的标注。',
                'Choose the downloaded CSV (usually ends with _pLann.csv), review the rows, then add them to the current file.',
              )}
              action={
                <Button
                  variant="outlined"
                  size="small"
                  disabled={doc === null || busy}
                  startIcon={busy ? <CircularProgress size={14} /> : undefined}
                  onClick={() => inputRef.current?.click()}
                >
                  {gpT('gp.plann.importCsv', '从 pLannotate 导入 CSV', 'Import pLannotate CSV')}
                </Button>
              }
            />
          </Box>

          {doc === null && (
            <Typography sx={{ mt: 1.5, fontSize: 11.5, color: tokens.text.secondary }}>
              {gpT(
                'gp.plann.needDoc',
                '导入前请先打开一个序列文件：CSV 坐标是相对上传序列计算的。',
                'Open a sequence file first: CSV coordinates are relative to the uploaded sequence.',
              )}
            </Typography>
          )}
        </Box>

        <Box
          sx={{
            p: 1.75,
            borderRadius: 2,
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
          }}
        >
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, mb: 0.75 }}>
            {gpT('gp.plann.notesTitle', '说明', 'Notes')}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, lineHeight: 1.65 }}>
            {gpT(
              'gp.plann.notesBody',
              '• 本应用不内置 pLannotate，也不调用其 API。\n• 导入时会用 CSV 的 sequence 列核对当前序列；DNA 允许 ≤5% 差异，氨基酸序列优先按翻译比对。\n• 只有序列、percent identity、percent match length 全部 100% 的条目才默认勾选。\n• 坐标越界（线性序列）或已存在同名注释的条目会被跳过。\n• 导入是一次可整体撤销的操作。',
              '• pLannotate is not embedded and its API is not called.\n• The CSV sequence column is checked against the current file; DNA allows ≤5% difference and protein rows are compared after translation.\n• Only rows with 100% sequence, percent identity and percent match length are selected by default.\n• Out-of-range rows (linear) and duplicate names are skipped.\n• The whole import is a single undoable action.',
            )}
          </Typography>
        </Box>
      </Box>

      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file !== undefined) {
            void readCsv(file);
          }
        }}
      />

      <InfoDialog open={infoOpen} onClose={() => setInfoOpen(false)} />
      <ImportPreviewDialog
        open={preview !== null}
        state={preview}
        onClose={() => setPreview(null)}
        onImport={applyImport}
      />
    </Box>
  );
}

export default PlannotatePage;
