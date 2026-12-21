/**
 * 测序比对页：模板 vs 测序读段（1 对 1）。
 *
 * 模板默认取当前打开的文件，也可从最近文件里另选；测序文件支持一次导入多个
 * （FASTA / AB1），每条读段单独与模板比对，选中哪条就展示哪条的纵向堆叠视图：
 * 模板 → 峰图（AB1）→ 读段 → 底部细条。
 */
import { Capacitor } from '@capacitor/core';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';

import { parseAb1 } from '../../core/ab1';
import { alignPair } from '../../core/align';
import { formatLength, formatRange } from '../../core/format';
import { parseFastaRecords } from '../../io/fasta';
import { ALIGN_FILE, isZipName, readZip } from '../../core/zipRead';
import { SUPPORTED_EXTENSIONS } from '../../io/naming';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import {
  useAlignStore,
  type AlignHistoryEntry,
  type AlignReadItem,
  type AlignTemplateSource,
} from '../../store/alignStore';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { AlignResult } from '../../types';
import AlignBenchView from '../align/AlignBenchView';
import { projectAlignment } from '../align/alignProjection';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';

/**
 * Android WebView 对 .fasta 这类扩展名没有稳定 MIME 映射，原生端不限制类型，
 * 由代码按内容识别；Web 端保留类型过滤并补常见 MIME 兜底。
 */
const SEQ_ACCEPT = [
  ...SUPPORTED_EXTENSIONS,
  '.ab1',
  '.abi',
  '.txt',
  '.zip',
  'text/plain',
  'chemical/seq-na-fasta',
  'text/x-fasta',
  'application/x-fasta',
  'application/zip',
  'application/octet-stream',
].join(',');

type TemplateSource = AlignTemplateSource;
type ReadItem = AlignReadItem;

let readCounter = 0;

function nextReadId(): string {
  readCounter += 1;
  return `read-${Date.now()}-${readCounter}`;
}

/** 单条读段与模板比对；异常按「未找到匹配」处理，不打断整批导入 */
function alignOne(template: TemplateSource, sequence: string): AlignResult | null {
  try {
    return alignPair(template.sequence, sequence, template.topology);
  } catch (error) {
    console.error('[gp:align] alignPair failed', error);
    return null;
  }
}

/** 测序比对页 */
export function AlignPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const doc = useDocStore((state) => state.current);
  const recent = useDocStore((state) => state.recent);
  const readSequenceOf = useDocStore((state) => state.readSequenceOf);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const showToast = useUiStore((state) => state.showToast);

  const inputRef = useRef<HTMLInputElement>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 正在比对：按钮换成转圈 +「比对中…」，期间禁止重复触发 */
  const [aligning, setAligning] = useState(false);

  // 会话与测序记录：按当前文件隔离，切换 Tab / 二级页后仍保留（含 AB1 峰图）
  const storeDocId = useAlignStore((state) => state.docId);
  const storedTemplateOverride = useAlignStore((state) => state.templateOverride);
  const storedReads = useAlignStore((state) => state.reads);
  const selectedId = useAlignStore((state) => state.selectedId);
  const storedHydrated = useAlignStore((state) => state.hydrated);
  const storedHistory = useAlignStore((state) => state.history);
  /**
   * 只有会话已恢复到「当前文件」时才展示数据：避免切换文件后的首帧
   * 闪一下上一个文件的读段（switchDoc 在 effect 里执行）。
   */
  const sessionDocId = doc?.id ?? null;
  const hydrated = storedHydrated && storeDocId === sessionDocId;
  const templateOverride = hydrated ? storedTemplateOverride : null;
  const reads = hydrated ? storedReads : [];
  const history = hydrated ? storedHistory : [];
  const setTemplateOverride = useAlignStore((state) => state.setTemplateOverride);
  const setReads = useAlignStore((state) => state.setReads);
  const setSelectedId = useAlignStore((state) => state.setSelectedId);
  const removeReadFromStore = useAlignStore((state) => state.removeRead);
  const addHistory = useAlignStore((state) => state.addHistory);
  const removeHistory = useAlignStore((state) => state.removeHistory);

  // 切换文件时切换会话：只对当前打开的序列生效，不把上一条序列的读段带过来
  useEffect(() => {
    void useAlignStore.getState().switchDoc(doc?.id ?? null, doc?.name ?? null);
  }, [doc?.id, doc?.name]);

  /** 模板：默认当前文件；选了最近文件则覆盖 */
  const template = useMemo<TemplateSource | null>(() => {
    if (templateOverride !== null) {
      return templateOverride;
    }
    if (doc === null) {
      return null;
    }
    return { name: doc.name, sequence: doc.sequence, topology: doc.topology };
  }, [templateOverride, doc]);

  const selectedRead = useMemo(
    () => reads.find((item) => item.id === selectedId) ?? reads[0] ?? null,
    [reads, selectedId],
  );

  const columns = useMemo(() => {
    if (template === null || selectedRead === null || selectedRead.result === null) {
      return [];
    }
    return projectAlignment(template.sequence, selectedRead.sequence, selectedRead.result);
  }, [template, selectedRead]);

  /** 逐条比对，每条之间让出主线程，长序列时「比对中…」不会一直转不动 */
  const alignItems = async (items: ReadItem[], source: TemplateSource): Promise<ReadItem[]> => {
    useAlignStore.getState().rememberTemplate(source);
    const aligned: ReadItem[] = [];
    for (const item of items) {
      const result = alignOne(source, item.sequence);
      aligned.push({ ...item, result, status: result === null ? 'nomatch' : 'ok' } as ReadItem);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return aligned;
  };

  /** 统一入口：先把「比对中…」画出来，再开始算 */
  const runAlign = async (items: ReadItem[], source: TemplateSource): Promise<ReadItem[]> => {
    if (items.length === 0) {
      return items;
    }
    setAligning(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      return await alignItems(items, source);
    } finally {
      setAligning(false);
    }
  };

  /** 一次比对存成一条历史记录，里面包含本次参与比对的所有测序文件 */
  const recordHistory = (items: ReadItem[], source: TemplateSource): void => {
    const aligned = items.filter((item) => item.result !== null);
    if (aligned.length === 0) {
      return;
    }
    addHistory({
      templateName: source.name,
      templateSequence: source.sequence,
      templateTopology: source.topology,
      reads: aligned,
    });
  };

  const handleFiles = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) {
      return;
    }
    const added: ReadItem[] = [];
    let failed = 0;

    /** 单个文件（或压缩包内的单个条目）转成读段 */
    const addBuffer = (name: string, buffer: ArrayBuffer): void => {
      const head = new TextDecoder().decode(new Uint8Array(buffer.slice(0, 4)));
      if (head === 'ABIF' || /\.ab[1i]$/i.test(name)) {
        try {
          const trace = parseAb1(buffer);
          added.push({
            id: nextReadId(),
            fileName: name,
            sequence: trace.bases.toUpperCase(),
            trace,
            result: null,
            status: 'idle',
          });
        } catch (error) {
          console.error('[gp:align] AB1 parse failed', error);
          failed += 1;
        }
        return;
      }
      const records = parseFastaRecords(new TextDecoder().decode(buffer));
      if (records.length === 0) {
        failed += 1;
        return;
      }
      records.forEach((record, index) => {
        added.push({
          id: nextReadId(),
          fileName: records.length > 1 ? `${name} · ${record.name || index + 1}` : name,
          sequence: record.sequence.toUpperCase(),
          trace: null,
          result: null,
          status: 'idle',
        });
      });
    };

    for (const file of Array.from(files)) {
      const buffer = await file.arrayBuffer();
      // 压缩包：直接读包内的 ab1 / abi / fasta，不需要先解压
      if (isZipName(file.name)) {
        const entries = readZip(new Uint8Array(buffer));
        if (entries === null) {
          failed += 1;
          continue;
        }
        for (const entry of entries) {
          if (!ALIGN_FILE.test(entry.name)) {
            continue;
          }
          const baseName = entry.name.split('/').pop() ?? entry.name;
          const copy = new Uint8Array(entry.data);
          addBuffer(baseName, copy.buffer as ArrayBuffer);
        }
        continue;
      }
      addBuffer(file.name, buffer);
    }
    if (inputRef.current !== null) {
      inputRef.current.value = '';
    }
    if (added.length > 0) {
      // 导入后立即比对；先亮「比对中…」，算完再落结果
      const aligned = template === null ? added : await runAlign(added, template);
      setReads((current) => [...current, ...aligned]);
      setSelectedId((current) => current ?? aligned[0]?.id ?? null);
    }
    if (failed > 0) {
      showToast({
        message: gpT(
          'gp.align.filesFailed',
          `有 ${failed} 个文件无法识别，已跳过`,
          `${failed} file(s) could not be read and were skipped`,
        ),
      });
    }
  };

  /** 比对在导入时已完成；这里只把当前结果保存成一条测序记录 */
  const saveRecord = async (): Promise<void> => {
    if (template === null || reads.length === 0 || aligning) {
      return;
    }
    const source = template;
    const missing = reads.filter((item) => item.result === null);
    let aligned = reads;
    if (missing.length > 0) {
      const fixed = await runAlign(missing, source);
      const byId = new Map(fixed.map((item) => [item.id, item]));
      aligned = reads.map((item) => byId.get(item.id) ?? item);
      setReads(aligned);
    }
    recordHistory(aligned, source);
    showToast({
      message: gpT('gp.align.recordSaved', '已保存测序记录', 'Sequencing record saved'),
    });
  };

  const removeRead = (id: string): void => {
    removeReadFromStore(id);
  };

  const clearReads = (): void => {
    setReads([]);
    setSelectedId(null);
  };

  const chooseRecentTemplate = (docId: string): void => {
    const entry = recent.find((item) => item.docId === docId);
    void readSequenceOf(docId).then(async (result) => {
      if (result === null) {
        showToast({ message: t('err.file.notFound') });
        return;
      }
      const next: TemplateSource = {
        name: result.name,
        sequence: result.sequence,
        topology: entry?.topology ?? 'linear',
      };
      setTemplateOverride(next);
      setRecentOpen(false);
      const aligned = await runAlign(useAlignStore.getState().reads, next);
      setReads(aligned);
    });
  };

  const useCurrentTemplate = async (): Promise<void> => {
    if (doc === null || templateOverride === null || aligning) {
      return;
    }
    setTemplateOverride(null);
    const source: TemplateSource = {
      name: doc.name,
      sequence: doc.sequence,
      topology: doc.topology,
    };
    const aligned = await runAlign(useAlignStore.getState().reads, source);
    setReads(aligned);
  };

  /** 调出一条历史记录：恢复模板与整批读段，直接在下方展示比对结果 */
  const openHistory = (entry: AlignHistoryEntry): void => {
    setTemplateOverride(
      doc !== null && entry.templateName === doc.name
        ? null
        : {
            name: entry.templateName,
            sequence: entry.templateSequence,
            topology: entry.templateTopology,
          },
    );
    setReads(entry.reads);
    setSelectedId(entry.reads[0]?.id ?? null);
    setHistoryOpen(false);
  };

  /** 右上角历史记录弹窗：一条记录 = 一次比对（可含多个测序文件） */
  const historySheet = (
    <BottomSheet
      open={historyOpen}
      onClose={() => setHistoryOpen(false)}
      title={gpT('gp.align.history', '历史记录', 'History')}
      flush
    >
      {history.length === 0 ? (
        <Typography sx={{ fontSize: 13, py: 3, textAlign: 'center', color: tokens.text.secondary }}>
          {gpT('gp.align.historyEmpty', '还没有历史记录', 'No history yet')}
        </Typography>
      ) : (
        <Box sx={{ pb: 2 }}>
          {history.map((entry) => (
            <Box
              key={entry.id}
              role="button"
              tabIndex={0}
              onClick={() => openHistory(entry)}
              sx={{
                px: 2,
                py: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                borderBottom: `1px solid ${tokens.border}`,
                cursor: 'pointer',
              }}
            >
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }} noWrap>
                  {gpT('gp.align.historyTemplate', '模板', 'Template')} {entry.templateName}
                </Typography>
                <Typography sx={{ fontSize: 11, color: tokens.text.secondary }} noWrap>
                  {gpT(
                    'gp.align.historyReads',
                    `${entry.reads.length} 个测序文件`,
                    `${entry.reads.length} sequencing file(s)`,
                  )}{' '}
                  · {new Date(entry.createdAt).toLocaleString()}
                </Typography>
              </Box>
              <IconButton
                size="small"
                aria-label={gpT('gp.align.historyDelete', '删除历史记录', 'Delete history entry')}
                onClick={(event) => {
                  event.stopPropagation();
                  removeHistory(entry.id);
                }}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}
    </BottomSheet>
  );

  if (doc === null && templateOverride === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
        <TopBar
          title={t('align.title')}
          onBack={() => void back()}
          onHistory={() => setHistoryOpen(true)}
          historyActive={history.length > 0}
        />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<CompareArrowsIcon />}
            title={t('align.noDoc')}
            message={t('seq.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
        {historySheet}
      </Box>
    );
  }

  const cardSx = {
    p: 1.5,
    borderRadius: 2,
    bgcolor: tokens.bg.surface,
    border: `1px solid ${tokens.border}`,
  } as const;

  const result = selectedRead?.result ?? null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={t('align.title')}
        subtitle={template === null ? undefined : t('align.ref', { name: template.name })}
        onBack={() => void back()}
        onHistory={() => setHistoryOpen(true)}
        historyActive={history.length > 0}
      />

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2, py: 1.5 }}>
        {/* 模板 */}
        <Box sx={cardSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                {gpT('gp.align.template', '模板', 'Template')}
              </Typography>
              <Typography sx={{ fontSize: 15, fontWeight: 700 }} noWrap>
                {template?.name ?? '—'}
              </Typography>
              <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }} noWrap>
                {template === null
                  ? '—'
                  : `${formatLength(template.sequence.length)} · ${
                      template.topology === 'circular'
                        ? gpT('gp.common.circular', '环状', 'Circular')
                        : gpT('gp.common.linear', '线状', 'Linear')
                    }`}
              </Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              onClick={() => setRecentOpen(true)}
              sx={{ minHeight: 44, flex: '0 0 auto' }}
            >
              {t('align.fromRecent')}
            </Button>
            {templateOverride !== null && (
              <Button
                size="small"
                variant="text"
                onClick={() => void useCurrentTemplate()}
                sx={{ minHeight: 44, flex: '0 0 auto' }}
              >
                {gpT('gp.align.useCurrent', '用当前文件', 'Use current')}
              </Button>
            )}
          </Box>
        </Box>

        {/* 测序文件 */}
        <Box sx={{ ...cardSx, mt: 1.25 }}>
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
            {gpT('gp.align.reads', '测序记录', 'Sequencing records')}
            {reads.length > 0 ? `（${reads.length}）` : ''}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="outlined"
              disabled={aligning}
              startIcon={
                aligning ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon fontSize="small" />
              }
              onClick={() => inputRef.current?.click()}
              sx={{ minHeight: 44 }}
            >
              {aligning
                ? gpT('gp.align.aligning', '比对中…', 'Aligning…')
                : gpT('gp.align.pickFiles', '选择测序文件', 'Choose sequencing files')}
            </Button>
            <Button
              size="small"
              variant="text"
              disabled={reads.length === 0}
              onClick={clearReads}
              sx={{ minHeight: 44 }}
            >
              {gpT('gp.common.clear', '清空', 'Clear')}
            </Button>
          </Box>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={Capacitor.isNativePlatform() ? undefined : SEQ_ACCEPT}
            hidden
            onChange={(event) => {
              void handleFiles(event.target.files);
            }}
          />
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.75, lineHeight: 1.5 }}>
            {gpT(
              'gp.align.multiHint',
              '可一次选择多个 .fasta / .fa / .ab1 文件。比对结果会自动保存为历史记录，可随时调出查看或单独删除。',
              'Select multiple .fasta / .fa / .ab1 files at once. Each result is saved to History automatically and can be reopened or deleted individually.',
            )}
          </Typography>

          {aligning && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
              <CircularProgress size={14} />
              <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
                {gpT('gp.align.aligningHint', '正在与模板比对，完成后自动显示结果…', 'Aligning against the template…')}
              </Typography>
            </Box>
          )}

          {!hydrated ? (
            <Box sx={{ mt: 1.25, p: 1.5, borderRadius: 1.5, border: `1px dashed ${tokens.border}` }}>
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                {gpT('gp.align.loadingRecords', '正在恢复测序记录…', 'Restoring sequencing records…')}
              </Typography>
            </Box>
          ) : reads.length === 0 ? (
            <Box sx={{ mt: 1.25, p: 1.5, borderRadius: 1.5, border: `1px dashed ${tokens.border}` }}>
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                {gpT(
                  'gp.align.noReads',
                  '还没有测序记录。选择文件后会自动与模板比对并保存。',
                  'No sequencing records yet. Imported reads are aligned and saved automatically.',
                )}
              </Typography>
            </Box>
          ) : (
            <Box sx={{ mt: 1.25, border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
              {reads.map((item, index) => {
                const active = selectedRead?.id === item.id;
                return (
                  <Box
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(item.id)}
                    sx={{
                      px: 1.25,
                      py: 0.9,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      cursor: 'pointer',
                      bgcolor: active ? tokens.bg.surfaceAlt : 'transparent',
                      borderBottom: index === reads.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                    }}
                  >
                    <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                        {item.fileName}
                      </Typography>
                      <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                        {formatLength(item.sequence.length)}
                        {item.trace !== null ? ' · AB1' : ''}
                        {item.status === 'nomatch'
                          ? ` · ${gpT('gp.align.noMatch', '未找到匹配', 'No match')}`
                          : ''}
                      </Typography>
                    </Box>
                    {item.result !== null && (
                      <Chip
                        size="small"
                        label={`${item.result.identity.toFixed(1)}%`}
                        sx={{ height: 22, fontSize: 10 }}
                      />
                    )}
                    <IconButton
                      size="small"
                      aria-label={gpT('gp.align.remove', '移除', 'Remove')}
                      onClick={(event) => {
                        event.stopPropagation();
                        removeRead(item.id);
                      }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Box>
                );
              })}
            </Box>
          )}
        </Box>

        {/* 结果：1 对 1 纵向视图 */}
        {selectedRead !== null && result !== null && template !== null && (
          <Box sx={{ mt: 1.5 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1 }}>
              {(
                [
                  [t('align.identity'), `${result.identity.toFixed(1)}%`],
                  [t('align.mismatch'), String(result.mismatchCount)],
                  [t('align.insertion'), String(result.insertionCount)],
                  [t('align.deletion'), String(result.deletionCount)],
                ] as const
              ).map(([label, value]) => (
                <Box
                  key={label}
                  sx={{
                    p: 1,
                    borderRadius: 2,
                    bgcolor: tokens.bg.surface,
                    border: `1px solid ${tokens.border}`,
                    textAlign: 'center',
                  }}
                >
                  <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{value}</Typography>
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>{label}</Typography>
                </Box>
              ))}
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1, mb: 1, flexWrap: 'wrap' }}>
              <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
                {t('align.coverage')}
              </Typography>
              <Typography sx={{ fontSize: 11.5, fontFamily: 'var(--gp-font-mono)' }}>
                {formatRange(result.refRange, template.sequence.length, template.topology)}
              </Typography>
              <Chip
                size="small"
                label={result.strand === -1 ? t('align.strand.reverse') : t('align.strand.forward')}
                sx={{ height: 22, fontSize: 10 }}
              />
            </Box>

            <AlignBenchView
              templateName={template.name}
              templateLength={template.sequence.length}
              readName={selectedRead.fileName}
              columns={columns}
              result={result}
              trace={selectedRead.trace}
            />
          </Box>
        )}

        {selectedRead !== null && selectedRead.status === 'nomatch' && (
          <Box sx={{ ...cardSx, mt: 1.5 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{t('align.none')}</Typography>
            <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 0.5 }}>
              {t('align.none.hint')}
            </Typography>
          </Box>
        )}
      </Box>

      {/* 主操作（拇指区） */}
      <Box
        sx={{
          flex: '0 0 auto',
          display: 'flex',
          gap: 1,
          px: 1.5,
          py: 1,
          bgcolor: tokens.bg.surface,
          borderTop: `1px solid ${tokens.border}`,
        }}
      >
        <Button
          fullWidth
          variant="contained"
          onClick={() => void saveRecord()}
          disabled={reads.length === 0 || template === null || aligning}
          sx={{ minHeight: 48 }}
        >
          {t('align.saveRecord')}
        </Button>
        <Button
          variant="outlined"
          startIcon={<MyLocationIcon fontSize="small" />}
          disabled={result === null || templateOverride !== null}
          onClick={() => {
            if (result === null) {
              return;
            }
            setHighlight(result.refRange, 'align');
            setSelection(result.refRange);
            setTab('map');
          }}
          sx={{ minHeight: 48, flex: '0 0 auto', fontSize: 12 }}
        >
          {t('align.locate')}
        </Button>
      </Box>

      {/* 从最近文件选模板 */}
      <BottomSheet
        open={recentOpen}
        onClose={() => setRecentOpen(false)}
        title={gpT('gp.align.pickTemplate', '选择模板文件', 'Choose template file')}
        flush
      >
        <Box sx={{ pb: 2 }}>
          {recent.map((entry) => (
            <Box
              key={entry.docId}
              role="button"
              tabIndex={0}
              onClick={() => chooseRecentTemplate(entry.docId)}
              sx={{
                minHeight: 56,
                px: 2,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                borderBottom: `1px solid ${tokens.border}`,
                cursor: 'pointer',
                bgcolor: entry.name === template?.name ? tokens.bg.surfaceAlt : 'transparent',
              }}
            >
              <Typography sx={{ fontSize: 14, fontWeight: 600 }} noWrap>
                {entry.name}
              </Typography>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                {formatLength(entry.seqLength)} ·{' '}
                {entry.topology === 'circular'
                  ? gpT('gp.common.circular', '环状', 'Circular')
                  : gpT('gp.common.linear', '线状', 'Linear')}
              </Typography>
            </Box>
          ))}
        </Box>
      </BottomSheet>

      {historySheet}
    </Box>
  );
}

export default AlignPage;
