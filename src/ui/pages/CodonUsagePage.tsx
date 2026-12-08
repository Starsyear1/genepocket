/**
 * 密码子使用频率表页。
 *
 * 统计口径严格由 core/codonUsage.ts 实现：仅 CDS 注释、负链反向互补、
 * join 分段、环状跨原点、含 N 密码子跳过、RSCU。本页只负责展示与导出。
 */
import DownloadIcon from '@mui/icons-material/Download';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';

import {
  AA_EN,
  codingFeaturesOf,
  codonUsageToCsv,
  computeCodonUsage,
  hasTranslation,
} from '../../core/codonUsage';
import { gpT } from '../../i18n/gp';
import { buildXlsx } from '../../core/xlsx';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette } from '../gp/gp';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';

type SortMode = 'count' | 'codon';

/** UTF-8 文本 → base64（与 native/share.ts 的导出写法一致）。 */
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 二进制 → base64（原生 Filesystem 只接受字符串）。 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 导出文件：Web 走系统分享 / Blob 下载，原生写 Cache 后唤起分享面板。 */
async function shareFile(
  data: string | Uint8Array,
  fileName: string,
  mime: string,
): Promise<void> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (!Capacitor.isNativePlatform()) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    try {
      const nav = navigator as Navigator & {
        share?: (data: { files?: File[]; title?: string }) => Promise<void>;
      };
      if (typeof nav.share === 'function') {
        const file = new File([blob], fileName, { type: mime });
        await nav.share({ files: [file], title: fileName });
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
      }
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    return;
  }
  const written = await Filesystem.writeFile({
    path: `exports/${fileName}`,
    data: typeof data === 'string' ? utf8ToBase64(data) : bytesToBase64(data),
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({ title: fileName, url: written.uri, dialogTitle: fileName });
}

/** 密码子使用频率表 */
export function CodonUsagePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const p = gpPalette(resolvedMode);
  // 订阅语言，切换语言时重渲染（gpT 不新增字典 key）
  const language = useUiStore((s) => s.language);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const doc = useDocStore((s) => s.current);
  const back = useUiStore((s) => s.back);
  const showToast = useUiStore((s) => s.showToast);
  const setTab = useUiStore((s) => s.setTab);

  const [translationOnly, setTranslationOnly] = useState(false);
  const [sort, setSort] = useState<SortMode>('count');
  /** null = 全部编码注释参与统计；否则只统计这些 Feature id */
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  /** 「导出」菜单锚点 */
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);

  const codingList = useMemo(() => (doc === null ? [] : codingFeaturesOf(doc)), [doc]);

  // 换文档时恢复「全选」
  useEffect(() => {
    setSelectedIds(null);
  }, [doc?.id]);

  const effectiveIds = useMemo(() => {
    const allIds = codingList.map((feature) => feature.id);
    if (selectedIds === null) {
      return allIds;
    }
    const allowed = new Set(allIds);
    return selectedIds.filter((id) => allowed.has(id));
  }, [codingList, selectedIds]);

  const result = useMemo(
    () =>
      doc === null
        ? null
        : computeCodonUsage(doc, { translationOnly, featureIds: effectiveIds }),
    [doc, translationOnly, effectiveIds],
  );

  const rows = useMemo(() => {
    if (result === null) return [];
    if (sort === 'codon') {
      return [...result.rows].sort((a, b) => a.codon.localeCompare(b.codon));
    }
    return result.rows;
  }, [result, sort]);

  const totalCdsCandidates = codingList.length;
  const excluded = Math.max(0, totalCdsCandidates - (result?.cdsCount ?? 0));
  const maxCount = rows.reduce((m, r) => Math.max(m, r.count), 1);

  const exportCsv = (): void => {
    if (doc === null || result === null || result.rows.length === 0) return;
    const base = doc.name.replace(/\.[^.]+$/, '');
    const fileName = `${base}_codon_usage.csv`;
    const csv = codonUsageToCsv(result, doc.name, language);
    void shareFile(csv, fileName, 'text/csv;charset=utf-8').then(
      () => showToast({ message: T('gp.codon.exported', '已导出 CSV', 'CSV exported') }),
      () => showToast({ message: T('gp.codon.exportFail', '导出失败', 'Export failed') }),
    );
  };

  const exportXlsx = (): void => {
    if (doc === null || result === null || result.rows.length === 0) return;
    const base = doc.name.replace(/\.[^.]+$/, '');
    const fileName = `${base}_codon_usage.xlsx`;
    const rows: Array<Array<string | number>> = [
      language === 'en'
        ? ['No.', 'Codon', 'Amino acid', 'Count', 'Frequency %', 'RSCU']
        : ['序号', '密码子', '氨基酸', '频数', '频率%', 'RSCU'],
      ...result.rows.map((row, index) => [
        index + 1,
        row.codon,
        language === 'en' ? (AA_EN[row.aa] ?? row.aa) : row.aaCn,
        row.count,
        Number(row.freqPct.toFixed(2)),
        row.rscu === null ? 'N/A' : Number(row.rscu.toPrecision(3)),
      ]),
    ];
    const bytes = buildXlsx({
      name: language === 'en' ? 'Codon usage' : '密码子使用',
      rows,
      colWidths: [6, 10, 12, 8, 10, 8],
    });
    void shareFile(
      bytes,
      fileName,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ).then(
      () => showToast({ message: T('gp.codon.exportedExcel', '已导出 Excel', 'Excel exported') }),
      () => showToast({ message: T('gp.codon.exportFail', '导出失败', 'Export failed') }),
    );
  };

  const cell: CSSProperties = {
    padding: '7px 10px',
    borderBottom: `1px solid ${p.border}`,
    textAlign: 'left',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: p.text,
  };
  const head: CSSProperties = {
    ...cell,
    color: p.blue,
    fontWeight: 700,
    fontSize: 11.5,
  };

  const summaryCard: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 10,
    padding: 14,
    backgroundColor: p.surface,
    border: `1px solid ${p.border}`,
    borderRadius: '12px',
    marginBottom: 12,
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: p.canvas, color: p.text }}>
      <TopBar
        title={T('gp.codon.title', '密码子使用频率表', 'Codon Usage Table')}
        subtitle={doc?.name}
        onBack={() => void back()}
      />

      {doc === null || result === null ? (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<Typography sx={{ fontSize: 40 }}>🧬</Typography>}
            title={T('gp.codon.noDoc', '请先打开序列文件', 'Open a sequence file first')}
            message={T('gp.codon.noDocBody', '密码子统计基于文档中的 CDS 注释。', 'Codon usage is computed from CDS annotations.')}
            actionLabel={T('gp.codon.openFile', '打开文件', 'Open file')}
            onAction={() => setTab('files')}
          />
        </Box>
      ) : (
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
          {/* 摘要 */}
          <Box style={summaryCard}>
            {[
              { label: T('gp.codon.summary.cds', '参与统计 CDS', 'CDS counted'), value: String(result.cdsCount) },
              { label: T('gp.codon.summary.codons', '密码子总数', 'Total codons'), value: String(result.totalCodons) },
              { label: T('gp.codon.summary.gc', 'GC%', 'GC%'), value: `${result.gcPct.toFixed(2)}%` },
            ].map((item) => (
              <Box key={item.label} sx={{ flex: '1 1 100px', minWidth: 100 }}>
                <Typography sx={{ fontSize: 11.5, color: p.sub }}>{item.label}</Typography>
                <Typography sx={{ fontSize: 20, fontWeight: 700, color: p.text, fontFamily: 'var(--gp-font-mono)' }}>
                  {item.value}
                </Typography>
              </Box>
            ))}
          </Box>

          <Typography sx={{ fontSize: 12, color: p.sub, mb: 1.5 }}>
            {T('gp.codon.candidateInfo', '候选 CDS %s 个，排除 %s 个', '%s candidate CDS, %s excluded')
              .replace('%s', String(totalCdsCandidates))
              .replace('%s', String(excluded))}
            {result.cdsNames.length > 0 && ` · ${result.cdsNames.slice(0, 4).join(', ')}${result.cdsNames.length > 4 ? ' …' : ''}`}
          </Typography>

          {/* 手动选择参与统计的氨基酸序列（CDS） */}
          {codingList.length > 0 && (
            <Box
              sx={{
                bgcolor: p.surface,
                border: `1px solid ${p.border}`,
                borderRadius: '12px',
                mb: 1.5,
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: 1.5,
                  pt: 1.25,
                  pb: 0.75,
                }}
              >
                <Typography sx={{ fontSize: 13, fontWeight: 700, color: p.text }}>
                  {T(
                    'gp.codon.selectTitle',
                    '参与统计的氨基酸序列 / CDS',
                    'Amino-acid sequences / CDS included',
                  )}
                </Typography>
                <Typography sx={{ fontSize: 11, color: p.sub }}>
                  {T(
                    'gp.codon.selectCount',
                    `已选 ${effectiveIds.length} / ${codingList.length}`,
                    `${effectiveIds.length} / ${codingList.length} selected`,
                  )}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, px: 1.25, pb: 0.75 }}>
                {[
                  {
                    label: T('gp.codon.selectAll', '全选', 'All'),
                    onClick: () => setSelectedIds(null),
                  },
                  {
                    label: T('gp.codon.invert', '反选', 'Invert'),
                    onClick: () =>
                      setSelectedIds(
                        codingList
                          .map((feature) => feature.id)
                          .filter((id) => !effectiveIds.includes(id)),
                      ),
                  },
                  {
                    label: T('gp.codon.selectNone', '全不选', 'None'),
                    onClick: () => setSelectedIds([]),
                  },
                ].map((action) => (
                  <Box
                    key={action.label}
                    component="button"
                    type="button"
                    onClick={action.onClick}
                    sx={{
                      flex: 1,
                      minHeight: 30,
                      borderRadius: '8px',
                      border: `1px solid ${p.border}`,
                      bgcolor: p.canvas,
                      color: p.blue,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {action.label}
                  </Box>
                ))}
              </Box>
              <Box sx={{ maxHeight: 210, overflowY: 'auto', overscrollBehavior: 'contain' }}>
                {codingList.map((feature) => {
                  const checked = effectiveIds.includes(feature.id);
                  const aa = hasTranslation(feature);
                  return (
                    <Box
                      key={feature.id}
                      component="button"
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          checked
                            ? effectiveIds.filter((id) => id !== feature.id)
                            : [...effectiveIds, feature.id],
                        )
                      }
                      sx={{
                        width: '100%',
                        minHeight: 42,
                        px: 1.25,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.75,
                        border: 'none',
                        borderTop: `1px solid ${p.border}`,
                        bgcolor: 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Checkbox size="small" checked={checked} tabIndex={-1} sx={{ p: 0.5 }} />
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography
                          sx={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: checked ? p.text : p.sub,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {feature.name}
                        </Typography>
                        <Typography sx={{ fontSize: 10.5, color: p.faint }}>
                          {`${feature.type.toUpperCase()} · ${feature.end - feature.start} bp · ${feature.strand === -1 ? T('gp.codon.reverse', '反向', 'Reverse') : T('gp.codon.forward', '正向', 'Forward')}`}
                        </Typography>
                      </Box>
                      {aa && (
                        <Box
                          sx={{
                            flex: '0 0 auto',
                            px: 0.75,
                            py: 0.15,
                            borderRadius: '999px',
                            bgcolor: p.blueSoft,
                            color: p.blue,
                            fontSize: 10,
                            fontWeight: 700,
                          }}
                        >
                          {T('gp.codon.aaBadge', '含氨基酸', 'AA')}
                        </Box>
                      )}
                    </Box>
                  );
                })}
              </Box>
            </Box>
          )}

          {/* 工具栏 */}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
              <Switch size="small" checked={translationOnly} onChange={(e) => setTranslationOnly(e.target.checked)} />
              <Typography sx={{ fontSize: 12.5, color: p.text }}>
                {T('gp.codon.translationOnly', '仅统计含氨基酸注释的 CDS', 'Only CDS with amino-acid annotation')}
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', gap: 0.5, bgcolor: p.surface, border: `1px solid ${p.border}`, borderRadius: '9px', p: 0.4 }}>
              {([
                { value: 'count' as const, label: T('gp.codon.sort.count', '频数降序', 'By count') },
                { value: 'codon' as const, label: T('gp.codon.sort.codon', '密码子字典序', 'By codon') },
              ]).map((opt) => (
                <Box
                  key={opt.value}
                  component="button"
                  type="button"
                  onClick={() => setSort(opt.value)}
                  sx={{
                    px: 1.2,
                    py: 0.6,
                    borderRadius: '7px',
                    border: 'none',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'var(--gp-font-ui)',
                    bgcolor: sort === opt.value ? p.blue : 'transparent',
                    color: sort === opt.value ? '#FFFFFF' : p.sub,
                  }}
                >
                  {opt.label}
                </Box>
              ))}
            </Box>

            <Box sx={{ flex: 1 }} />
            <Box
              component="button"
              type="button"
              onClick={(event) => setExportAnchor(event.currentTarget)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 8,
                border: 'none',
                fontFamily: 'var(--gp-font-ui)',
                fontSize: 13,
                fontWeight: 700,
                cursor: result.rows.length === 0 ? 'not-allowed' : 'pointer',
                backgroundColor: p.blue,
                color: '#FFFFFF',
                opacity: result.rows.length === 0 ? 0.5 : 1,
              }}
            >
              <DownloadIcon sx={{ fontSize: 16 }} />
              {T('gp.codon.export', '导出', 'Export')}
            </Box>
            <Menu
              anchorEl={exportAnchor}
              open={exportAnchor !== null}
              onClose={() => setExportAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <MenuItem
                onClick={() => {
                  setExportAnchor(null);
                  exportCsv();
                }}
              >
                {T('gp.codon.exportCsv', '导出 CSV', 'Export CSV')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setExportAnchor(null);
                  exportXlsx();
                }}
              >
                {T('gp.codon.exportXlsx', '导出 Excel (.xlsx)', 'Export Excel (.xlsx)')}
              </MenuItem>
            </Menu>
          </Box>

          {result.rows.length === 0 ? (
            <Box
              sx={{
                p: 3,
                textAlign: 'center',
                bgcolor: p.surface,
                border: `1px solid ${p.border}`,
                borderRadius: '12px',
              }}
            >
              <Typography sx={{ fontSize: 15, fontWeight: 700, color: p.danger, mb: 0.8 }}>
                {codingList.length > 0 && effectiveIds.length === 0
                  ? T('gp.codon.noSelection', '未选择要统计的 CDS', 'No CDS selected')
                  : T('gp.codon.noCds', '无 CDS 注释，无法统计', 'No CDS annotations — nothing to count')}
              </Typography>
              <Typography sx={{ fontSize: 12.5, color: p.sub, lineHeight: 1.7 }}>
                {codingList.length > 0 && effectiveIds.length === 0
                  ? T(
                      'gp.codon.noSelectionBody',
                      '请在上方「参与统计的氨基酸序列 / CDS」中勾选至少一条序列。',
                      'Tick at least one sequence in “Amino-acid sequences / CDS included” above.',
                    )
                  : translationOnly
                    ? T('gp.codon.noCdsTranslation', '没有含 /translation 氨基酸注释的 CDS。可关闭上方开关，或为 CDS 添加氨基酸注释。', 'No CDS with a /translation qualifier. Turn off the switch above or add amino-acid annotations.')
                    : T('gp.codon.noCdsBody', '仅统计 CDS（及带翻译的 tag）注释中的密码子，不会统计整条序列。启动子、终止子、ori、misc 等非编码注释不参与。', 'Only codons inside CDS (and translated tag) annotations are counted — not the whole sequence. Promoters, terminators, ori, misc and other non-coding annotations are excluded.')}
              </Typography>
            </Box>
          ) : (
            <Box sx={{ bgcolor: p.surface, border: `1px solid ${p.border}`, borderRadius: '12px', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
                <thead>
                  <tr style={{ backgroundColor: p.blueSoft }}>
                    {[
                      T('gp.codon.col.index', '序号', 'No.'),
                      T('gp.codon.col.codon', '密码子', 'Codon'),
                      T('gp.codon.col.aa', '氨基酸', 'Amino acid'),
                      T('gp.codon.col.count', '频数', 'Count'),
                      T('gp.codon.col.freq', '频率%', 'Freq%'),
                      T('gp.codon.col.rscu', 'RSCU', 'RSCU'),
                    ].map((h) => (
                      <th key={h} style={head}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.codon}>
                      <td style={cell}>{index + 1}</td>
                      <td style={{ ...cell, fontFamily: 'var(--gp-font-mono)', color: p.blue, fontWeight: 700 }}>{row.codon}</td>
                      <td style={cell}>{language === 'en' ? (AA_EN[row.aa] ?? row.aa) : row.aaCn}</td>
                      <td style={{ ...cell, padding: '7px 10px', minWidth: 110 }}>
                        <Box sx={{ position: 'relative', minWidth: 90 }}>
                          <Box
                            sx={{
                              position: 'absolute',
                              left: 0,
                              top: -3,
                              bottom: -3,
                              width: `${(row.count / maxCount) * 100}%`,
                              bgcolor: p.blueSoft,
                              borderRadius: '4px',
                            }}
                          />
                          <Box component="span" sx={{ position: 'relative', pl: 0.6, fontFamily: 'var(--gp-font-mono)' }}>
                            {row.count}
                          </Box>
                        </Box>
                      </td>
                      <td style={{ ...cell, fontFamily: 'var(--gp-font-mono)' }}>{row.freqPct.toFixed(2)}</td>
                      <td style={{ ...cell, fontFamily: 'var(--gp-font-mono)', color: row.rscu === null ? p.faint : p.text }}>
                        {row.rscu === null ? '—' : String(Number(row.rscu.toPrecision(3)))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Box>
          )}

          {/* 含 N / 简并碱基密码子单列说明 */}
          <Typography sx={{ fontSize: 11.5, color: p.sub, mt: 1.2, lineHeight: 1.7 }}>
            {T('gp.codon.skipped', '已跳过 %s 个含 N / 简并碱基的密码子（不计入总数）。', '%s codons with N / ambiguous bases skipped (excluded from total).')
              .replace('%s', String(result.skipped))}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: p.faint, mt: 0.4, lineHeight: 1.7 }}>
            {T('gp.codon.rscuHint', 'RSCU = 该密码子计数 / 同氨基酸家族平均计数；终止密码子不计算 RSCU。', 'RSCU = codon count / mean count of its amino-acid family; stop codons are excluded.')}
          </Typography>
        </Box>
      )}
    </Box>
  );
}

export default CodonUsagePage;
