/**
 * 内置限制酶 Buffer 配方库。
 *
 * 分子克隆里同一个酶在不同品牌下的 Buffer 命名完全不同，判断「多酶同管」时
 * 必须知道 Buffer 的盐离子浓度等级；用户也会直接问「这个 Buffer 配方是什么」。
 * 这里只收录官方公开的配方：
 * - NEB：r1.1 / r2.1 / r3.1 / rCutSmart，以及专用 NEBuffer EcoRI（= SspI）与 DpnII；
 * - Thermo：B / G / O / R / Tango / FastDigest（FastDigest 专利配方未公开）；
 * - Takara：官网未公开各 Buffer 活性与配方，只能提示查阅说明书；
 * - 愚公生物：CutOne 为通用缓冲液，配方未公开。
 */
import type { VendorName } from '../data/enzymeVendors';

export type BufferSalt = 'low' | 'medium' | 'high' | 'universal' | 'unknown';

export interface BufferProfile {
  vendor: VendorName;
  /** 展示用标准名 */
  label: string;
  salt: BufferSalt;
  /** 1× 工作液配方（官方公开时） */
  composition: string;
  /** 补充说明（通用性 / 未公开原因等） */
  note: string;
}

const NEB_PROFILES: Readonly<Record<string, BufferProfile>> = {
  r11: {
    vendor: 'NEB',
    label: 'NEBuffer r1.1',
    salt: 'low',
    composition:
      '10 mM Bis-Tris-Propane-HCl, 10 mM MgCl2, 100 μg/mL rAlbumin, pH 7.0 @ 25°C',
    note: '低盐 Buffer；NEB 旧称 NEBuffer 1.1',
  },
  r21: {
    vendor: 'NEB',
    label: 'NEBuffer r2.1',
    salt: 'medium',
    composition: '50 mM NaCl, 10 mM Tris-HCl, 10 mM MgCl2, 100 μg/mL rAlbumin, pH 7.9 @ 25°C',
    note: '中盐 Buffer；NEB 旧称 NEBuffer 2.1',
  },
  r31: {
    vendor: 'NEB',
    label: 'NEBuffer r3.1',
    salt: 'high',
    composition: '100 mM NaCl, 50 mM Tris-HCl, 10 mM MgCl2, 100 μg/mL rAlbumin, pH 7.9 @ 25°C',
    note: '高盐 Buffer；NEB 旧称 NEBuffer 3.1',
  },
  cutsmart: {
    vendor: 'NEB',
    label: 'rCutSmart Buffer',
    salt: 'universal',
    composition:
      '50 mM potassium acetate, 20 mM Tris-acetate, 10 mM magnesium acetate, 100 μg/mL rAlbumin, pH 7.9 @ 25°C',
    note: 'NEB 通用 Buffer，大多数酶为 100% 活性',
  },
  ecori: {
    vendor: 'NEB',
    label: 'NEBuffer EcoRI',
    salt: 'medium',
    composition:
      '100 mM Tris-HCl, 50 mM NaCl, 10 mM MgCl2, 0.025% Triton X-100, pH 7.5 @ 25°C',
    note: 'EcoRI 专用 Buffer；NEBuffer SspI 配方相同，NEBuffer Set（B7006）同时提供这两种',
  },
  sspi: {
    vendor: 'NEB',
    label: 'NEBuffer SspI',
    salt: 'medium',
    composition:
      '100 mM Tris-HCl, 50 mM NaCl, 10 mM MgCl2, 0.025% Triton X-100, pH 7.5 @ 25°C',
    note: 'SspI 专用 Buffer，与 NEBuffer EcoRI 配方相同',
  },
  dpnii: {
    vendor: 'NEB',
    label: 'NEBuffer DpnII',
    salt: 'high',
    composition: '50 mM Bis-Tris-HCl, 100 mM NaCl, 10 mM MgCl2, 1 mM DTT, pH 6.0 @ 25°C',
    note: 'DpnII 专用 Buffer，低 pH；NEBuffer Set（B7006）包含',
  },
};

const THERMO_PROFILES: Readonly<Record<string, BufferProfile>> = {
  b: {
    vendor: 'Thermo',
    label: 'Buffer B (1X)',
    salt: 'low',
    composition: '10 mM Tris-HCl (pH 7.5 @ 37°C), 10 mM MgCl2, 0.1 mg/mL BSA',
    note: '低盐 Buffer',
  },
  g: {
    vendor: 'Thermo',
    label: 'Buffer G (1X)',
    salt: 'medium',
    composition: '10 mM Tris-HCl (pH 7.5 @ 37°C), 10 mM MgCl2, 50 mM NaCl, 0.1 mg/mL BSA',
    note: '中盐 Buffer',
  },
  o: {
    vendor: 'Thermo',
    label: 'Buffer O (1X)',
    salt: 'high',
    composition: '50 mM Tris-HCl (pH 7.5 @ 37°C), 10 mM MgCl2, 100 mM NaCl, 0.1 mg/mL BSA',
    note: '高盐 Buffer',
  },
  r: {
    vendor: 'Thermo',
    label: 'Buffer R (1X)',
    salt: 'high',
    composition: '10 mM Tris-HCl (pH 8.5 @ 37°C), 10 mM MgCl2, 100 mM KCl, 0.1 mg/mL BSA',
    note: '高盐 Buffer（KCl 体系）',
  },
  tango: {
    vendor: 'Thermo',
    label: 'Buffer Tango (1X)',
    salt: 'universal',
    composition:
      '33 mM Tris-acetate (pH 7.9 @ 37°C), 10 mM Mg-acetate, 66 mM K-acetate, 0.1 mg/mL BSA',
    note: 'Thermo 通用 Buffer，多数酶有 100% 或较高活性',
  },
  fastdigest: {
    vendor: 'Thermo',
    label: 'FastDigest Buffer',
    salt: 'universal',
    composition: '专利配方，未公开',
    note: 'FastDigest / FD 系列只用这一种 Buffer，所以只有单一 Buffer 活性数据',
  },
};

const YUGONG_CUTONE: BufferProfile = {
  vendor: 'Yugong',
  label: '1× CutOne Buffer',
  salt: 'universal',
  composition: '配方未公开',
  note: '愚公生物通用缓冲液，LightNing 全系列标注 100% 活性',
};

const TAKARA_UNKNOWN: BufferProfile = {
  vendor: 'Takara',
  label: 'Takara Buffer',
  salt: 'unknown',
  composition: '配方与各 Buffer 活性未公开',
  note: 'Takara 官网不提供 Buffer 活性表，请下载说明书 PDF 确认',
};

/** Buffer 名归一化（跨规格比较 / 求交集用） */
export function bufferKey(name: string): string {
  return normalizeBufferName(name);
}

/** 名称归一化：去空格 / 商标符号 / 1X 后缀 / 中文「缓冲液」 */
function normalizeBufferName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[®™\s]/g, '')
    .replace(/[（(]1x[)）]/g, '')
    .replace(/缓冲液/g, '')
    .replace(/buffer/g, '');
}

/** 取某个供应商某个 Buffer 名的内置配方（未知返回 null） */
export function bufferProfile(vendor: VendorName, name: string): BufferProfile | null {
  const key = normalizeBufferName(name);
  if (vendor === 'NEB') {
    if (key.includes('r1.1') || key === 'r11') {
      return NEB_PROFILES.r11;
    }
    if (key.includes('r2.1') || key === 'r21') {
      return NEB_PROFILES.r21;
    }
    if (key.includes('r3.1') || key === 'r31') {
      return NEB_PROFILES.r31;
    }
    if (key.includes('cutsmart')) {
      return NEB_PROFILES.cutsmart;
    }
    if (key.includes('ecori')) {
      return NEB_PROFILES.ecori;
    }
    if (key.includes('sspi')) {
      return NEB_PROFILES.sspi;
    }
    if (key.includes('dpnii')) {
      return NEB_PROFILES.dpnii;
    }
    return null;
  }
  if (vendor === 'Thermo') {
    if (key.includes('fastdigest') || key === 'fd') {
      return THERMO_PROFILES.fastdigest;
    }
    if (key.includes('tango')) {
      return THERMO_PROFILES.tango;
    }
    if (/bufferb$/.test(key) || key === 'b') {
      return THERMO_PROFILES.b;
    }
    if (/bufferg$/.test(key) || key === 'g') {
      return THERMO_PROFILES.g;
    }
    if (/buffero$/.test(key) || key === 'o') {
      return THERMO_PROFILES.o;
    }
    if (/bufferr$/.test(key) || key === 'r') {
      return THERMO_PROFILES.r;
    }
    return null;
  }
  if (vendor === 'Yugong') {
    return key.includes('cutone') ? YUGONG_CUTONE : null;
  }
  return TAKARA_UNKNOWN;
}

/** 盐浓度等级排序：低盐 → 中盐 → 高盐（通用排在最后，表示可替代） */
const SALT_RANK: Readonly<Record<BufferSalt, number>> = {
  low: 0,
  medium: 1,
  high: 2,
  universal: 3,
  unknown: 4,
};

export function bufferSaltRank(vendor: VendorName, name: string): number {
  const profile = bufferProfile(vendor, name);
  return profile === null ? SALT_RANK.unknown : SALT_RANK[profile.salt];
}

export function saltLabelZh(salt: BufferSalt): string {
  switch (salt) {
    case 'low':
      return '低盐';
    case 'medium':
      return '中盐';
    case 'high':
      return '高盐';
    case 'universal':
      return '通用';
    default:
      return '未知';
  }
}

export function saltLabelEn(salt: BufferSalt): string {
  switch (salt) {
    case 'low':
      return 'low salt';
    case 'medium':
      return 'medium salt';
    case 'high':
      return 'high salt';
    case 'universal':
      return 'universal';
    default:
      return 'unknown';
  }
}

/** Buffer 说明与配方的英文版（内置中文文案的对应翻译） */
const NOTE_EN: Readonly<Record<string, string>> = {
  '低盐 Buffer；NEB 旧称 NEBuffer 1.1': 'Low-salt buffer; formerly NEBuffer 1.1',
  '中盐 Buffer；NEB 旧称 NEBuffer 2.1': 'Medium-salt buffer; formerly NEBuffer 2.1',
  '高盐 Buffer；NEB 旧称 NEBuffer 3.1': 'High-salt buffer; formerly NEBuffer 3.1',
  'NEB 通用 Buffer，大多数酶为 100% 活性': 'NEB universal buffer; 100% activity for most enzymes',
  'EcoRI 专用 Buffer；NEBuffer SspI 配方相同，NEBuffer Set（B7006）同时提供这两种':
    'Dedicated EcoRI buffer; same formulation as NEBuffer SspI. The NEBuffer Set (B7006) includes both.',
  'SspI 专用 Buffer，与 NEBuffer EcoRI 配方相同':
    'Dedicated SspI buffer; same formulation as NEBuffer EcoRI',
  'DpnII 专用 Buffer，低 pH；NEBuffer Set（B7006）包含':
    'Dedicated DpnII buffer, low pH; included in the NEBuffer Set (B7006)',
  '低盐 Buffer': 'Low-salt buffer',
  '中盐 Buffer': 'Medium-salt buffer',
  '高盐 Buffer': 'High-salt buffer',
  '高盐 Buffer（KCl 体系）': 'High-salt buffer (KCl system)',
  'Thermo 通用 Buffer，多数酶有 100% 或较高活性':
    'Thermo universal buffer; most enzymes show 100% or high activity',
  'FastDigest / FD 系列只用这一种 Buffer，所以只有单一 Buffer 活性数据':
    'The FastDigest / FD series uses only this buffer, so only one buffer activity is available',
  '愚公生物通用缓冲液，LightNing 全系列标注 100% 活性':
    'Yugong universal buffer; the entire LightNing series is listed at 100% activity',
  'Takara 官网不提供 Buffer 活性表，请下载说明书 PDF 确认':
    'Takara does not publish buffer activity tables; check the manual PDF',
};

const COMPOSITION_EN: Readonly<Record<string, string>> = {
  '专利配方，未公开': 'Proprietary formulation, not disclosed',
  '配方未公开': 'Formulation not disclosed',
  '配方与各 Buffer 活性未公开': 'Formulation and buffer activities not disclosed',
};

/** 按界面语言取 Buffer 说明 */
export function bufferNoteText(profile: BufferProfile, lang: 'zh' | 'en'): string {
  return lang === 'en' ? (NOTE_EN[profile.note] ?? profile.note) : profile.note;
}

/** 按界面语言取 Buffer 配方 */
export function bufferCompositionText(profile: BufferProfile, lang: 'zh' | 'en'): string {
  return lang === 'en' ? (COMPOSITION_EN[profile.composition] ?? profile.composition) : profile.composition;
}

/** Buffer 是否属于「通用缓冲液」（配方公开或厂家标注通用） */
export function isUniversalBuffer(vendor: VendorName, name: string): boolean {
  return bufferProfile(vendor, name)?.salt === 'universal';
}
