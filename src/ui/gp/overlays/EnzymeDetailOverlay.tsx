/**
 * 内切酶详情（验收重点）——共 7 个分区。
 *
 * 关键点：
 * - 识别序列用 `enzyme.site` 的**真实碱基**逐格画（NcoI: CCATGG / GGTACC），
 *   绝不把 IUPAC 简并码或 overhangSeq 当成识别序列画出来。
 * - 紧凑位点卡仅在 payload.enzymeSite 存在时显示，数值全部按位点与切口偏移推导。
 * - 供应商/价格/货号/Buffer/甲基化/分类/REBASE 来自 enzymeMeta；无可靠数据显示 —。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { findSitesForEnzyme } from '../../../core/enzymes';
import {
  bufferCompositionText,
  bufferNoteText,
  bufferProfile,
  saltLabelEn,
  saltLabelZh,
  type BufferProfile,
} from '../../../core/enzymeBuffers';
import { formatBase, groupThousands } from '../../../core/format';
import { DASH, getEnzymeMeta, overhangLabel, type EnzymeMeta } from '../../../data/enzymeMeta';
import { gpT } from '../../../i18n/gp';
import type { GpEnzymeSiteRef } from '../../../store/gpOverlayStore';
import { useAnalysisStore } from '../../../store/analysisStore';
import {
  defaultSupplierUrls,
  getSupplierEntry,
  useEnzymeSupplierStore,
  type SupplierName,
} from '../../../store/enzymeSupplierStore';
import {
  hasVendorData,
  vendorProducts,
  type VendorProduct,
} from '../../../data/enzymeVendors';
import { manualFileName } from '../../../core/manualNaming';
import { manualFor, useEnzymeManualStore } from '../../../store/enzymeManualStore';
import { downloadVendorPdf, viewLocalFile } from '../../../native/fileTools';
import { useDocStore } from '../../../store/docStore';
import { useUiStore } from '../../../store/uiStore';
import { closeOverlay, jumpToBase, openOverlay } from './actions';
import {
  GpCard,
  GpChip,
  GpFieldGrid,
  GpLink,
  GpRow,
  GpSection,
  GpSegmented,
  GpSwitchRow,
  OverlayFrame,
  useGpPalette,
} from './ui';

export interface EnzymeDetailOverlayProps {
  enzymeName: string;
  enzymeSite?: GpEnzymeSiteRef | null;
}

/** 供应商字段清洗：空值 / 纯数字（部分抓取字段串位）回落到本地数据 */
function vendorText(value: string | undefined | null, fallback: string): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  const text = value.trim();
  if (text.length === 0 || /^[\d.]+$/.test(text)) {
    return fallback;
  }
  return text;
}

interface VendorGroup {
  label: string;
  products: VendorProduct[];
}

/** 产品形态标签：NEB 的 HF / 常规、Thermo 的 FastDigest / 常规、愚公的 LightNing / 常规等 */
function vendorGroupLabel(item: VendorProduct, lang: 'zh' | 'en'): string {
  const type = item.productType;
  if (/HF/i.test(item.formName) || /\bHF\b/i.test(type)) {
    return 'HF';
  }
  if (/LightNing/i.test(type)) {
    return 'LightNing';
  }
  if (/FastDigest/i.test(type)) {
    return 'FastDigest';
  }
  if (/Conventional|常规/i.test(type)) {
    return lang === 'zh' ? '常规' : 'Conventional';
  }
  if (/ADCF/i.test(type)) {
    return 'ADCF';
  }
  if (/GMP/i.test(type)) {
    return 'GMP';
  }
  if (/切刻/.test(type)) {
    return lang === 'zh' ? '切刻' : 'Nickase';
  }
  if (/归位/.test(type)) {
    return lang === 'zh' ? '归位' : 'Homing';
  }
  return type.length > 0 ? type : lang === 'zh' ? '产品' : 'Product';
}

const GROUP_ORDER = ['常规', 'Conventional', 'HF', 'FastDigest', 'LightNing', 'ADCF', 'GMP', '切刻', 'Nickase', '归位', 'Homing'];

/** 同一产品形态下的不同货号/规格合并为一组，规格与价格表里逐行列出 */
function groupVendorProducts(products: readonly VendorProduct[], lang: 'zh' | 'en'): VendorGroup[] {
  const map = new Map<string, VendorGroup>();
  for (const product of products) {
    const label = vendorGroupLabel(product, lang);
    const existing = map.get(label);
    if (existing === undefined) {
      map.set(label, { label, products: [product] });
    } else {
      existing.products.push(product);
    }
  }
  return [...map.values()].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a.label);
    const ib = GROUP_ORDER.indexOf(b.label);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

/** 识别 / 切割位点示意图：5′/3′ 双链 + 黄色真实碱基方块 + 红色切口折线 */
function RecognitionDiagram({ meta }: { meta: EnzymeMeta }): JSX.Element {
  const p = useGpPalette();
  const chars = meta.site === DASH ? [] : meta.site.split('');
  const bottom = meta.siteComplement === DASH ? [] : meta.siteComplement.split('');
  // IIS 型酶（BsaI、FokI 等）切口在识别序列之外：序列外补 N 格，
  // 让上、下链切口画在真实位置，而不是被钳在识别序列边缘。
  const start = Math.min(0, meta.cutTop, meta.cutBottomAbs);
  const end = Math.max(chars.length, meta.cutTop, meta.cutBottomAbs);
  const positions =
    chars.length > 0
      ? Array.from({ length: Math.max(1, end - start) }, (_, k) => start + k)
      : [0];
  const cw = 26;
  const gap = 3;
  const pad = 30;
  const width = pad * 2 + positions.length * (cw + gap);
  const topY = 22;
  const botY = 60;
  const cellH = 26;
  const cutPos = (offset: number): number =>
    Math.min(width - 6, Math.max(6, pad + (offset - start) * (cw + gap)));
  const topCut = cutPos(meta.cutTop);
  const botCut = cutPos(meta.cutBottomAbs);

  return (
    <svg width="100%" viewBox={`0 0 ${width} 104`} style={{ maxWidth: 420, display: 'block', margin: '0 auto' }}>
      <text x={2} y={topY + cellH / 2 + 4} fontSize={11} fill={p.sub}>5′</text>
      <text x={2} y={botY + cellH / 2 + 4} fontSize={11} fill={p.sub}>3′</text>
      {positions.map((pos, i) => {
        const inSite = pos >= 0 && pos < chars.length;
        return (
          <g key={`t${pos}`}>
            <rect
              x={pad + i * (cw + gap)}
              y={topY}
              width={cw}
              height={cellH}
              rx={5}
              fill={inSite ? p.yellowBar : p.sub}
              fillOpacity={inSite ? 0.55 : 0.16}
              stroke={inSite ? p.yellowBar : p.sub}
              strokeOpacity={inSite ? 1 : 0.35}
            />
            <text
              x={pad + i * (cw + gap) + cw / 2}
              y={topY + cellH / 2 + 4.5}
              fontSize={13}
              fontWeight={700}
              textAnchor="middle"
              fill={inSite ? p.text : p.sub}
              fontFamily="var(--gp-font-mono, monospace)"
            >
              {inSite ? chars[pos] : 'N'}
            </text>
          </g>
        );
      })}
      {positions.map((pos, i) => {
        const inSite = pos >= 0 && pos < bottom.length;
        return (
          <g key={`b${pos}`}>
            <rect
              x={pad + i * (cw + gap)}
              y={botY}
              width={cw}
              height={cellH}
              rx={5}
              fill={inSite ? p.yellowBar : p.sub}
              fillOpacity={inSite ? 0.35 : 0.16}
              stroke={inSite ? p.yellowBar : p.sub}
              strokeOpacity={inSite ? 1 : 0.35}
            />
            <text
              x={pad + i * (cw + gap) + cw / 2}
              y={botY + cellH / 2 + 4.5}
              fontSize={13}
              fontWeight={700}
              textAnchor="middle"
              fill={inSite ? p.text : p.sub}
              fontFamily="var(--gp-font-mono, monospace)"
            >
              {inSite ? bottom[pos] : 'N'}
            </text>
          </g>
        );
      })}
      {/* 红色切口折线：上链切口 → 错位 → 下链切口 */}
      <path
        d={`M ${topCut} ${topY - 4} L ${topCut} ${topY + cellH + 6} L ${botCut} ${topY + cellH + 6} L ${botCut} ${botY + cellH + 4}`}
        stroke={p.red}
        strokeWidth={2}
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx={topCut} cy={topY - 4} r={2.6} fill={p.red} />
      <circle cx={botCut} cy={botY + cellH + 4} r={2.6} fill={p.red} />
      <text x={width - 2} y={topY + cellH / 2 + 4} fontSize={11} fill={p.sub} textAnchor="end">3′</text>
      <text x={width - 2} y={botY + cellH / 2 + 4} fontSize={11} fill={p.sub} textAnchor="end">5′</text>
    </svg>
  );
}

/** 紧凑位点卡（官方 enzyme-sites.webp 样式） */
function CompactSiteCard({ meta, site, seqLength }: { meta: EnzymeMeta; site: GpEnzymeSiteRef; seqLength: number }): JSX.Element {
  const p = useGpPalette();
  const kv = (label: string, value: string): JSX.Element => (
    <Box sx={{ display: 'flex', gap: 0.5, fontSize: 12, minWidth: 0 }}>
      <Box component="span" sx={{ color: p.sub, whiteSpace: 'nowrap' }}>{label}:</Box>
      <Box component="span" sx={{ color: p.text, fontFamily: 'var(--gp-font-mono, monospace)', wordBreak: 'break-all' }}>{value}</Box>
    </Box>
  );
  const pos = seqLength > 0 ? formatBase(site.start, seqLength) : groupThousands(site.start + 1);
  const topCut = seqLength > 0 ? formatBase(site.start + meta.cutTop, seqLength) : groupThousands(site.start + meta.cutTop + 1);
  const botCut = seqLength > 0 ? formatBase(site.start + meta.cutBottomAbs, seqLength) : groupThousands(site.start + meta.cutBottomAbs + 1);
  const strand = site.strand === 1
    ? gpT('gp.enzyme.forward', 'forward', 'forward')
    : gpT('gp.enzyme.reverse', 'reverse', 'reverse');

  return (
    <GpCard>
      <Typography sx={{ fontSize: 14, fontWeight: 700, color: p.red, mb: 0.75 }}>{meta.name}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '3px 14px' }}>
        {kv(gpT('gp.enzyme.position', 'Position', 'Position'), pos)}
        {kv(gpT('gp.enzyme.sequence', 'Sequence', 'Sequence'), meta.site)}
        {kv(gpT('gp.enzyme.strand', 'Strand', 'Strand'), strand)}
        {kv(gpT('gp.enzyme.topCut', 'Top cut', 'Top cut'), topCut)}
        {kv(gpT('gp.enzyme.bottomCut', 'Bottom cut', 'Bottom cut'), botCut)}
        {kv(gpT('gp.enzyme.overhangType', '突出端类型', 'Overhang type'), overhangLabel(meta.overhang))}
      </Box>
    </GpCard>
  );
}

/** 分类关系：一行（ⓘ + 标签 + 蓝色酶名链接） */
function RelationRow({ label, names }: { label: string; names: readonly string[] }): JSX.Element {
  const p = useGpPalette();
  const none = gpT('gp.enzyme.none', '无', 'None');
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.5 }}>
      <Box sx={{ flex: '0 0 96px', fontSize: 12.5, color: p.sub }}>
        ⓘ {label}
      </Box>
      <Box sx={{ flex: 1, fontSize: 12.5, wordBreak: 'break-word' }}>
        {names.length === 0 ? (
          <Box component="span" sx={{ color: p.faint }}>{none}</Box>
        ) : (
          names.map((n, i) => (
            <Box component="span" key={`${n}-${i}`}>
              {i > 0 && <Box component="span" sx={{ color: p.faint }}>, </Box>}
              <Box
                component="span"
                role="button"
                tabIndex={0}
                onClick={() => openOverlay('enzyme', { enzymeName: n })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') openOverlay('enzyme', { enzymeName: n });
                }}
                sx={{ color: p.blue, cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
              >
                {n}
              </Box>
            </Box>
          ))
        )}
      </Box>
    </Box>
  );
}

/** 内切酶详情 */
export function EnzymeDetailOverlay(props: EnzymeDetailOverlayProps): JSX.Element {
  const p = useGpPalette();
  const name = props.enzymeName || DASH;
  const meta = useMemo(() => getEnzymeMeta(name), [name]);
  const doc = useDocStore((s) => s.current);
  const selectedEnzymes = useAnalysisStore((s) => s.selectedEnzymes);
  const toggleSelectedEnzyme = useAnalysisStore((s) => s.toggleSelectedEnzyme);
  const overrides = useEnzymeSupplierStore((s) => s.overrides);
  const showToast = useUiStore((s) => s.showToast);
  const language = useUiStore((s) => s.language);
  const manualsMap = useEnzymeManualStore((s) => s.manuals);
  const addManual = useEnzymeManualStore((s) => s.add);
  const entry = useMemo(() => {
    const custom = overrides[name];
    return custom ?? getSupplierEntry(name);
    // overrides 变化时重新计算（getSupplierEntry 为命令式读取）
  }, [name, overrides]);
  const [supplier, setSupplier] = useState<SupplierName>(entry.supplier);
  const [variant, setVariant] = useState(0);
  const [downloadingManual, setDownloadingManual] = useState(false);
  const [bufferDetail, setBufferDetail] = useState<{
    name: string;
    activity: string;
    profile: BufferProfile;
  } | null>(null);

  useEffect(() => {
    setSupplier(entry.supplier);
  }, [entry.supplier, name]);

  const products = useMemo(() => vendorProducts(name), [name]);
  const supplierProducts = products[supplier] ?? [];
  const groups = useMemo(() => groupVendorProducts(supplierProducts, language), [supplierProducts, language]);
  const group = groups[variant] ?? null;
  const product: VendorProduct | null = group?.products[0] ?? null;

  /** 当前形态的说明书链接：一个产品页面只取一个下载地址 */
  const groupPdfUrl = useMemo(() => {
    const urls = (group?.products ?? [])
      .map((item) => (item.pdfUrl ?? '').trim())
      .filter((url) => url.length > 0);
    return urls[0] ?? null;
  }, [group]);

  /** 当前供应商 + 形态已保存的说明书（官网下载 / 用户导入） */
  const currentManual = useMemo(() => {
    if (group === null) {
      return null;
    }
    return manualFor(name, supplier, group.label, groupPdfUrl);
    // manualsMap 变化时刷新
  }, [manualsMap, name, supplier, group, groupPdfUrl]);

  useEffect(() => {
    setVariant(0);
  }, [supplier, name]);

  /** 无任何供应商数据 / 摘录 → 打开时提示 1.8 秒「数据更新失败」警告 */
  const noData =
    !hasVendorData(name) &&
    meta.catalog.length === 0 &&
    meta.buffers.length === 0 &&
    entry.text.trim().length === 0;
  const [warn, setWarn] = useState(false);
  useEffect(() => {
    if (!noData) {
      return undefined;
    }
    setWarn(true);
    const timer = window.setTimeout(() => setWarn(false), 1800);
    return () => window.clearTimeout(timer);
  }, [noData, name]);

  /** 供应商网页：优先按当前产品形态取链接（HF / 常规 / LightNing / ADCF 不混用） */
  const supplierUrls = useMemo(() => {
    const fromGroup = [
      ...new Set(
        (group?.products ?? [])
          .map((item) => item.url.trim())
          .filter((url) => url.length > 0),
      ),
    ];
    if (fromGroup.length > 0) {
      return fromGroup;
    }
    const base = supplier === entry.supplier ? entry.urls : defaultSupplierUrls(name, supplier);
    return [...new Set(base.filter((url) => url.trim().length > 0))];
  }, [group, supplier, entry.urls, entry.supplier, name]);

  /** 同组产品的第一个非空字段（合并规格后仍能显示酶学特性） */
  const groupField = (key: 'reactionTemperature' | 'reactionTime' | 'heatInactivation' | 'methylation' | 'pricePerReaction'): string => {
    for (const item of group?.products ?? []) {
      const value = item[key].trim();
      if (value.length > 0 && !/^[\d.]+$/.test(value)) {
        return value;
      }
    }
    return '';
  };

  /**
   * 官网 / PDF 解析出来的数据（用户读取供应商网页、粘贴文本或导入 PDF 后保存）。
   * 优先级：官网/PDF 解析 > 内置供应商产品 > REBASE 基础数据。
   */
  const parsed = useMemo(() => {
    if (entry.parsed === null) {
      return null;
    }
    // 解析结果属于该酶；供应商一致或该供应商没有内置数据时都采用
    if (entry.supplier === supplier || supplierProducts.length === 0) {
      return entry.parsed;
    }
    return null;
  }, [entry.parsed, entry.supplier, supplier, supplierProducts.length]);

  /**
   * Buffer 活性列表。未收录该供应商 Buffer 数据时显示 —，不回落到 NEB 的
   * REBASE 默认值（否则 Takara / 愚公页面会出现 NEBuffer 2.1 这类误导信息）。
   */
  const buffers = useMemo(() => {
    if (parsed !== null && parsed.buffers.length > 0) {
      return parsed.buffers;
    }
    const productBuffers = group?.products.find((item) => item.buffers.length > 0)?.buffers ?? [];
    if (productBuffers.length > 0) {
      return productBuffers;
    }
    return supplier === 'NEB' ? meta.buffers : [];
  }, [group, meta.buffers, parsed, supplier]);

  const dataSource = parsed !== null
    ? gpT('gp.enzyme.sourceOfficial', '官网数据', 'Vendor data')
    : supplierProducts.length > 0
      ? gpT('gp.enzyme.sourceBuiltin', '内置数据', 'Built-in data')
      : gpT('gp.enzyme.sourceRebase', 'REBASE 数据', 'REBASE data');

  const catalogRows = useMemo(() => {
    const rows: Array<{ catalog: string; size: string; price: string; per: string }> = [];
    if (parsed !== null && (parsed.catalog !== null || parsed.spec !== null || parsed.price !== null)) {
      rows.push({
        catalog: parsed.catalog ?? DASH,
        size: parsed.spec ?? DASH,
        price: parsed.price === null ? DASH : `¥${parsed.price}`,
        per: gpT('gp.enzyme.fromOfficial', '官网/说明书', 'Vendor/PDF'),
      });
    }
    if (group !== null) {
      const seen = new Set<string>();
      for (const item of group.products) {
        const key = `${item.catalogNumber}|${item.spec}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        rows.push({
          catalog: item.catalogNumber,
          size: item.spec,
          price: item.catalogPrice,
          per: item.pricePerReaction,
        });
      }
      return rows;
    }
    if (rows.length > 0) {
      return rows;
    }
    return meta.catalog.map((item) => ({ catalog: item.catalog, size: item.size, price: item.price, per: '' }));
  }, [group, meta.catalog, parsed]);

  /** 查看已保存的说明书（系统 PDF 阅读器） */
  const viewManual = async (path: string): Promise<void> => {
    const ok = await viewLocalFile(path, 'application/pdf');
    if (!ok) {
      showToast({
        message: gpT(
          'gp.enzyme.noPdfViewer',
          '未找到可打开 PDF 的应用，请安装 PDF 阅读器',
          'No PDF viewer found; install one to open the file',
        ),
      });
    }
  };

  /** 下载当前形态的说明书：文件名 = 酶-供应商-形态-说明书.pdf，重复下载直接覆盖 */
  const downloadManual = async (): Promise<void> => {
    if (group === null || groupPdfUrl === null || downloadingManual) {
      return;
    }
    const fileName = manualFileName(name, supplier, group.label);
    setDownloadingManual(true);
    try {
      const result = await downloadVendorPdf(groupPdfUrl, fileName, true, name);
      if (result.ok && result.path !== undefined) {
        addManual({
          enzyme: name,
          path: result.path,
          fileName,
          source: 'vendor',
          url: groupPdfUrl,
          supplier,
          variant: group.label,
          spec: group.products
            .map((item) => item.spec.trim())
            .filter((item) => item.length > 0)
            .join(' / '),
        });
        showToast({
          message: gpT(
            'gp.enzyme.pdfDownloaded',
            `说明书已下载：${fileName}`,
            `Manual downloaded: ${fileName}`,
          ),
        });
      } else {
        showToast({
          message: gpT(
            'gp.enzyme.pdfDownloadFailed',
            '说明书下载失败，请检查网络后重试',
            'Download failed; check the network and retry',
          ),
        });
      }
    } finally {
      setDownloadingManual(false);
    }
  };

  const sites = useMemo(() => {
    if (doc === null || meta.enzyme === null) {
      return [];
    }
    return findSitesForEnzyme(doc.sequence, meta.enzyme, doc.topology);
  }, [doc, meta.enzyme]);

  const title = (
    <Box component="span" sx={{ color: p.red }}>{name}</Box>
  );

  return (
    <OverlayFrame
      kind="full"
      onClose={closeOverlay}
      centerTitle
      title={title}
      subtitle={gpT('gp.enzyme.title', '限制性内切酶信息', 'Restriction enzyme information')}
    >
      {/* 无数据警告：1.8 秒后自动消失 */}
      {warn && (
        <Box
          role="alert"
          sx={{
            mb: 1.5,
            px: 1.5,
            py: 1,
            borderRadius: '10px',
            border: `1px solid ${p.red}`,
            bgcolor: p.canvas,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
          }}
        >
          <Box component="span" sx={{ fontSize: 16, lineHeight: 1 }}>⚠️</Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700, color: p.red }}>
              {gpT('gp.enzyme.dataFailed', '数据更新失败', 'Data update failed')}
            </Typography>
            <Typography sx={{ fontSize: 11.5, color: p.sub }}>
              {gpT(
                'gp.enzyme.dataFailedHint',
                '该酶暂无供应商数据；可在下方打开供应商网页或到「设置 → 酶库数据管理」手动补充。',
                'No supplier data yet. Open the supplier page below or add it in Settings → Enzyme data manager.',
              )}
            </Typography>
          </Box>
        </Box>
      )}

      {/* 紧凑位点卡：仅在具体位点存在时显示 */}
      {props.enzymeSite != null && (
        <Box sx={{ mb: 2 }}>
          <CompactSiteCard meta={meta} site={props.enzymeSite} seqLength={doc?.seqLength ?? 0} />
        </Box>
      )}

      {/* 分区 1：识别 / 切割位点 */}
      <GpSection title={gpT('gp.enzyme.recognition', '识别 / 切割位点', 'Recognition / cleavage site')}>
        <RecognitionDiagram meta={meta} />
        <Typography sx={{ fontSize: 11.5, color: p.sub, textAlign: 'center', mt: 0.5 }}>
          {gpT('gp.enzyme.typeLabel', '类型', 'Type')}: {overhangLabel(meta.overhang)}
          {meta.overhangSeq !== '' ? ` · ${meta.overhangSeq}` : ''}
        </Typography>
      </GpSection>

      {/* 分区 2：供应商酶学特性 */}
      <GpSection title={gpT('gp.enzyme.supplier', '供应商酶学特性', 'Supplier enzymatic properties')}>
        <GpSegmented<SupplierName>
          options={[
            { value: 'NEB', label: 'NEB' },
            { value: 'Thermo', label: 'Thermo' },
            { value: 'Takara', label: 'Takara' },
            { value: 'Yugong', label: gpT('gp.enzyme.yugong', '愚公', 'Yugong') },
          ]}
          value={supplier}
          onChange={setSupplier}
          fullWidth
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
          {groups.length > 0 ? (
            groups.map((item, i) => (
              <GpChip
                key={item.label}
                tone={i === variant ? 'red' : 'outline'}
                onClick={() => setVariant(i)}
              >
                {item.label}
              </GpChip>
            ))
          ) : (
            <GpChip tone="outline">{DASH}</GpChip>
          )}
        </Box>
        <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography sx={{ fontSize: 15, fontWeight: 700, color: p.red }}>{meta.name}</Typography>
          <Typography sx={{ fontSize: 13, color: p.sub }}>
            {group?.label ?? DASH}
          </Typography>
          <GpChip tone={parsed !== null ? 'red' : 'outline'}>{dataSource}</GpChip>
        </Box>
        <Box sx={{ mt: 1.5 }}>
          <GpFieldGrid
            items={[
              {
                label: gpT('gp.enzyme.reactionTemp', '反应温度', 'Reaction temperature'),
                value: vendorText(
                  parsed?.reactionTemp ?? groupField('reactionTemperature'),
                  meta.reactionTemp,
                ),
              },
              {
                label: gpT('gp.enzyme.reactionTime', '反应时间', 'Reaction time'),
                value: vendorText(
                  parsed?.reactionTime ?? groupField('reactionTime'),
                  meta.reactionTime,
                ),
              },
              {
                label: gpT('gp.enzyme.inactivation', '热失活温度', 'Heat inactivation'),
                value: vendorText(
                  parsed?.inactivation ?? groupField('heatInactivation'),
                  meta.inactivation,
                ),
              },
              {
                label: gpT('gp.enzyme.pricePerRxn', '单次反应价格', 'Price per reaction'),
                value:
                  parsed?.price != null && parsed.price.length > 0
                    ? `¥${parsed.price}`
                    : groupField('pricePerReaction') || meta.pricePerRxn,
              },
            ]}
          />
        </Box>
        {supplierProducts.length === 0 && (
          <Typography sx={{ fontSize: 11, color: p.faint, mt: 1 }}>
            {gpT(
              'gp.enzyme.noBuiltin',
              `${supplier} 暂无内置产品数据；可在酶库数据管理中读取或粘贴供应商网页补充。`,
              `No built-in ${supplier} product data. Read or paste the supplier page in the enzyme data manager.`,
            )}
          </Typography>
        )}
      </GpSection>

      {/* 分区 3：各 Buffer 活性（紧凑卡片；点击已公开配方的 Buffer 看详情） */}
      <GpSection title={gpT('gp.enzyme.bufferActivity', '各 Buffer 活性', 'Buffer activity')} card={false}>
        {buffers.length === 0 ? (
          <GpCard>
            <Typography sx={{ fontSize: 13, color: p.faint }}>{DASH}</Typography>
          </GpCard>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
            {buffers.map((b) => {
              const profile = bufferProfile(supplier, b.name);
              const detail =
                profile !== null &&
                !/未公开|not (?:public|available|disclosed)/i.test(
                  bufferCompositionText(profile, language),
                )
                  ? { name: b.name, activity: b.activity, profile }
                  : null;
              return (
                <GpCard key={b.name}>
                  <Box
                    role={detail !== null ? 'button' : undefined}
                    tabIndex={detail !== null ? 0 : undefined}
                    onClick={detail !== null ? () => setBufferDetail(detail) : undefined}
                    onKeyDown={
                      detail !== null
                        ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              setBufferDetail(detail);
                            }
                          }
                        : undefined
                    }
                    sx={{ cursor: detail !== null ? 'pointer' : 'default' }}
                  >
                    <Typography sx={{ fontSize: 12, color: p.sub }}>{b.name}</Typography>
                    <Typography sx={{ fontSize: 17, fontWeight: 700, color: b.activity === '100%' ? p.blue : p.text }}>
                      {b.activity}
                    </Typography>
                  </Box>
                </GpCard>
              );
            })}
          </Box>
        )}
      </GpSection>

      <Dialog
        open={bufferDetail !== null}
        onClose={() => setBufferDetail(null)}
        fullWidth
        maxWidth="xs"
        PaperProps={{ sx: { fontFamily: 'Arial, Helvetica, sans-serif' } }}
      >
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700, pb: 0.5, fontFamily: 'Arial, Helvetica, sans-serif' }}>
          {bufferDetail?.name}
        </DialogTitle>
        <DialogContent>
          {bufferDetail !== null && (
            <>
              <Typography
                sx={{
                  fontSize: 12.5,
                  color: p.sub,
                  mb: 0.75,
                  fontFamily: 'Arial, Helvetica, sans-serif',
                }}
              >
                {language === 'zh'
                  ? saltLabelZh(bufferDetail.profile.salt)
                  : saltLabelEn(bufferDetail.profile.salt)}
                {' · '}
                {bufferNoteText(bufferDetail.profile, language)}
              </Typography>
              <Box
                sx={{
                  fontSize: 12.5,
                  lineHeight: 1.75,
                  fontFamily: 'Arial, Helvetica, sans-serif',
                  wordBreak: 'break-word',
                  color: p.text,
                }}
              >
                {bufferCompositionText(bufferDetail.profile, language)
                  .split(/[,，]\s*/)
                  .filter((line) => line.trim().length > 0)
                  .map((line, index) => (
                    <Box key={`${index}-${line}`}>{line}</Box>
                  ))}
              </Box>
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 1.5 }}>
          <Button onClick={() => setBufferDetail(null)} sx={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
            {gpT('gp.common.close', '关闭', 'Close')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* 分区 4：甲基化信息 */}
      <GpSection title={gpT('gp.enzyme.methylation', '甲基化信息', 'Methylation sensitivity')}>
        {parsed !== null &&
        (parsed.methylation.dam !== null ||
          parsed.methylation.dcm !== null ||
          parsed.methylation.cpg !== null) ? (
          <>
            <GpRow
              label={gpT('gp.enzyme.dam', 'dam甲基化', 'dam methylation')}
              value={parsed.methylation.dam ?? DASH}
            />
            <GpRow
              label={gpT('gp.enzyme.dcm', 'dcm甲基化', 'dcm methylation')}
              value={parsed.methylation.dcm ?? DASH}
            />
            <GpRow
              label={gpT('gp.enzyme.cpg', 'CpG甲基化', 'CpG methylation')}
              value={parsed.methylation.cpg ?? DASH}
            />
          </>
        ) : groupField('methylation').length > 0 ? (
          <Typography sx={{ fontSize: 12, lineHeight: 1.7, color: p.text, wordBreak: 'break-word' }}>
            {groupField('methylation')}
          </Typography>
        ) : (
          <>
            <GpRow
              label={gpT('gp.enzyme.dam', 'dam甲基化', 'dam methylation')}
              value={meta.methylation?.dam ?? DASH}
            />
            <GpRow
              label={gpT('gp.enzyme.dcm', 'dcm甲基化', 'dcm methylation')}
              value={meta.methylation?.dcm ?? DASH}
            />
            <GpRow
              label={gpT('gp.enzyme.cpg', 'CpG甲基化', 'CpG methylation')}
              value={meta.methylation?.cpg ?? DASH}
            />
          </>
        )}
      </GpSection>

      {/* 分区 5：规格与价格 */}
      <GpSection title={gpT('gp.enzyme.specs', '规格与价格', 'Specifications & pricing')}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr 1.2fr 1fr',
            fontSize: 12,
            borderBottom: `1px solid ${p.border}`,
            pb: 0.75,
            mb: 0.25,
            color: p.sub,
            fontWeight: 700,
          }}
        >
          <Box>{gpT('gp.enzyme.catalog', '货号', 'Catalog #')}</Box>
          <Box>{gpT('gp.enzyme.size', '规格', 'Size')}</Box>
          <Box>{gpT('gp.enzyme.listPrice', '目录价', 'List price')}</Box>
        </Box>
        {catalogRows.length === 0 ? (
          <Box sx={{ py: 1, fontSize: 13, color: p.faint }}>{DASH}</Box>
        ) : (
          catalogRows.map((c) => (
            <Box
              key={`${c.catalog}-${c.size}`}
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.2fr 1fr',
                fontSize: 12.5,
                py: 0.6,
                borderBottom: `1px solid ${p.border}`,
                color: p.text,
              }}
            >
              <Box sx={{ fontFamily: 'var(--gp-font-mono, monospace)' }}>{c.catalog || DASH}</Box>
              <Box>{c.size || DASH}</Box>
              <Box>
                <Box>{c.price || DASH}</Box>
                {c.per.length > 0 && (
                  <Box sx={{ fontSize: 10.5, color: p.sub, mt: 0.25 }}>{c.per}</Box>
                )}
              </Box>
            </Box>
          ))
        )}
        <Box sx={{ mt: 1.25, display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography component="span" sx={{ fontSize: 12.5, color: p.sub }}>
            {gpT('gp.enzyme.vendorUrl', '供应商网页', 'Vendor website')}
          </Typography>
          {supplierUrls.length === 0 ? (
            <Typography component="span" sx={{ fontSize: 12, color: p.faint }}>{DASH}</Typography>
          ) : (
            supplierUrls.map((url) => <GpLink key={url} href={url} />)
          )}
        </Box>
        <Box sx={{ mt: 1, display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography component="span" sx={{ fontSize: 12.5, color: p.sub }}>
            {gpT('gp.enzyme.manualPdf', '说明书 PDF', 'Manual PDF')}
          </Typography>
          {currentManual !== null ? (
            <GpChip tone="red" onClick={() => void viewManual(currentManual.path)}>
              {gpT('gp.enzyme.pdfView', '查看说明书', 'View manual')}
            </GpChip>
          ) : groupPdfUrl !== null ? (
            <GpChip tone="red" onClick={() => void downloadManual()}>
              {downloadingManual
                ? gpT('gp.enzyme.pdfDownloading', '下载中…', 'Downloading…')
                : gpT('gp.enzyme.pdfDownload', '下载说明书', 'Download manual')}
            </GpChip>
          ) : (
            <Typography component="span" sx={{ fontSize: 12, color: p.faint }}>{DASH}</Typography>
          )}
        </Box>
        {entry.text.trim().length > 0 && (
          <Box
            sx={{
              mt: 1,
              px: 1,
              py: 0.75,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              bgcolor: p.canvas,
              maxHeight: 96,
              overflowY: 'auto',
            }}
          >
            <Typography sx={{ fontSize: 11, color: p.sub, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {entry.text.slice(0, 600)}
              {entry.text.length > 600 ? '…' : ''}
            </Typography>
          </Box>
        )}
      </GpSection>

      {/* 分区 6：分类关系 */}
      <GpSection title={gpT('gp.enzyme.relations', '分类关系', 'Classification')}>
        <RelationRow label={gpT('gp.enzyme.isoschizomer', '同裂酶', 'Isoschizomer')} names={meta.isoschizomer} />
        <RelationRow label={gpT('gp.enzyme.isoschizomerSame', '等裂酶', 'Isoschizomer (same cut)')} names={meta.isoschizomerSame} />
        <RelationRow label={gpT('gp.enzyme.neoschizomer', '新裂酶', 'Neoschizomer')} names={meta.neoschizomer} />
        <RelationRow label={gpT('gp.enzyme.isocaudomer', '同尾酶', 'Isocaudomer')} names={meta.isocaudomer} />
      </GpSection>

      {/* 分区 7：数据库链接（只保留网址） */}
      <GpSection title={gpT('gp.enzyme.dbId', '数据库链接', 'Database link')}>
        <GpRow
          label={gpT('gp.enzyme.dbUrl', '链接', 'Link')}
          value={<GpLink href={`https://rebase.neb.com/rebase/enz/${encodeURIComponent(name)}.html`} />}
        />
      </GpSection>

      {/* 底部：本系列全部位点 + 轨道开关 */}
      <GpSection
        title={gpT('gp.enzyme.sitesInDoc', '本系列位点', 'Sites in this series')}
        right={
          <Typography sx={{ fontSize: 11.5, color: p.sub }}>
            {groupThousands(sites.length)} {gpT('gp.common.units', '个', 'sites')}
          </Typography>
        }
      >
        {sites.length === 0 ? (
          <Typography sx={{ fontSize: 12.5, color: p.faint }}>{DASH}</Typography>
        ) : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {sites.slice(0, 120).map((s, i) => (
              <Box
                key={`${s.siteStart}-${s.strand}-${i}`}
                role="button"
                tabIndex={0}
                onClick={() => jumpToBase(s.siteStart)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') jumpToBase(s.siteStart);
                }}
                sx={{
                  px: 1,
                  py: 0.5,
                  minWidth: 56,
                  textAlign: 'center',
                  borderRadius: '8px',
                  border: `1px solid ${p.border}`,
                  bgcolor: p.canvas,
                  color: p.blue,
                  fontSize: 12,
                  fontFamily: 'var(--gp-font-mono, monospace)',
                  cursor: 'pointer',
                }}
              >
                {formatBase(s.siteStart, doc?.seqLength ?? 0)}{s.strand === -1 ? ' −' : ''}
              </Box>
            ))}
          </Box>
        )}
        <GpSwitchRow
          label={gpT('gp.enzyme.track', '在序列 / 图谱轨道显示该酶', 'Show this enzyme on tracks')}
          checked={selectedEnzymes.includes(name)}
          onChange={() => toggleSelectedEnzyme(name)}
        />
        {!meta.recorded && (
          <Typography sx={{ fontSize: 11, color: p.faint, mt: 1 }}>
            {gpT('gp.enzyme.noMetaHint', '该酶暂无供应商商业数据，相关字段以 — 显示', 'No supplier data for this enzyme; unavailable fields shown as —')}
          </Typography>
        )}
        <Typography sx={{ fontSize: 11.5, color: p.sub, mt: 1 }}>
          {gpT('gp.enzyme.source', '来源', 'Source')}: {meta.source} · {meta.site}
        </Typography>
      </GpSection>
    </OverlayFrame>
  );
}

export default EnzymeDetailOverlay;
