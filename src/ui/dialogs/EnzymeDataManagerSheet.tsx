/**
 * 酶库数据管理（设置 → 酶库数据管理）。
 *
 * 数据：
 *  - 内置供应商产品表（NEB / Thermo / Takara）+ 愚公生物官网
 *  - 每个酶可配置多个供应商 URL，可应用内读取网页，也可粘贴网页文字自动解析
 */
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FilterListIcon from '@mui/icons-material/FilterList';
import SearchIcon from '@mui/icons-material/Search';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import StarIcon from '@mui/icons-material/Star';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';

import { enzymeInLibs, enzymePassesFilters, isTypeIis, vendorsForLibs } from '../../core/enzymeFilter';
import { manualFileName } from '../../core/manualNaming';
import { parseEnzymePage, type ParsedEnzymePage } from '../../core/enzymePageParser';
import { ENZYMES, getEnzyme } from '../../data/enzymes';
import { hasVendorData, vendorProductsFor, type VendorProduct } from '../../data/enzymeVendors';
import { gpT } from '../../i18n/gp';
import {
  deleteAppFile,
  pickPdfFile,
  pickedFileBytes,
  saveManualCopy,
} from '../../native/fileTools';
import { extractPdfText } from '../../native/pdfText';
import { canReadSupplierPage, readSupplierPage } from '../../native/supplierWeb';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { useGpOverlayStore } from '../../store/gpOverlayStore';
import { manualFor, useEnzymeManualStore } from '../../store/enzymeManualStore';
import {
  commonEnzymeNames,
  isCommonEnzyme,
  useEnzymeCommonStore,
} from '../../store/enzymeCommonStore';
import {
  useEnzymeDisplayStore,
  type EnzymeFilter,
  type EnzymeLib,
} from '../../store/enzymeDisplayStore';
import {
  goldenGateEnzymeNames,
  isGoldenGateEnzyme,
  useEnzymeGoldenGateStore,
} from '../../store/goldenGateStore';
import {
  defaultSupplierUrls,
  getSupplierEntry,
  SUPPLIER_NAMES,
  useEnzymeSupplierStore,
  type SupplierName,
} from '../../store/enzymeSupplierStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import { exportCommonEnzymeCsv, importCommonEnzymeCsv } from '../commonEnzymeCsvActions';
import { enzymeFilterOptions, enzymeLibOptions, enzymeToFilterInput } from '../map/enzymeDisplay';

export interface EnzymeDataManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

/** 供应商显示名 */
function supplierLabel(supplier: SupplierName): string {
  return supplier === 'Yugong' ? gpT('gp.enzymes.yugong', '愚公生物', 'Yugong') : supplier;
}

/** 说明书按产品形态分组（LightNing / ADCF / HF / 常规…） */
interface ManualVariant {
  label: string;
  pdfUrl: string;
  specs: string[];
}

function manualVariantLabel(product: VendorProduct): string {
  const type = product.productType;
  if (/LightNing/i.test(type)) {
    return 'LightNing';
  }
  if (/ADCF/i.test(type)) {
    return 'ADCF';
  }
  if (/HF/i.test(product.formName) || /\bHF\b/i.test(type)) {
    return 'HF';
  }
  if (/FastDigest/i.test(type)) {
    return 'FastDigest';
  }
  if (/GMP/i.test(type)) {
    return 'GMP';
  }
  if (/Conventional|常规/i.test(type)) {
    return '常规';
  }
  return type.trim().length > 0 ? type.trim() : '常规';
}

/** 有说明书链接的产品形态；同一形态合并规格 */
function groupManualVariants(products: readonly VendorProduct[]): ManualVariant[] {
  const map = new Map<string, ManualVariant>();
  for (const product of products) {
    if (product.pdfUrl === undefined || product.pdfUrl.length === 0) {
      continue;
    }
    const label = manualVariantLabel(product);
    const found = map.get(label);
    if (found === undefined) {
      map.set(label, {
        label,
        pdfUrl: product.pdfUrl,
        specs: product.spec.trim().length > 0 ? [product.spec.trim()] : [],
      });
    } else if (
      product.spec.trim().length > 0 &&
      !found.specs.includes(product.spec.trim())
    ) {
      found.specs.push(product.spec.trim());
    }
  }
  return [...map.values()];
}

/** 酶库数据管理 */
export function EnzymeDataManagerSheet(props: EnzymeDataManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const showToast = useUiStore((state) => state.showToast);

  const setEntry = useEnzymeSupplierStore((state) => state.setEntry);
  const resetEntry = useEnzymeSupplierStore((state) => state.reset);

  /** 归档（隐藏）：归档后该酶从选酶 / 酶切分析列表消失，可在这里恢复 */
  const archived = useEnzymeDisplayStore((state) => state.archived);
  const archiveEnzyme = useEnzymeDisplayStore((state) => state.archiveEnzyme);
  const unarchiveEnzyme = useEnzymeDisplayStore((state) => state.unarchiveEnzyme);
  /** 价格方案上限：本页独立设置，不读取 / 不修改「酶切显示」的价格值 */
  const [priceMax, setPriceMax] = useState(20);
  const [priceDraft, setPriceDraft] = useState('20');

  /** 位点数依赖当前序列：筛选方案里的单/双切点按当前文档计算 */
  const doc = useDocStore((state) => state.current);
  const siteTotals = useAnalysisStore((state) => state.siteTotals);
  const ensureSites = useAnalysisStore((state) => state.ensureSites);

  /** 常用酶（五角星）：内置默认点亮，可在此增删并恢复默认 */
  const commonCustom = useEnzymeCommonStore((state) => state.custom);
  const toggleCommon = useEnzymeCommonStore((state) => state.toggle);
  const resetCommon = useEnzymeCommonStore((state) => state.reset);
  const commonNames = commonEnzymeNames(commonCustom);

  /** Golden Gate 标记：只对 IIS 型酶开放，名单可通过「恢复默认」回到内置 9 个 */
  const goldenGateCustom = useEnzymeGoldenGateStore((state) => state.custom);
  const toggleGoldenGate = useEnzymeGoldenGateStore((state) => state.toggle);
  const goldenGateNames = goldenGateEnzymeNames(goldenGateCustom);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [supplier, setSupplier] = useState<SupplierName>('NEB');
  const [urls, setUrls] = useState<string[]>([]);
  const [urlIndex, setUrlIndex] = useState(0);
  const [text, setText] = useState('');
  const [discontinued, setDiscontinued] = useState(false);
  const [parsed, setParsed] = useState<ParsedEnzymePage | null>(null);
  const [reading, setReading] = useState(false);
  /** 说明书：PDF 导入中 / 内容来源 */
  const [importingPdf, setImportingPdf] = useState(false);
  const [excerptMode, setExcerptMode] = useState<'web' | 'manual' | 'pdf'>('web');
  const addManual = useEnzymeManualStore((state) => state.add);
  /** 订阅说明书记录，下载 / 导入后按钮状态即时刷新 */
  const manualsMap = useEnzymeManualStore((state) => state.manuals);

  /** 本页临时筛选：空数组 = 全部；不影响图谱 / 序列的酶切显示设置 */
  const [filterOpen, setFilterOpen] = useState(false);
  const [poolPick, setPoolPick] = useState<EnzymeLib[]>([]);
  const [schemePick, setSchemePick] = useState<EnzymeFilter[]>([]);

  /** 列表滚动容器：进详情前记住位置，返回列表时恢复（否则每次都从 A 开头） */
  const contentRef = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const pendingRestore = useRef(false);

  // 打开面板时保证位点数据可用（单/双切点方案需要）
  useEffect(() => {
    if (props.open && doc !== null) {
      void ensureSites();
    }
  }, [props.open, doc?.id, doc?.updatedAt, ensureSites]);

  // 本页按酶池快速筛选；「常用酶」与供应商按多选任一（OR）处理
  const poolOptions = useMemo(
    () => enzymeLibOptions().filter((option) => option.value !== 'all'),
    [],
  );
  const vendorPools = useMemo(
    () => poolPick.filter((lib) => lib !== 'common'),
    [poolPick],
  );
  const schemeOptions = useMemo(
    () => enzymeFilterOptions(priceMax).filter((option) => option.value !== 'all'),
    [priceMax],
  );

  /** 没有打开序列时无法评估位点数，单/双切点方案不参与过滤 */
  const effectiveSchemes = useMemo(
    () =>
      schemePick.filter(
        (scheme) =>
          !(
            doc === null &&
            (scheme === 'single' || scheme === 'double' || scheme === 'both')
          ),
      ),
    [schemePick, doc],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ENZYMES.filter((enzyme) => {
      if (q.length > 0 && !enzyme.name.toLowerCase().includes(q)) {
        return false;
      }
      const input = enzymeToFilterInput(enzyme);
      if (poolPick.length > 0) {
        const inCommon = poolPick.includes('common') && isCommonEnzyme(enzyme.name, commonCustom);
        const inVendor = vendorPools.length > 0 && enzymeInLibs(input, vendorPools);
        if (!inCommon && !inVendor) {
          return false;
        }
      }
      if (effectiveSchemes.length > 0) {
        // 价格是附加约束（AND），其余类别多选任一（OR）
        const passes = enzymePassesFilters(
          input,
          effectiveSchemes,
          siteTotals[enzyme.name] ?? 0,
          priceMax,
          vendorsForLibs(vendorPools),
          goldenGateNames,
        );
        if (!passes) {
          return false;
        }
      }
      return true;
    });
  }, [query, poolPick, vendorPools, commonCustom, effectiveSchemes, siteTotals, priceMax, goldenGateNames]);

  const filterActive = poolPick.length > 0 || schemePick.length > 0;
  const poolSummary =
    poolPick.length === 0
      ? T('gp.enzmgr.filterAll', '全部', 'All')
      : poolOptions
          .filter((option) => poolPick.includes(option.value))
          .map((option) => option.label)
          .join(' + ');
  const schemeSummary =
    schemePick.length === 0
      ? T('gp.enzmgr.filterAll', '全部', 'All')
      : schemeOptions
          .filter((option) => schemePick.includes(option.value))
          .map((option) => option.short)
          .join(' + ');
  const togglePoolPick = (lib: EnzymeLib): void => {
    setPoolPick((prev) =>
      prev.includes(lib) ? prev.filter((item) => item !== lib) : [...prev, lib],
    );
  };
  const toggleSchemePick = (scheme: EnzymeFilter): void => {
    setSchemePick((prev) =>
      prev.includes(scheme) ? prev.filter((item) => item !== scheme) : [...prev, scheme],
    );
  };
  /** 本页价格上限：>0 的任意数字，非法输入失焦后还原 */
  const commitPriceDraft = (): void => {
    const value = Number.parseFloat(priceDraft);
    if (Number.isFinite(value) && value > 0) {
      setPriceMax(value);
      setPriceDraft(String(value));
      return;
    }
    setPriceDraft(String(priceMax));
  };
  const chipSx = { height: 30, fontSize: 11.5, '& .MuiChip-label': { px: 1.1 } } as const;

  const selectEnzyme = (name: string): void => {
    listScrollTop.current = contentRef.current?.scrollTop ?? 0;
    const entry = getSupplierEntry(name);
    setSelected(name);
    setSupplier(entry.supplier);
    setUrls(entry.urls);
    setUrlIndex(0);
    setText(entry.text);
    setDiscontinued(entry.discontinued);
    setParsed(entry.parsed);
    setExcerptMode(entry.text.trim().length > 0 ? 'web' : 'manual');
  };

  /** 返回列表：标记需要恢复滚动位置，等列表重新渲染后写回 scrollTop */
  const backToList = (): void => {
    pendingRestore.current = true;
    setSelected(null);
  };

  useEffect(() => {
    if (selected !== null || !pendingRestore.current) {
      return undefined;
    }
    pendingRestore.current = false;
    const el = contentRef.current;
    if (el === null) {
      return undefined;
    }
    const top = listScrollTop.current;
    el.scrollTop = top;
    // 详情内容比列表短时上面这次赋值会被夹住；等列表完成布局后再写一次
    const raf = requestAnimationFrame(() => {
      el.scrollTop = top;
    });
    return () => cancelAnimationFrame(raf);
  }, [selected]);

  const loadPage = async (): Promise<void> => {
    const url = (urls[urlIndex] ?? '').trim();
    if (url.length === 0) {
      showToast({
        message: T(
          'gp.enzmgr.selectUrlFirst',
          '请先选中或填写一个供应商网页 URL',
          'Select or enter a supplier URL first',
        ),
      });
      return;
    }
    if (!canReadSupplierPage()) {
      window.open(url, '_blank', 'noopener');
      showToast({
        message: T(
          'gp.enzmgr.webHint',
          '已打开供应商网页；请复制网页文字，粘贴到下方摘录框后点「解析粘贴内容」。',
          'Supplier page opened. Copy the text, paste it below, then tap Parse.',
        ),
      });
      return;
    }
    setReading(true);
    try {
      const pageText = await readSupplierPage(url);
      if (pageText === null || pageText.trim().length === 0) {
        showToast({
          message: T(
            'gp.enzmgr.readFailed',
            '网页读取失败（可能有反爬/需登录）；请手动复制网页文字粘贴到下方。',
            'Could not read the page (anti-bot/login). Copy the page text and paste it below.',
          ),
        });
      } else {
        setText(pageText.slice(0, 30000));
        setExcerptMode('web');
        showToast({ message: T('gp.enzmgr.readOk', '已读取网页文字，可点「解析粘贴内容」', 'Page text loaded; tap Parse') });
      }
    } finally {
      setReading(false);
    }
  };

  /** URL 被删除后把选中项夹到有效范围 */
  useEffect(() => {
    if (urls.length > 0 && urlIndex >= urls.length) {
      setUrlIndex(urls.length - 1);
    }
  }, [urls.length, urlIndex]);

  /** 当前供应商下带说明书链接的产品形态 */
  const manualVariants = useMemo(() => {
    if (selected === null) {
      return [];
    }
    return groupManualVariants(vendorProductsFor(selected, supplier));
    // manualsMap 变化时重算，保证已下载状态即时刷新
  }, [selected, supplier, manualsMap]);

  /** 读取一份 PDF：提取文字、规范命名保存、填入摘录框 */
  const importPdfBytes = async (name: string, bytes: Uint8Array): Promise<void> => {
    if (selected === null) {
      return;
    }
    let pdfText = '';
    try {
      pdfText = await extractPdfText(bytes);
    } catch (err) {
      console.warn('[gp:enzmgr] pdf text extraction failed', err);
    }
    const haystack = `${pdfText}\n${name}`.toLowerCase();
    const matchedVariant = manualVariants.find((variant) =>
      haystack.includes(variant.label.toLowerCase()),
    );
    const variantLabel =
      matchedVariant?.label ?? (manualVariants.length === 1 ? manualVariants[0].label : '通用');
    const fileName = manualFileName(selected, supplier, variantLabel);
    const previous = manualFor(selected, supplier, variantLabel);
    const copy = await saveManualCopy(fileName, bytes, true, selected);
    if (!copy.ok || copy.path === undefined) {
      showToast({
        message: T(
          'gp.enzmgr.pdfCopyFailed',
          '说明书副本保存失败（App 专属目录不可写）',
          'Could not save a copy of the manual',
        ),
      });
      return;
    }
    addManual({
      enzyme: selected,
      path: copy.path,
      fileName,
      source: 'import',
      url: matchedVariant?.pdfUrl ?? null,
      supplier,
      variant: variantLabel,
      spec: matchedVariant?.specs.join(' / '),
    });
    // 旧文件（例如 xxx(1).pdf）在规范命名后自动清理
    if (previous !== null && previous.path !== copy.path) {
      void deleteAppFile(previous.path);
    }
    if (pdfText.trim().length > 0) {
      setText(pdfText.slice(0, 30000));
      setParsed(parseEnzymePage(pdfText));
    }
    setExcerptMode('pdf');
    showToast({
      message:
        pdfText.trim().length > 0
          ? T(
              'gp.enzmgr.pdfImported',
              `已读取 ${name}，并规范命名为 ${fileName}`,
              `Imported ${name} as ${fileName}`,
            )
          : T(
              'gp.enzmgr.pdfImportedNoText',
              `已保存 ${fileName}，但未能提取文字`,
              `Saved ${fileName}; no text extracted`,
            ),
    });
  };

  /** 从 PDF 导入：直接打开系统文件选择器，选哪份就读哪份，不再自动扫描目录 */
  const importPdf = async (): Promise<void> => {
    if (selected === null || importingPdf) {
      return;
    }
    setImportingPdf(true);
    try {
      const picked = await pickPdfFile();
      if (picked === null) {
        return;
      }
      await importPdfBytes(picked.name, pickedFileBytes(picked));
    } finally {
      setImportingPdf(false);
    }
  };

  const parseText = (): void => {
    if (selected === null) {
      return;
    }
    const result = parseEnzymePage(text);
    setParsed(result);
    if (result.discontinued) {
      setDiscontinued(true);
    }
    if (result.supplier !== null) {
      setSupplier(result.supplier);
      const defaults = defaultSupplierUrls(selected, result.supplier);
      setUrls((prev) => {
        const merged = [...prev];
        for (const url of defaults) {
          if (!merged.includes(url)) {
            merged.push(url);
          }
        }
        return merged;
      });
    }
    setUrls((prev) => {
      const merged = [...prev];
      for (const url of result.urls) {
        if (!merged.includes(url)) {
          merged.push(url);
        }
      }
      return merged;
    });
    showToast({
      message: result.discontinued
        ? T(
            'gp.enzmgr.parsedDiscontinued',
            `识别到已停产${result.discontinuedDate !== null ? `（${result.discontinuedDate}）` : ''}`,
            `Discontinued${result.discontinuedDate !== null ? ` (${result.discontinuedDate})` : ''}`,
          )
        : T('gp.enzmgr.parsed', '已解析粘贴内容，请检查后保存', 'Parsed; review and save'),
    });
  };

  const save = (): void => {
    if (selected === null) {
      return;
    }
    setEntry(selected, {
      supplier,
      urls: urls.map((url) => url.trim()).filter((url) => url.length > 0),
      text,
      discontinued,
      parsed,
    });
    showToast({ message: T('gp.enzmgr.saved', '供应商数据已保存', 'Supplier data saved') });
    backToList();
  };

  const restore = (): void => {
    if (selected === null) {
      return;
    }
    resetEntry(selected);
    const entry = getSupplierEntry(selected);
    setSupplier(entry.supplier);
    setUrls(entry.urls);
    setUrlIndex(0);
    setText(entry.text);
    setDiscontinued(entry.discontinued);
    setParsed(entry.parsed);
    setExcerptMode(entry.text.trim().length > 0 ? 'web' : 'manual');
  };

  const selectedArchived = selected !== null && archived.includes(selected.toUpperCase());
  const selectedEnzyme = selected === null ? undefined : getEnzyme(selected);
  /** 只有 IIS 型酶（切口落在识别序列之外）才允许标记为 Golden Gate */
  const selectedIis =
    selectedEnzyme !== undefined && isTypeIis(enzymeToFilterInput(selectedEnzyme));
  const selectedGoldenGate = selected !== null && isGoldenGateEnzyme(selected, goldenGateCustom);

  const toggleArchive = (): void => {
    if (selected === null) {
      return;
    }
    if (selectedArchived) {
      unarchiveEnzyme(selected);
      showToast({ message: T('gp.enzmgr.unarchived', '已取消归档，该酶恢复显示', 'Unarchived; enzyme visible again') });
    } else {
      archiveEnzyme(selected);
      showToast({
        message: T('gp.enzmgr.archived', '已归档：该酶从选酶与酶切分析列表隐藏', 'Archived; hidden from enzyme pickers'),
      });
    }
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={T('gp.enzmgr.title', '酶库数据管理', 'Enzyme data manager')}
      contentRef={contentRef}
    >
      {selected === null ? (
        <Box>
          {/* 搜索 + 酶池筛选吸顶：向下浏览酶列表时不被翻走 */}
          <Box
            sx={{
              position: 'sticky',
              top: 0,
              zIndex: 3,
              bgcolor: 'background.paper',
              mx: -2,
              px: 2,
              pt: 0.5,
              pb: 0.5,
            }}
          >
          <TextField
            fullWidth
            size="small"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={T('gp.enzmgr.search', '搜索酶名…', 'Search enzyme…')}
            InputProps={{
              startAdornment: <SearchIcon sx={{ fontSize: 18, color: tokens.text.secondary, mr: 0.75 }} />,
            }}
            sx={{ mb: 1, '& .MuiOutlinedInput-root': { borderRadius: '10px' } }}
          />
          <ButtonBase
            onClick={() => setFilterOpen((value) => !value)}
            sx={{
              width: '100%',
              minHeight: 40,
              mb: 0.5,
              px: 1.25,
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              border: `1px solid ${filterActive ? tokens.primary : tokens.border}`,
              borderRadius: '10px',
              bgcolor: tokens.bg.surface,
              textAlign: 'left',
            }}
          >
            <FilterListIcon
              sx={{ fontSize: 17, color: filterActive ? tokens.primary : tokens.text.secondary }}
            />
            <Typography
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: 12,
                color: filterActive ? tokens.primary : tokens.text.secondary,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {`${T('gp.enzmgr.pool', '酶池', 'Pool')}：${poolSummary} · ${T('gp.enzmgr.scheme', '方案', 'Scheme')}：${schemeSummary}`}
            </Typography>
            <Typography sx={{ flex: '0 0 auto', fontSize: 10.5, color: tokens.text.secondary }}>
              {T(
                'gp.enzmgr.filterCount',
                `${filtered.length} 个`,
                `${filtered.length} enzymes`,
              )}
            </Typography>
            {filterOpen ? (
              <ExpandLessIcon sx={{ fontSize: 18, color: tokens.text.secondary }} />
            ) : (
              <ExpandMoreIcon sx={{ fontSize: 18, color: tokens.text.secondary }} />
            )}
          </ButtonBase>
          </Box>
          {filterOpen && (
            <Box
              sx={{
                mb: 1.25,
                p: 1.25,
                border: `1px solid ${tokens.border}`,
                borderRadius: '12px',
                bgcolor: tokens.bg.surface,
              }}
            >
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, mb: 0.75 }}>
                {T('gp.enzmgr.poolTitle', '当前酶池', 'Enzyme pool')}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.25 }}>
                <Chip
                  size="small"
                  clickable
                  label={T('gp.enzmgr.filterAll', '全部', 'All')}
                  color={poolPick.length === 0 ? 'primary' : 'default'}
                  variant={poolPick.length === 0 ? 'filled' : 'outlined'}
                  onClick={() => setPoolPick([])}
                  sx={chipSx}
                />
                {poolOptions.map((option) => {
                  const active = poolPick.includes(option.value);
                  return (
                    <Chip
                      key={option.value}
                      size="small"
                      clickable
                      label={option.label}
                      color={active ? 'primary' : 'default'}
                      variant={active ? 'filled' : 'outlined'}
                      onClick={() => togglePoolPick(option.value)}
                      sx={chipSx}
                    />
                  );
                })}
              </Box>
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, mb: 0.75 }}>
                {T('gp.enzmgr.schemeTitle', '筛选方案', 'Filter scheme')}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                <Chip
                  size="small"
                  clickable
                  label={T('gp.enzmgr.filterAll', '全部', 'All')}
                  color={schemePick.length === 0 ? 'primary' : 'default'}
                  variant={schemePick.length === 0 ? 'filled' : 'outlined'}
                  onClick={() => setSchemePick([])}
                  sx={chipSx}
                />
                {schemeOptions.map((option) => {
                  const active = schemePick.includes(option.value);
                  return (
                    <Chip
                      key={option.value}
                      size="small"
                      clickable
                      label={option.short}
                      color={active ? 'primary' : 'default'}
                      variant={active ? 'filled' : 'outlined'}
                      onClick={() => toggleSchemePick(option.value)}
                      sx={chipSx}
                    />
                  );
                })}
              </Box>
              {schemePick.includes('price20') && (
                <Box sx={{ mt: 1.25 }}>
                  <TextField
                    size="small"
                    fullWidth
                    label={T('gp.enzmgr.priceMax', '单次反应价上限（元）', 'Max price per reaction (¥)')}
                    value={priceDraft}
                    onChange={(event) => setPriceDraft(event.target.value)}
                    onBlur={commitPriceDraft}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        commitPriceDraft();
                      }
                    }}
                    inputProps={{ inputMode: 'decimal' }}
                    helperText={T(
                      'gp.enzmgr.priceMaxHint',
                      `只影响本页筛选，当前 ≤ ¥${priceMax}；与「酶切显示」的价格设置互不影响。`,
                      `This page only; currently ≤ ¥${priceMax}. Independent from Enzyme display settings.`,
                    )}
                    FormHelperTextProps={{ sx: { fontSize: 10.5, mx: 0 } }}
                  />
                </Box>
              )}
              <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 1 }}>
                {T(
                  'gp.enzmgr.filterHint',
                  '仅用于本页筛选，不影响图谱与序列的酶切显示设置。',
                  'Filters this list only; map and sequence display settings are unchanged.',
                )}
              </Typography>
            </Box>
          )}
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 0.75 }}>
            {T(
              'gp.enzmgr.hint',
              '内置 NEB / Thermo / Takara / 愚公生物 供应商数据。每个酶可配置多个网址；粘贴网页文字可自动解析。',
              'Built-in NEB / Thermo / Takara / Yugong vendor data. Multiple URLs per enzyme; pasted page text is parsed automatically.',
            )}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
            <StarIcon sx={{ fontSize: 16, color: '#F2A93B' }} />
            <Typography sx={{ flex: 1, fontSize: 11.5, color: tokens.text.secondary }}>
              {T(
                'gp.enzmgr.commonHint',
                `常用酶 ${commonNames.length} 个：点酶详情里的五角星可增删`,
                `${commonNames.length} common enzymes. Tap the star in an enzyme's detail page to change.`,
              )}
            </Typography>
            <ButtonBase
              onClick={() => void importCommonEnzymeCsv()}
              sx={{
                px: 0.75,
                minHeight: 28,
                borderRadius: '8px',
                border: `1px solid ${tokens.border}`,
                color: tokens.primary,
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              {T('gp.enzmgr.commonImport', '导入', 'Import')}
            </ButtonBase>
            <ButtonBase
              onClick={() => void exportCommonEnzymeCsv()}
              sx={{
                px: 0.75,
                minHeight: 28,
                borderRadius: '8px',
                border: `1px solid ${tokens.border}`,
                color: tokens.primary,
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              {T('gp.enzmgr.commonExport', '导出', 'Export')}
            </ButtonBase>
            <ButtonBase
              onClick={() => {
                resetCommon();
                showToast({
                  message: T('gp.enzmgr.commonReset', '已恢复内置常用酶', 'Common enzymes reset to defaults'),
                });
              }}
              disabled={commonCustom === null}
              sx={{
                px: 0.75,
                minHeight: 28,
                borderRadius: '8px',
                color: tokens.primary,
                fontSize: 11.5,
                fontWeight: 700,
                opacity: commonCustom === null ? 0.45 : 1,
              }}
            >
              {T('gp.enzmgr.commonResetAction', '恢复默认', 'Reset')}
            </ButtonBase>
          </Box>
          {filtered.length === 0 && (
            <Typography
              sx={{ py: 3, textAlign: 'center', fontSize: 12, color: tokens.text.secondary }}
            >
              {T('gp.enzmgr.noMatch', '没有符合筛选条件的酶', 'No enzymes match the filter')}
            </Typography>
          )}
          {filtered.length > 0 && (
          <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: '12px', overflow: 'hidden' }}>
            {filtered.map((enzyme) => {
              const entry = getSupplierEntry(enzyme.name);
              const noBuiltin =
                !hasVendorData(enzyme.name) && entry.text.trim().length === 0 && entry.parsed === null;
              let host = entry.urls[0] ?? '';
              try {
                host = new URL(host).host;
              } catch {
                // 保留原串
              }
              return (
                <ButtonBase
                  key={enzyme.name}
                  onClick={() => selectEnzyme(enzyme.name)}
                  sx={{
                    width: '100%',
                    minHeight: 52,
                    px: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    borderBottom: `1px solid ${tokens.border}`,
                    textAlign: 'left',
                    opacity: archived.includes(enzyme.name.toUpperCase()) ? 0.6 : 1,
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      {isCommonEnzyme(enzyme.name, commonCustom) && (
                        <StarIcon
                          aria-label={T('gp.enzmgr.common', '常用酶', 'Common enzyme')}
                          sx={{ fontSize: 14, color: '#F2A93B' }}
                        />
                      )}
                      <Typography sx={{ fontSize: 13.5, fontWeight: 700, fontFamily: 'var(--gp-font-mono)' }}>
                        {enzyme.name}
                      </Typography>
                    </Box>
                    <Typography
                      sx={{ fontSize: 10.5, color: tokens.text.secondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {`${supplierLabel(entry.supplier)} · ${host}`}
                    </Typography>
                  </Box>
                  {archived.includes(enzyme.name.toUpperCase()) && (
                    <Typography
                      sx={{
                        px: 0.75,
                        py: 0.15,
                        borderRadius: '999px',
                        bgcolor: tokens.bg.surfaceAlt,
                        color: tokens.text.secondary,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    >
                      {T('gp.enzmgr.archivedBadge', '已归档', 'Archived')}
                    </Typography>
                  )}
                  {noBuiltin && (
                    <Typography
                      sx={{
                        px: 0.75,
                        py: 0.15,
                        borderRadius: '999px',
                        bgcolor: tokens.bg.surfaceAlt,
                        color: tokens.text.secondary,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    >
                      {T('gp.enzmgr.noData', '无数据', 'No data')}
                    </Typography>
                  )}
                  {entry.text.length > 0 && (
                    <Typography
                      sx={{
                        px: 0.75,
                        py: 0.15,
                        borderRadius: '999px',
                        bgcolor: tokens.bg.surfaceAlt,
                        color: tokens.primary,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    >
                      {T('gp.enzmgr.hasText', '有摘录', 'Excerpt')}
                    </Typography>
                  )}
                </ButtonBase>
              );
            })}
          </Box>
          )}
        </Box>
      ) : (
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
            <ButtonBase
              onClick={backToList}
              sx={{ minHeight: 36, px: 1, borderRadius: '8px', color: tokens.primary, fontSize: 13, fontWeight: 700 }}
            >
              {`‹ ${T('gp.enzmgr.back', '返回列表', 'Back to list')}`}
            </ButtonBase>
            <Box sx={{ flex: 1 }} />
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.25 }}>
            <Typography sx={{ fontSize: 20, fontWeight: 800, fontFamily: 'var(--gp-font-mono)', flex: 1, minWidth: 0 }}>
              {selected}
            </Typography>
            <ButtonBase
              aria-label={
                isCommonEnzyme(selected, commonCustom)
                  ? T('gp.enzmgr.commonRemove', '取消常用酶', 'Remove from common enzymes')
                  : T('gp.enzmgr.commonAdd', '设为常用酶', 'Mark as common enzyme')
              }
              onClick={() => toggleCommon(selected)}
              sx={{ width: 40, height: 40, borderRadius: '10px', flex: '0 0 auto' }}
            >
              {isCommonEnzyme(selected, commonCustom) ? (
                <StarIcon sx={{ fontSize: 26, color: '#F2A93B' }} />
              ) : (
                <StarBorderIcon sx={{ fontSize: 26, color: tokens.text.secondary }} />
              )}
            </ButtonBase>
            {selectedIis && (
              <ButtonBase
                aria-label={
                  selectedGoldenGate
                    ? T('gp.enzmgr.goldenGateRemove', '取消 Golden Gate 标记', 'Remove Golden Gate mark')
                    : T('gp.enzmgr.goldenGateAdd', '标记为 Golden Gate 酶', 'Mark as Golden Gate enzyme')
                }
                onClick={() => toggleGoldenGate(selected)}
                sx={{
                  px: 1,
                  minHeight: 34,
                  borderRadius: '9px',
                  border: `1px solid ${selectedGoldenGate ? tokens.primary : tokens.border}`,
                  bgcolor: selectedGoldenGate ? tokens.primary : 'transparent',
                  color: selectedGoldenGate ? '#FFFFFF' : tokens.text.secondary,
                  fontSize: 11.5,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flex: '0 0 auto',
                }}
              >
                Golden Gate
              </ButtonBase>
            )}
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                props.onClose();
                window.setTimeout(() => {
                  useGpOverlayStore.getState().open('enzyme', { enzymeName: selected });
                }, 150);
              }}
              sx={{ minHeight: 36, whiteSpace: 'nowrap' }}
            >
              {T('gp.enzmgr.viewDetail', '查看酶详情', 'View details')}
            </Button>
          </Box>

          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              mb: 1.5,
              px: 1.25,
              py: 1,
              borderRadius: '10px',
              border: `1px solid ${tokens.border}`,
              bgcolor: tokens.bg.surfaceAlt,
            }}
          >
            <Typography sx={{ flex: 1, fontSize: 11.5, color: tokens.text.secondary }}>
              {selectedArchived
                ? T(
                    'gp.enzmgr.archivedHint',
                    '已归档：不会出现在选酶 / 酶切分析列表，可随时恢复。',
                    'Archived: hidden from enzyme pickers; you can restore it anytime.',
                  )
                : T(
                    'gp.enzmgr.archiveHint',
                    '归档后该酶从选酶 / 酶切分析列表隐藏，数据仍保留。',
                    'Archive hides this enzyme from enzyme pickers; its data is kept.',
                  )}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              onClick={toggleArchive}
              sx={{ minHeight: 34, whiteSpace: 'nowrap', flex: '0 0 auto' }}
            >
              {selectedArchived
                ? T('gp.enzmgr.unarchive', '取消归档', 'Unarchive')
                : T('gp.enzmgr.archive', '归档隐藏', 'Archive')}
            </Button>
          </Box>

          <Typography sx={{ fontSize: 12.5, fontWeight: 700, mb: 0.5 }}>
            {T('gp.enzmgr.supplier', '供应商', 'Supplier')}
          </Typography>
          <Box sx={{ display: 'flex', gap: 0.75, mb: 1.5, flexWrap: 'wrap' }}>
            {SUPPLIER_NAMES.map((item) => (
              <Box
                key={item}
                component="button"
                type="button"
                onClick={() => {
                  setSupplier(item);
                  setUrlIndex(0);
                  const defaults = defaultSupplierUrls(selected, item);
                  setUrls((prev) => {
                    const merged = [...prev];
                    for (const url of defaults) {
                      if (!merged.includes(url)) {
                        merged.push(url);
                      }
                    }
                    return merged;
                  });
                }}
                sx={{
                  flex: '1 1 40%',
                  minHeight: 38,
                  borderRadius: '9px',
                  border: `1px solid ${supplier === item ? tokens.primary : tokens.border}`,
                  bgcolor: supplier === item ? tokens.primary : tokens.bg.surface,
                  color: supplier === item ? '#FFFFFF' : tokens.text.primary,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {supplierLabel(item)}
              </Box>
            ))}
          </Box>

          <Typography sx={{ fontSize: 12.5, fontWeight: 700, mb: 0.5 }}>
            {T('gp.enzmgr.urls', '供应商网页 URL（可多个）', 'Supplier page URLs (multiple)')}
          </Typography>
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mb: 0.75 }}>
            {T(
              'gp.enzmgr.urlSelectHint',
              '先点左侧圆点选中一个网址，再点「读取选中网址」。',
              'Tap the dot to select one URL, then tap “Read selected URL”.',
            )}
          </Typography>
          {urls.map((url, index) => (
            <Box
              key={index}
              sx={{
                display: 'flex',
                gap: 0.75,
                mb: 0.75,
                alignItems: 'center',
                px: 0.5,
                py: 0.5,
                borderRadius: '10px',
                border: `1px solid ${index === urlIndex ? tokens.primary : 'transparent'}`,
              }}
            >
              <ButtonBase
                aria-label={T('gp.enzmgr.selectUrl', '选中此网址', 'Select this URL')}
                onClick={() => setUrlIndex(index)}
                sx={{ flex: '0 0 34px', width: 34, height: 40, borderRadius: '8px' }}
              >
                <Box
                  sx={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: `2px solid ${index === urlIndex ? tokens.primary : tokens.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {index === urlIndex && (
                    <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: tokens.primary }} />
                  )}
                </Box>
              </ButtonBase>
              <TextField
                fullWidth
                size="small"
                value={url}
                onClick={() => setUrlIndex(index)}
                onChange={(event) =>
                  setUrls((prev) => prev.map((item, i) => (i === index ? event.target.value : item)))
                }
                inputProps={{
                  'aria-label': T('gp.enzmgr.url', '供应商网址', 'Supplier URL'),
                  style: { fontFamily: 'var(--gp-font-mono)', fontSize: 12 },
                }}
              />
              <ButtonBase
                aria-label={T('gp.enzmgr.removeUrl', '删除网址', 'Remove URL')}
                onClick={() => {
                  setUrls((prev) => prev.filter((_, i) => i !== index));
                  setUrlIndex((prev) =>
                    prev === index ? Math.max(0, index - 1) : prev > index ? prev - 1 : prev,
                  );
                }}
                sx={{ flex: '0 0 40px', width: 40, height: 40, borderRadius: '9px', color: tokens.text.secondary, border: `1px solid ${tokens.border}` }}
              >
                ×
              </ButtonBase>
            </Box>
          ))}
          <Box sx={{ display: 'flex', gap: 0.75, mb: 1.5, flexWrap: 'wrap' }}>
            <Button variant="outlined" size="small" onClick={() => setUrls((prev) => [...prev, ''])} sx={{ minHeight: 40 }}>
              {T('gp.enzmgr.addUrl', '+ 添加网址', '+ Add URL')}
            </Button>
            <Button
              variant="contained"
              size="small"
              disabled={reading}
              onClick={() => void loadPage()}
              sx={{ minHeight: 40 }}
            >
              {reading
                ? T('gp.enzmgr.reading', '读取中…', 'Reading…')
                : T('gp.enzmgr.readSelected', '读取选中网址', 'Read selected URL')}
            </Button>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 700, mr: 0.5 }}>
              {T('gp.enzmgr.excerpt', '导入内容', 'Imported content')}
            </Typography>
            {([
              ['web', '网页摘录', 'Excerpt'],
              ['manual', '手动粘贴', 'Paste'],
              ['pdf', 'PDF 导入', 'PDF import'],
            ] as const).map(([mode, zh, en]) => (
              <ButtonBase
                key={mode}
                onClick={() => {
                  setExcerptMode(mode);
                  if (mode === 'pdf') {
                    void importPdf();
                  }
                }}
                sx={{
                  px: 1,
                  minHeight: 32,
                  borderRadius: '8px',
                  border: `1px solid ${excerptMode === mode ? tokens.primary : tokens.border}`,
                  color: excerptMode === mode ? tokens.primary : tokens.text.secondary,
                  fontSize: 11.5,
                  fontWeight: 700,
                }}
              >
                {mode === 'pdf' && importingPdf
                  ? T('gp.enzmgr.pdfImporting', '扫描中…', 'Scanning…')
                  : T(`gp.enzmgr.mode.${mode}`, zh, en)}
              </ButtonBase>
            ))}
            <Box sx={{ flex: 1 }} />
            <Button variant="outlined" size="small" disabled={text.trim().length === 0} onClick={parseText} sx={{ minHeight: 36 }}>
              {T('gp.enzmgr.parse', '解析粘贴内容', 'Parse')}
            </Button>
          </Box>
          <TextField
            fullWidth
            multiline
            minRows={6}
            maxRows={12}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={T(
              'gp.enzmgr.excerptPlaceholder',
              '网页摘录 / 手动粘贴 / PDF 导入的内容会显示在这里，点「解析粘贴内容」提取关键信息。',
              'Excerpt, pasted text or imported PDF content appears here; tap Parse to extract details.',
            )}
            inputProps={{ style: { fontFamily: 'var(--gp-font-mono)', fontSize: 11.5 } }}
            sx={{ mb: 1 }}
          />

          {parsed !== null && (
            <Box sx={{ mb: 1.25, p: 1, borderRadius: '10px', border: `1px dashed ${tokens.border}` }}>
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, mb: 0.5 }}>
                {T('gp.enzmgr.parsedTitle', '解析结果', 'Parsed result')}
              </Typography>
              {[
                ['supplier', parsed.supplier ?? '—'],
                ['catalog', parsed.catalog ?? '—'],
                ['discontinued', parsed.discontinued ? parsed.discontinuedDate ?? 'true' : 'false'],
                ['recognition', parsed.recognition ?? '—'],
                ['temp', parsed.reactionTemp ?? '—'],
                ['inactivation', parsed.inactivation ?? '—'],
                ['buffers', parsed.buffers.map((b) => `${b.name} ${b.activity}`).join(' · ') || '—'],
                ['methylation', [parsed.methylation.dam, parsed.methylation.dcm, parsed.methylation.cpg].filter(Boolean).join(' / ') || '—'],
              ].map(([key, value]) => (
                <Typography key={key} sx={{ fontSize: 10.5, color: tokens.text.secondary, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all' }}>
                  {`${key}: ${value}`}
                </Typography>
              ))}
            </Box>
          )}

          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="outlined" fullWidth onClick={backToList} sx={{ minHeight: 44 }}>
              {T('gp.common.cancel', '取消', 'Cancel')}
            </Button>
            <Button variant="outlined" size="small" onClick={restore} sx={{ minHeight: 44 }}>
              {T('gp.enzmgr.restore', '恢复默认', 'Restore')}
            </Button>
            <Button variant="contained" fullWidth onClick={save} sx={{ minHeight: 44 }}>
              {T('gp.common.save', '保存', 'Save')}
            </Button>
          </Box>
        </Box>
      )}
    </BottomSheet>
  );
}

export default EnzymeDataManagerSheet;
