/**
 * 多序列模板比对。
 *
 * 规则：当前打开的文件是唯一模板；导入的每条序列都单独与模板做
 * `alignPair`，序列之间不互相比较。这样结果可解释、可并行，也符合
 * “以一条为模板”的实验习惯。
 */
import { Capacitor } from '@capacitor/core';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';

import { alignPair, type AlignAlphabet } from '../../core/align';
import { formatBase, formatRange, groupThousands } from '../../core/format';
import { parseFastaRecords, type FastaRecordRaw } from '../../io/fasta';
import { entryText, FASTA_FILE, isZipName, readZip } from '../../core/zipRead';
import { gpT } from '../../i18n/gp';
import { useMultiAlignHistoryStore } from '../../store/multiAlignHistoryStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { AlignResult, SequenceDoc, Topology } from '../../types';
import { projectAlignment, sliceAlignWindow } from './alignProjection';

const WINDOW = 30;
const MAX_RECORDS = 24;

/** 蛋白特有、且不在核酸 IUPAC 字母表里的字符 */
const PROTEIN_ONLY = /[EFILPQZJXO*]/;

/** 自动识别核酸 / 蛋白：出现 E/F/I/L/P/Q/Z/J/X/* 即按蛋白处理 */
function detectAlphabet(sequence: string): AlignAlphabet {
  const cleaned = sequence.toUpperCase().replace(/[^A-Z]/g, '');
  return PROTEIN_ONLY.test(cleaned) ? 'protein' : 'dna';
}

/** 长度单位：核酸 bp、蛋白 aa */
function lengthLabel(length: number, alphabet: AlignAlphabet): string {
  return `${groupThousands(length)} ${alphabet === 'protein' ? 'aa' : 'bp'}`;
}

interface MultiRecord {
  id: string;
  name: string;
  sequence: string;
  result: AlignResult | null;
  error?: string;
}

export interface MultiAlignPanelProps {
  doc: SequenceDoc;
  onToast: (message: string) => void;
}

function newId(index: number): string {
  return `multi-${Date.now()}-${index}`;
}

function recordFromRaw(raw: FastaRecordRaw, index: number): MultiRecord {
  return {
    id: newId(index),
    name: raw.name || gpT('gp.multi.defaultName', `序列 ${index + 1}`, `Sequence ${index + 1}`),
    sequence: raw.sequence.toUpperCase(),
    result: null,
  };
}

function diffLabel(result: AlignResult): string {
  return `${result.mismatchCount}/${result.insertionCount}/${result.deletionCount}`;
}

export function MultiAlignPanel(props: MultiAlignPanelProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const inputRef = useRef<HTMLInputElement>(null);
  const templateInputRef = useRef<HTMLInputElement>(null);
  const [records, setRecords] = useState<MultiRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [running, setRunning] = useState(false);
  /** 模板来源：当前文件 / 手动输入的序列 */
  const [templateMode, setTemplateMode] = useState<'doc' | 'custom'>('doc');
  const [customTemplate, setCustomTemplate] = useState('');
  /** 序列类型：自动识别 / 强制核酸 / 强制蛋白（短肽可能全部由 IUPAC 字母组成） */
  const [kindMode, setKindMode] = useState<'auto' | AlignAlphabet>('auto');

  const templateSequence =
    templateMode === 'doc'
      ? props.doc.sequence
      : customTemplate.replace(/[^A-Za-z]/g, '').toUpperCase();
  /** 自动识别模板是核酸还是蛋白；蛋白没有环状拓扑 */
  const templateAlphabet: AlignAlphabet =
    kindMode === 'auto' ? detectAlphabet(templateSequence) : kindMode;
  const templateTopology = templateMode === 'doc' ? props.doc.topology : 'linear';
  const effectiveTopology = templateAlphabet === 'protein' ? 'linear' : templateTopology;
  const templateLength = templateSequence.length;
  const templateName =
    templateMode === 'doc'
      ? props.doc.name
      : gpT('gp.multi.customTemplate', '自定义模板', 'Custom template');

  const selected = useMemo(
    () => records.find((record) => record.id === selectedId) ?? records[0] ?? null,
    [records, selectedId],
  );

  const windows = useMemo(() => {
    if (selected?.result === null || selected?.result === undefined) {
      return [];
    }
    const columns = projectAlignment(templateSequence, selected.sequence, selected.result);
    return selected.result.diffs.slice(0, 8).flatMap((diff, index) => {
      const view = sliceAlignWindow(columns, diff.refPos, diff.length, WINDOW);
      return view === null ? [] : [{ index, diff, view }];
    });
  }, [templateSequence, selected]);

  const addRecords = (raws: readonly FastaRecordRaw[]): MultiRecord[] | null => {
    if (raws.length === 0) {
      props.onToast(gpT('gp.multi.empty', '没有读到序列', 'No sequence found'));
      return null;
    }
    const incoming = raws.slice(0, MAX_RECORDS).map((raw, index) => recordFromRaw(raw, index));
    setRecords(incoming);
    setSelectedId(incoming[0]?.id ?? null);
    if (raws.length > MAX_RECORDS) {
      props.onToast(
        gpT('gp.multi.limit', `一次最多比对 ${MAX_RECORDS} 条，已取前 ${MAX_RECORDS} 条`, `Up to ${MAX_RECORDS} sequences; kept the first ${MAX_RECORDS}`),
      );
    }
    return incoming;
  };

  const handleFile = async (files: FileList | null): Promise<void> => {
    const file = files?.[0];
    if (file === undefined) {
      return;
    }
    // 压缩包：直接读包内的 FASTA，不需要用户先解压
    if (isZipName(file.name)) {
      const entries = readZip(new Uint8Array(await file.arrayBuffer()));
      if (entries === null) {
        props.onToast(gpT('gp.multi.zipFailed', '压缩包读取失败', 'Could not read the archive'));
        return;
      }
      const raws: FastaRecordRaw[] = [];
      for (const entry of entries) {
        if (!FASTA_FILE.test(entry.name)) {
          continue;
        }
        const baseName = entry.name.split('/').pop() ?? entry.name;
        const parsed = parseFastaRecords(entryText(entry));
        if (parsed.length === 0) {
          continue;
        }
        if (parsed.length === 1) {
          raws.push({ ...parsed[0], name: parsed[0].name || baseName });
        } else {
          raws.push(...parsed);
        }
      }
      const addedRecords = addRecords(raws);
      if (inputRef.current !== null) {
        inputRef.current.value = '';
      }
      if (addedRecords !== null) {
        // 选完文件立即比对，先亮「比对中…」再算
        void runAll(addedRecords);
      }
      return;
    }
    const addedRecords = addRecords(parseFastaRecords(await file.text()));
    if (inputRef.current !== null) {
      inputRef.current.value = '';
    }
    if (addedRecords !== null) {
      void runAll(addedRecords);
    }
  };

  /** 没有打开文件时，也可以直接选一个 FASTA / 压缩包当模板 */
  const handleTemplateFile = async (files: FileList | null): Promise<void> => {
    const file = files?.[0];
    if (file === undefined) {
      return;
    }
    let text = '';
    let label = file.name;
    if (isZipName(file.name)) {
      const entries = readZip(new Uint8Array(await file.arrayBuffer()));
      const first = entries?.find((entry) => FASTA_FILE.test(entry.name));
      if (first !== undefined) {
        text = entryText(first);
        label = first.name.split('/').pop() ?? first.name;
      }
    } else {
      text = await file.text();
    }
    const record = parseFastaRecords(text)[0];
    if (record === undefined || record.sequence === '') {
      props.onToast(gpT('gp.multi.templateReadFailed', '没有读到模板序列', 'No template sequence found'));
      return;
    }
    const sequence = record.sequence.toUpperCase();
    setCustomTemplate(sequence);
    setTemplateMode('custom');
    setRecords((current) => current.map((item) => ({ ...item, result: null, error: undefined })));
    props.onToast(gpT('gp.multi.templateLoaded', `已载入模板：${label}`, `Template loaded: ${label}`));
    if (templateInputRef.current !== null) {
      templateInputRef.current.value = '';
    }
    if (records.length > 0) {
      // 换模板后立即重算，与导入文件时一致
      void runAll(records, {
        sequence,
        alphabet: kindMode === 'auto' ? detectAlphabet(sequence) : kindMode,
        topology: 'linear',
        name: label,
      });
    }
  };

  const parsePaste = (): void => {
    const raws = parseFastaRecords(pasteText);
    if (raws.length === 0 && pasteText.trim().length > 0) {
      raws.push({
        name: gpT('gp.multi.pasted', '粘贴序列', 'Pasted sequence'),
        description: '',
        sequence: pasteText.replace(/[^A-Za-z]/g, '').toUpperCase(),
      });
    }
    addRecords(raws);
    setPasteOpen(false);
    setPasteText('');
  };

  const runAll = async (
    list?: readonly MultiRecord[],
    override?: { sequence: string; alphabet: AlignAlphabet; topology: Topology; name: string },
  ): Promise<void> => {
    const items = list ?? records;
    const sequence = override?.sequence ?? templateSequence;
    const alphabet = override?.alphabet ?? templateAlphabet;
    const topology = override?.topology ?? effectiveTopology;
    const name = override?.name ?? templateName;
    if (items.length === 0 || running || sequence.length === 0) {
      if (sequence.length === 0) {
        props.onToast(
          gpT('gp.multi.needTemplate', '请先输入自定义模板序列', 'Enter a custom template first'),
        );
      }
      return;
    }
    setRunning(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const next: MultiRecord[] = [];
    for (let index = 0; index < items.length; index += 1) {
      const record = items[index];
      const recordAlphabet = kindMode === 'auto' ? detectAlphabet(record.sequence) : kindMode;
      let updated: MultiRecord;
      if (recordAlphabet !== alphabet) {
        updated = {
          ...record,
          result: null,
          error: gpT(
            'gp.multi.typeMismatch',
            `类型不一致：模板为${alphabet === 'protein' ? '蛋白' : '核酸'}`,
            `Type mismatch: template is ${alphabet === 'protein' ? 'protein' : 'nucleic acid'}`,
          ),
        };
      } else {
        try {
          const result = alignPair(sequence, record.sequence, topology, {
            alphabet,
          });
          updated = {
            ...record,
            result,
            error:
              result === null
                ? gpT('gp.multi.noMatch', '未找到匹配', 'No match')
                : undefined,
          };
        } catch (error) {
          console.error('[gp:multi-align] failed', error);
          updated = {
            ...record,
            result: null,
            error: gpT('gp.multi.error', '比对失败', 'Alignment failed'),
          };
        }
      }
      next.push(updated);
      // 逐条刷新，长序列（几 kb 以上）时界面不会一直卡在「比对中」没有任何反馈
      if (items.length > 1) {
        setRecords([...next, ...items.slice(next.length)]);
        setSelectedId(updated.id);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    setRecords(next);
    setSelectedId(next.find((record) => record.result !== null)?.id ?? next[0]?.id ?? null);
    // 一次比对存成一条历史记录，里面包含本次导入的全部序列
    useMultiAlignHistoryStore.getState().add({
      templateName: name,
      templateSequence: sequence,
      templateTopology: topology,
      alphabet,
      records: next.map((record) => ({
        name: record.name,
        sequence: record.sequence,
        result: record.result,
        error: record.error,
      })),
    });
    setRunning(false);
  };

  const clear = (): void => {
    setRecords([]);
    setSelectedId(null);
    setPasteText('');
    setPasteOpen(false);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: '1 1 auto' }}>
      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', px: 2, py: 1.5 }}>
        <Box
          sx={{
            p: 1.5,
            borderRadius: 2,
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
          }}
        >
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
            {gpT('gp.multi.template', '模板', 'Template')}
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={templateMode}
            onChange={(_, value: 'doc' | 'custom' | null) => {
              if (value !== null) {
                setTemplateMode(value);
                setRecords((current) =>
                  current.map((record) => ({ ...record, result: null, error: undefined })),
                );
              }
            }}
            sx={{ mt: 0.75, mb: 0.75 }}
          >
            <ToggleButton value="doc" sx={{ px: 1.25, fontSize: 11 }}>
              {gpT('gp.multi.templateDoc', '当前文件', 'Current file')}
            </ToggleButton>
            <ToggleButton value="custom" sx={{ px: 1.25, fontSize: 11 }}>
              {gpT('gp.multi.templateCustom', '自定义序列', 'Custom sequence')}
            </ToggleButton>
          </ToggleButtonGroup>
          <Button
            size="small"
            variant="text"
            disabled={running}
            onClick={() => templateInputRef.current?.click()}
            sx={{ px: 0.5, fontSize: 11.5, minWidth: 0 }}
          >
            {gpT('gp.multi.templateFromFile', '从文件读模板（支持 zip）', 'Load template from file (zip ok)')}
          </Button>
          <Typography sx={{ fontSize: 15, fontWeight: 700 }} noWrap>
            {templateName}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {lengthLabel(templateLength, templateAlphabet)} ·{' '}
            {effectiveTopology === 'circular'
              ? gpT('gp.common.circular', '环状', 'Circular')
              : gpT('gp.common.linear', '线状', 'Linear')}{' '}
            ·{' '}
            {templateAlphabet === 'protein'
              ? gpT('gp.common.protein', '蛋白', 'Protein')
              : gpT('gp.common.nucleicAcid', '核酸', 'Nucleic acid')}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
              {gpT('gp.multi.seqType', '序列类型', 'Sequence type')}
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={kindMode}
              onChange={(_, value: 'auto' | AlignAlphabet | null) => {
                if (value !== null) {
                  setKindMode(value);
                  setRecords((current) =>
                    current.map((record) => ({ ...record, result: null, error: undefined })),
                  );
                }
              }}
            >
              <ToggleButton value="auto" sx={{ px: 1.1, fontSize: 11 }}>
                {gpT('gp.multi.seqTypeAuto', '自动', 'Auto')}
              </ToggleButton>
              <ToggleButton value="dna" sx={{ px: 1.1, fontSize: 11 }}>
                {gpT('gp.multi.seqTypeDna', '核酸', 'DNA')}
              </ToggleButton>
              <ToggleButton value="protein" sx={{ px: 1.1, fontSize: 11 }}>
                {gpT('gp.multi.seqTypeProtein', '蛋白', 'Protein')}
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>
          {templateMode === 'custom' && (
            <TextField
              multiline
              minRows={4}
              maxRows={8}
              fullWidth
              value={customTemplate}
              onChange={(event) => setCustomTemplate(event.target.value)}
              placeholder={gpT(
                'gp.multi.customHint',
                '粘贴或输入模板序列（可带 FASTA 标题行；自动识别核酸 / 蛋白）',
                'Paste or type the template sequence (FASTA header optional; DNA/protein auto-detected)',
              )}
              sx={{ mt: 1 }}
              inputProps={{ style: { fontFamily: 'var(--gp-font-mono)', fontSize: 12 } }}
            />
          )}
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.75, lineHeight: 1.5 }}>
            {gpT(
              'gp.multi.rule',
              '导入的每条序列都单独与这条模板比对，序列之间不互相比较。自动识别核酸 / 蛋白；核酸模板会同时检查正反两条链，蛋白模板按 BLOSUM62 比对。核酸与蛋白不能混比。',
              'Each imported sequence is aligned to this template independently; sequences are not compared with each other. DNA/protein is auto-detected. DNA templates check both strands; protein templates use BLOSUM62. DNA and protein cannot be mixed.',
            )}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 1, mt: 1.25, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            disabled={running}
            startIcon={<UploadFileIcon fontSize="small" />}
            onClick={() => inputRef.current?.click()}
            sx={{ minHeight: 44 }}
          >
            {gpT('gp.multi.import', '导入多序列 FASTA（核酸 / 蛋白）', 'Import multi-FASTA (DNA/protein)')}
          </Button>
          <Button
            size="small"
            variant="outlined"
            disabled={running}
            onClick={() => setPasteOpen((value) => !value)}
            sx={{ minHeight: 44 }}
          >
            {gpT('gp.multi.paste', '粘贴序列', 'Paste sequences')}
          </Button>
          <Button
            size="small"
            variant="text"
            disabled={records.length === 0}
            onClick={clear}
            sx={{ minHeight: 44 }}
          >
            {gpT('gp.common.clear', '清空', 'Clear')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            // Android 上 .fasta / .ab1 没有标准 MIME，DocumentsUI 会把它们当成 BIN，
            // 一旦按类型过滤就变成灰显点不动，因此原生端不传 accept，由代码按内容判断
            accept={Capacitor.isNativePlatform() ? undefined : '.fasta,.fa,.fna,.fas,.txt,.zip,text/plain,application/zip,chemical/seq-na-fasta'}
            hidden
            onChange={(event) => {
              void handleFile(event.target.files);
            }}
          />
          <input
            ref={templateInputRef}
            type="file"
            accept={Capacitor.isNativePlatform() ? undefined : '.fasta,.fa,.fna,.fas,.txt,.zip,application/zip'}
            hidden
            onChange={(event) => {
              void handleTemplateFile(event.target.files);
            }}
          />
        </Box>

        {pasteOpen && (
          <Box sx={{ mt: 1 }}>
            <TextField
              multiline
              minRows={4}
              fullWidth
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              placeholder={gpT('gp.multi.pasteHint', '>name\nACGT…\n>name2\nACGT…', '>name\nACGT…\n>name2\nACGT…')}
              inputProps={{ style: { fontFamily: 'var(--gp-font-mono)', fontSize: 12 } }}
            />
            <Button size="small" variant="contained" onClick={parsePaste} sx={{ mt: 0.75 }}>
              {gpT('gp.multi.parse', '解析序列', 'Parse')}
            </Button>
          </Box>
        )}

        {records.length === 0 ? (
          <Box sx={{ mt: 2, p: 2, borderRadius: 2, border: `1px dashed ${tokens.border}` }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
              {gpT('gp.multi.noQuery', '还没有导入待比对序列', 'No query sequences yet')}
            </Typography>
            <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.5, lineHeight: 1.55 }}>
              {gpT(
                'gp.multi.noQueryHint',
                '支持多记录 FASTA（核酸或蛋白）；导入后自动开始比对，每条序列都会与当前模板单独比对。',
                'Supports multi-record FASTA (DNA or protein). Alignment starts right after import; each sequence is aligned to the current template independently.',
              )}
            </Typography>
          </Box>
        ) : (
          <>
            <Typography sx={{ fontSize: 13, fontWeight: 600, mt: 1.5, mb: 0.5 }}>
              {gpT('gp.multi.list', `待比对序列（${records.length}）`, `Sequences (${records.length})`)}
            </Typography>
            <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
              {records.map((record, index) => {
                const active = selected?.id === record.id;
                return (
                  <Box
                    key={record.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(record.id)}
                    sx={{
                      px: 1.25,
                      py: 0.9,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      borderBottom: index === records.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                      bgcolor: active ? tokens.bg.surfaceAlt : 'transparent',
                      cursor: 'pointer',
                    }}
                  >
                    <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                        {record.name}
                      </Typography>
                      <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                        {lengthLabel(
                          record.sequence.length,
                          kindMode === 'auto' ? detectAlphabet(record.sequence) : kindMode,
                        )}
                        {record.error === undefined ? '' : ` · ${record.error}`}
                      </Typography>
                    </Box>
                    {record.result !== null && (
                      <Chip
                        size="small"
                        label={`${record.result.identity.toFixed(1)}%`}
                        sx={{ height: 22, fontSize: 10 }}
                      />
                    )}
                    <IconButton
                      size="small"
                      aria-label="remove"
                      onClick={(event) => {
                        event.stopPropagation();
                        setRecords((current) => current.filter((item) => item.id !== record.id));
                        if (selected?.id === record.id) {
                          setSelectedId(null);
                        }
                      }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Box>
                );
              })}
            </Box>
          </>
        )}

        {records.some((record) => record.result !== null) && (
          <Box sx={{ mt: 1.5 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.5 }}>
              {gpT('gp.multi.summary', '比对结果（均以模板为基准）', 'Results (all vs. template)')}
            </Typography>
            <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
              {records
                .filter((record) => record.result !== null)
                .map((record, index, aligned) => {
                  const result = record.result as AlignResult;
                  const active = selected?.id === record.id;
                  return (
                    <Box
                      key={record.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedId(record.id)}
                      sx={{
                        px: 1.25,
                        py: 1,
                        borderBottom:
                          index === aligned.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                        bgcolor: active ? tokens.bg.surfaceAlt : 'transparent',
                        cursor: 'pointer',
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography sx={{ flex: '1 1 auto', minWidth: 0, fontSize: 13, fontWeight: 600 }} noWrap>
                          {record.name}
                        </Typography>
                        <Chip
                          size="small"
                          label={`${result.identity.toFixed(1)}%`}
                          sx={{ height: 22, fontSize: 10 }}
                        />
                        <Chip
                          size="small"
                          variant="outlined"
                          label={
                            templateAlphabet === 'protein'
                              ? gpT('gp.common.protein', '蛋白', 'Protein')
                              : result.strand === -1
                                ? gpT('gp.common.reverse', '反向', 'Reverse')
                                : gpT('gp.common.forward', '正向', 'Forward')
                          }
                          sx={{ height: 22, fontSize: 10 }}
                        />
                      </Box>
                      <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.3 }} noWrap>
                        {lengthLabel(record.sequence.length, templateAlphabet)} ·{' '}
                        {gpT('gp.multi.coverageShort', '覆盖', 'Cov')}{' '}
                        {formatRange(result.refRange, templateLength, effectiveTopology)} ·{' '}
                        {gpT('gp.multi.diffShort', '错/插/缺', 'M/I/D')} {diffLabel(result)}
                      </Typography>
                    </Box>
                  );
                })}
            </Box>
          </Box>
        )}

        {selected !== null && selected.result !== null && windows.length > 0 && (
          <Box sx={{ mt: 1.5 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.5 }}>
              {gpT('gp.multi.detail', '差异窗口（相对模板）', 'Difference windows (vs. template)')}
            </Typography>
            {windows.map((item) => (
              <Box
                key={`${selected.id}-${item.index}`}
                sx={{
                  mb: 1,
                  p: 1,
                  borderRadius: 1.5,
                  bgcolor: tokens.bg.surface,
                  border: `1px solid ${tokens.border}`,
                  overflowX: 'auto',
                }}
              >
                <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                  {formatBase(Math.max(0, item.view.startRef), templateLength)} ·{' '}
                  {item.diff.kind}
                </Typography>
                <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
                  {item.view.refLine}
                </Typography>
                <Typography
                  sx={{
                    fontSize: 11,
                    fontFamily: 'var(--gp-font-mono)',
                    whiteSpace: 'nowrap',
                    color: tokens.diff.mismatch,
                  }}
                >
                  {item.view.symLine}
                </Typography>
                <Typography sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', whiteSpace: 'nowrap' }}>
                  {item.view.queryLine}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>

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
          disabled={records.length === 0 || running || templateLength === 0}
          onClick={() => void runAll()}
          startIcon={running ? <CircularProgress size={16} color="inherit" /> : undefined}
          sx={{ minHeight: 48 }}
        >
          {running
            ? gpT('gp.multi.running', '比对中…', 'Aligning…')
            : gpT('gp.multi.run', '开始比对（均为模板比对）', 'Align all to template')}
        </Button>
      </Box>

    </Box>
  );
}

export default MultiAlignPanel;
