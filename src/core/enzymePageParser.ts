/**
 * 供应商网页文本解析（NEB / Thermo / Takara / 愚公生物）。
 *
 * 用户在「酶库数据管理」里粘贴供应商产品页文字（或应用内 WebView 读取的 innerText），
 * 这里用一组宽松但有序的正则抽取：停产、货号、识别/切割位点、反应温度/时间、
 * 热失活、Buffer 活性、甲基化、规格、价格、URL。
 *
 * 设计原则：
 * - 只做「尽量抽到」，抽不到就返回 null，界面显示 —，绝不猜测关键位点；
 * - 停产判断以明确的 discontinued / 已停产 文案为准；
 * - 解析结果可编辑保存，最终以用户保存的为准。
 */

export type ParsedSupplier = 'NEB' | 'Thermo' | 'Takara' | 'Yugong';

export interface ParsedBufferActivity {
  name: string;
  activity: string;
}

export interface ParsedEnzymePage {
  supplier: ParsedSupplier | null;
  enzymeName: string | null;
  discontinued: boolean;
  discontinuedDate: string | null;
  catalog: string | null;
  recognition: string | null;
  reactionTemp: string | null;
  reactionTime: string | null;
  inactivation: string | null;
  buffers: ParsedBufferActivity[];
  methylation: {
    dam: string | null;
    dcm: string | null;
    cpg: string | null;
  };
  spec: string | null;
  price: string | null;
  urls: string[];
  notes: string[];
}

const EMPTY: ParsedEnzymePage = {
  supplier: null,
  enzymeName: null,
  discontinued: false,
  discontinuedDate: null,
  catalog: null,
  recognition: null,
  reactionTemp: null,
  reactionTime: null,
  inactivation: null,
  buffers: [],
  methylation: { dam: null, dcm: null, cpg: null },
  spec: null,
  price: null,
  urls: [],
  notes: [],
};

function firstMatch(text: string, patterns: readonly RegExp[]): string | null {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m !== null && m[1] !== undefined) {
      const value = m[1].replace(/\s+/g, ' ').trim();
      if (value.length > 0) {
        return value;
      }
    }
  }
  return null;
}

function detectSupplier(text: string, urls: readonly string[]): ParsedSupplier | null {
  const hay = `${text}\n${urls.join('\n')}`;
  if (/neb\.com|neb\.cn|NEBuffer|rCutSmart|New England Biolabs/i.test(hay)) {
    return 'NEB';
  }
  if (/thermofisher|FastDigest|Thermo Fisher/i.test(hay)) {
    return 'Thermo';
  }
  if (/takarabiomed|Takara/i.test(hay)) {
    return 'Takara';
  }
  if (/best-enzymes|愚公/i.test(hay)) {
    return 'Yugong';
  }
  return null;
}

function parseBuffers(text: string): ParsedBufferActivity[] {
  const out: ParsedBufferActivity[] = [];
  const re =
    /(NEBuffer(?:\s*[™®]?\s*r?\d+(?:\.\d+)?)?|rCutSmart[™®\s]*(?:缓冲液)?|FastDigest\s*Buffer)\s*[:：]\s*([<>]?\s*\d+(?:\.\d+)?\s*%)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const name = m[1].replace(/\s+/g, ' ').trim();
    const activity = m[2].replace(/\s+/g, ' ').trim();
    if (!out.some((item) => item.name === name && item.activity === activity)) {
      out.push({ name, activity });
    }
  }
  return out;
}

function parseMethylation(text: string): ParsedEnzymePage['methylation'] {
  const pick = (label: string): string | null => {
    const re = new RegExp(
      `${label}\\s*甲基化\\s*[:：]\\s*([^\\n;；。]+)|${label}\\s*[:：]\\s*([^\\n;；。]+)`,
      'i',
    );
    const m = re.exec(text);
    if (m === null) {
      return null;
    }
    const value = (m[1] ?? m[2] ?? '').replace(/\s+/g, ' ').trim();
    return value.length > 0 ? value : null;
  };
  return {
    dam: pick('dam'),
    dcm: pick('dcm'),
    cpg: pick('CpG'),
  };
}

function parseUrls(text: string): string[] {
  const out: string[] = [];
  const re = /https?:\/\/[^\s"'<>）)]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const url = m[0].replace(/[.,;:]+$/, '');
    if (!out.includes(url)) {
      out.push(url);
    }
  }
  return out.slice(0, 20);
}

/** 解析供应商页面文本 */
export function parseEnzymePage(text: string): ParsedEnzymePage {
  if (text.trim().length === 0) {
    return { ...EMPTY };
  }
  const normalized = text.replace(/\r\n/g, '\n');
  const urls = parseUrls(normalized);

  const discontinuedDate = firstMatch(normalized, [
    /was discontinued on\s*([^\n]+)/i,
    /discontinued on\s*([^\n]+)/i,
    /停产(?:日期|于)?\s*[:：]?\s*([^\n]+)/i,
  ]);
  const discontinued =
    discontinuedDate !== null ||
    /产品类别\s*[:：]\s*[^\n]*停产/.test(normalized) ||
    /(?:^|\n)\s*discontinued(?:\s|$)/i.test(normalized);

  const enzymeName = firstMatch(normalized, [
    /Home\s+(?:discontinued\s+)?([A-Za-z][A-Za-z0-9]{1,20})\b/,
    /限制性内切酶\s*[:：]\s*([A-Za-z0-9]+)/,
    /(?:产品名称|酶名称)\s*[:：]\s*([A-Za-z0-9]+)/,
  ]);

  const catalog = firstMatch(normalized, [
    /Catalog\s*#\s*([A-Z0-9-]+)/i,
    /货号\s*[:：]?\s*([A-Z0-9-]+)/,
    /Catalog\s*Number\s*[:：]?\s*([A-Z0-9-]+)/i,
  ]);

  const recognition = firstMatch(normalized, [
    /限制性内切酶酶切位点\s*[:：]\s*([A-Za-z0-9/^]+)/,
    /识别序列\s*[:：]\s*([A-Za-z0-9/^]+)/,
    /(?:Recognition|Cut)\s*Site\s*[:：]?\s*([A-Za-z0-9/^]+)/i,
  ]);

  const reactionTemp = firstMatch(normalized, [
    /Incubate at\s*([0-9.]+\s*°?C)/i,
    /反应温度\s*[:：]?\s*([0-9.]+\s*°?\s*[CF])/i,
    /([0-9.]+\s*°C)\s*(?:for|下)/,
  ]);

  const reactionTime = firstMatch(normalized, [
    /反应时间\s*[:：]?\s*([^\n]+)/,
    /Reaction Time\s*[:：]?\s*([^\n]+)/i,
  ]);

  const inactivation = firstMatch(normalized, [
    /热失活\s*[:：]?\s*([0-9]+°C\s*(?:for\s*)?[0-9]+\s*(?:minutes|min|分钟))/i,
    /Heat\s*Inactivation\s*[:：]?\s*([^\n]+)/i,
    /([0-9]+°C\s*for\s*[0-9]+\s*minutes)/i,
  ]);

  const spec = firstMatch(normalized, [
    /规格\s*[:：]?\s*([^\n]+)/,
    /(\d[\d,.]*\s*(?:μL|µL|units?|U|Reactions?|反应)[^\n]*)/,
  ]);

  const price = firstMatch(normalized, [
    /(?:目录价|价格|单次反应价格)\s*[:：]?\s*¥?\s*([\d,.]+)/,
    /¥\s*([\d,.]+)/,
  ]);

  const notes: string[] = [];
  if (/注意\s*[:：]?\s*([^\n]+)/.test(normalized)) {
    const m = /注意\s*[:：]?\s*([^\n]+)/.exec(normalized);
    if (m !== null && m[1] !== undefined) {
      notes.push(m[1].trim());
    }
  }

  return {
    supplier: detectSupplier(normalized, urls),
    enzymeName,
    discontinued,
    discontinuedDate,
    catalog,
    recognition,
    reactionTemp,
    reactionTime,
    inactivation,
    buffers: parseBuffers(normalized),
    methylation: parseMethylation(normalized),
    spec,
    price,
    urls,
    notes,
  };
}

export default parseEnzymePage;
