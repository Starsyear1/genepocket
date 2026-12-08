/**
 * 说明书 PDF 文件命名与匹配。
 *
 * 同一酶在不同供应商 / 产品形态下说明书不同，例如愚公生物的
 * EcoRI 有 LightNing 与 ADCF 两个版本。统一命名为：
 *   <酶>-<供应商>-<形态>-说明书.pdf
 * 例如 EcoRI-愚公生物-LightNing-说明书.pdf、EcoRI-愚公生物-ADCF-说明书.pdf。
 */
import { getLanguage } from '../i18n';

const SUPPLIER_FILE_LABEL: Readonly<Record<string, string>> = {
  NEB: 'NEB',
  Thermo: 'Thermo',
  Takara: 'Takara',
  Yugong: 'Yugong',
};

/** 供应商在文件名里的写法 */
export function supplierFileLabel(supplier: string): string {
  if (supplier === 'Yugong') {
    return getLanguage() === 'en' ? 'Yugong' : '愚公生物';
  }
  return SUPPLIER_FILE_LABEL[supplier] ?? supplier;
}

/** 去掉文件名非法字符、商标符号与空白 */
export function sanitizeNamePart(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/[®™]/g, '')
    .replace(/\s+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .trim();
}

/** 标准文件名（不含扩展名） */
export function manualFileBase(enzyme: string, supplier: string, variant: string): string {
  const fallback = getLanguage() === 'en' ? 'General' : '通用';
  return [enzyme, supplierFileLabel(supplier), variant.length > 0 ? variant : fallback]
    .map((part) => sanitizeNamePart(part))
    .filter((part) => part.length > 0)
    .join('-');
}

/** 标准说明书文件名 */
export function manualFileName(enzyme: string, supplier: string, variant: string): string {
  const suffix = getLanguage() === 'en' ? 'manual' : '说明书';
  return `${manualFileBase(enzyme, supplier, variant)}-${suffix}.pdf`;
}

/**
 * 名称归一化：去掉 .pdf、「(1)」「(2)」、结尾的「-说明书」/「副本」等，
 * 用于匹配系统下载后自动加序号的同名文件。
 */
export function manualNameKey(name: string): string {
  return name
    .replace(/\.pdf$/i, '')
    .replace(/\s*[（(]\s*\d+\s*[)）]\s*$/g, '')
    .replace(/\s*-\s*副本(?:\s*[（(]\d+[)）])?$/g, '')
    .replace(/\s*[-_ ]?说明书$/g, '')
    .replace(/\s*[-_ ]?manual$/gi, '')
    .replace(/[-_]+$/g, '')
    .replace(/[®™]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/** 判断已有文件名是否就是该酶的标准说明书（含 (1) 等自动序号） */
export function isManualFileName(
  fileName: string,
  enzyme: string,
  supplier?: string,
  variant?: string,
): boolean {
  const key = manualNameKey(fileName);
  if (!key.includes(enzyme.replace(/\s+/g, '').toLowerCase())) {
    return false;
  }
  if (supplier !== undefined && supplier.length > 0) {
    const labels = [supplierFileLabel(supplier), supplier, supplier === 'Yugong' ? '愚公生物' : ''];
    if (!labels.some((label) => label.length > 0 && key.includes(sanitizeNamePart(label).toLowerCase()))) {
      return false;
    }
  }
  if (variant !== undefined && variant.length > 0) {
    const variantKey = sanitizeNamePart(variant).toLowerCase();
    if (!key.includes(variantKey)) {
      return false;
    }
  }
  return true;
}
