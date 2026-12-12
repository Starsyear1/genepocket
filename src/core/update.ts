/**
 * GitHub Release 检查更新（GitHub API 主源 + jsDelivr 静态 update.json 备源）。
 *
 * 联网时机：每次进入 App 时静默检查一次、设置页手动检查。
 * 公开仓库无需 token；请求只带 Accept 头，不上传任何本地数据。
 *
 * 版本聚合规则：当前版本 < v ≤ 最新版本的所有 Release 按版本升序拼接，
 * 因此从 2.3.0 直接升到 2.4.5 时，弹窗会显示 2.3.1 … 2.4.5 每个版本的内容。
 */

export const UPDATE_OWNER = 'Starsyear1';
export const UPDATE_REPO = 'genepocket';
export const RELEASES_API = `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases?per_page=100`;
export const RELEASES_PAGE = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases`;
/** 备源：jsDelivr 读取仓库根目录的 update.json，国内通常比 GitHub API 稳定 */
export const STATIC_UPDATE_URL = `https://cdn.jsdelivr.net/gh/${UPDATE_OWNER}/${UPDATE_REPO}@main/update.json`;
/** 备源失败时的英文正文兜底：GitHub Raw 上的同一份 update.json */
export const STATIC_UPDATE_RAW_URL = `https://raw.githubusercontent.com/${UPDATE_OWNER}/${UPDATE_REPO}/main/update.json`;

export interface ReleaseInfo {
  /** 去掉 v 前缀的版本号，如 2.3.5 */
  version: string;
  /** 原始 tag，如 v2.3.5 */
  tag: string;
  /** Release 正文（Markdown） */
  body: string;
  /** 英文正文（update.json 提供；GitHub API 没有这个字段） */
  bodyEn?: string;
  /** Release 页面地址 */
  htmlUrl: string;
  /** 该版本 APK 直链；没有 APK 附件时为 null */
  apkUrl: string | null;
}

export interface UpdateInfo {
  currentVersion: string;
  /** 版本号最大的 Release */
  latest: ReleaseInfo;
  /** 当前版本之后、最新版本及之前的所有 Release（升序） */
  versions: ReleaseInfo[];
  /** 聚合后的 Markdown（每个版本一段，已去重标题） */
  markdown: string;
  /** 最新版本 APK 直链；找不到时为 null（调用方回退到 Release 页面） */
  apkUrl: string | null;
}

/** 网络超时（毫秒） */
const REQUEST_TIMEOUT_MS = 15000;

async function requestJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 当前 App 版本（vite define 注入 = package.json version） */
export function currentAppVersion(): string {
  return typeof __APP_VERSION__ === 'undefined' ? '0.1.0' : __APP_VERSION__;
}

/** 解析 major.minor.patch（允许 v 前缀与 -beta 等后缀）；无法解析返回 null */
export function parseVersion(text: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(text.trim());
  if (match === null) {
    return null;
  }
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return [major, minor, patch];
}

/** 语义化版本比较：a > b 返回 1，a < b 返回 -1，相同返回 0 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null || pb === null) {
    return 0;
  }
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

interface RawAsset {
  name?: unknown;
  browser_download_url?: unknown;
}

interface RawRelease {
  tag_name?: unknown;
  body?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

/**
 * 从 Release 附件里挑 APK 直链：
 * 优先 `GenePocket-<version>.apk`，其次文件名包含版本号，最后取第一个 .apk。
 */
export function findApkUrl(assets: unknown, version: string): string | null {
  if (!Array.isArray(assets)) {
    return null;
  }
  const apks = assets.filter((item): item is RawAsset => {
    if (item === null || typeof item !== 'object') {
      return false;
    }
    return /\.apk$/i.test(asText((item as RawAsset).name).trim());
  });
  if (apks.length === 0) {
    return null;
  }
  const wanted = `genepocket-${version}.apk`.toLowerCase();
  const exact = apks.find((item) => asText(item.name).trim().toLowerCase() === wanted);
  const withVersion = apks.find((item) => asText(item.name).toLowerCase().includes(version));
  const picked = exact ?? withVersion ?? apks[0];
  const url = asText(picked.browser_download_url).trim();
  return url.length > 0 ? url : null;
}

/** 把 GitHub API 的单个 Release 归一化；draft / prerelease / 非法版本返回 null */
export function normalizeRelease(raw: unknown): ReleaseInfo | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const item = raw as RawRelease;
  if (item.draft === true || item.prerelease === true) {
    return null;
  }
  const tag = asText(item.tag_name).trim();
  const parsed = parseVersion(tag);
  if (parsed === null) {
    return null;
  }
  const version = `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
  return {
    version,
    tag,
    body: asText(item.body),
    htmlUrl: asText(item.html_url),
    apkUrl: findApkUrl(item.assets, version),
  };
}

/** 去掉正文开头与版本重复的标题（如 `## GenePocket 2.2.8`），避免弹窗出现两层标题 */
function stripDuplicateTitle(body: string): string {
  const normalized = body.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const first = (lines[0] ?? '').trim();
  if (/^#{1,6}\s*(?:genepocket\s*)?v?\d+\.\d+\.\d+\s*$/i.test(first)) {
    let index = 1;
    while (index < lines.length && lines[index].trim() === '') {
      index += 1;
    }
    return lines.slice(index).join('\n').trim();
  }
  return normalized;
}

/**
 * 纯函数：根据 Release 列表与当前版本构建更新信息。
 * 返回 null 表示已是最新（或当前版本号无法解析）。
 */
export function buildUpdateInfo(
  releases: ReleaseInfo[],
  currentVersion: string,
  language: 'zh' | 'en' = 'zh',
): UpdateInfo | null {
  if (parseVersion(currentVersion) === null) {
    return null;
  }
  const newer = releases
    .filter((item) => compareVersions(item.version, currentVersion) > 0)
    .sort((a, b) => compareVersions(a.version, b.version));
  if (newer.length === 0) {
    return null;
  }
  const bodyOf = (item: ReleaseInfo): string => {
    const english = (item.bodyEn ?? '').trim();
    return language === 'en' && english.length > 0 ? english : item.body;
  };
  const withBody = newer.filter((item) => stripDuplicateTitle(bodyOf(item)).length > 0);
  const markdown = withBody
    .map((item) => `## v${item.version}\n\n${stripDuplicateTitle(bodyOf(item))}`)
    .join('\n\n---\n\n');
  const latest = newer[newer.length - 1];
  return {
    currentVersion,
    latest,
    versions: newer,
    markdown,
    apkUrl: latest.apkUrl,
  };
}

/** 归一化静态 update.json 中的单个版本 */
export function normalizeStaticRelease(raw: unknown): ReleaseInfo | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const item = raw as {
    version?: unknown;
    tag?: unknown;
    body?: unknown;
    bodyEn?: unknown;
    htmlUrl?: unknown;
    apkUrl?: unknown;
  };
  const tag = asText(item.tag).trim();
  const parsed = parseVersion(asText(item.version) || tag);
  if (parsed === null) {
    return null;
  }
  const version = `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
  return {
    version,
    tag: tag || `v${version}`,
    body: asText(item.body),
    bodyEn: asText(item.bodyEn),
    htmlUrl: asText(item.htmlUrl).trim() || RELEASES_PAGE,
    apkUrl: asText(item.apkUrl).trim() || null,
  };
}

/** 主源：GitHub Releases API */
export async function fetchGithubReleases(): Promise<ReleaseInfo[]> {
  const payload = await requestJson(RELEASES_API);
  if (!Array.isArray(payload)) {
    throw new Error('Unexpected GitHub API payload');
  }
  return payload
    .map(normalizeRelease)
    .filter((item): item is ReleaseInfo => item !== null);
}

/** 备源：jsDelivr 上的 update.json */
export async function fetchStaticReleases(url: string = STATIC_UPDATE_URL): Promise<ReleaseInfo[]> {
  const payload = await requestJson(url);
  const list = Array.isArray(payload)
    ? payload
    : (payload as { releases?: unknown } | null)?.releases;
  if (!Array.isArray(list)) {
    throw new Error('Unexpected static update payload');
  }
  return list
    .map(normalizeStaticRelease)
    .filter((item): item is ReleaseInfo => item !== null);
}

/**
 * 拉取 Release 列表：GitHub 主源失败时自动切到 jsDelivr 备源。
 * 主源最多尝试 2 次；两者都失败才抛错（自动检查会静默忽略）。
 */
export async function fetchReleases(): Promise<ReleaseInfo[]> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchGithubReleases();
    } catch (error) {
      lastError = error;
    }
  }
  try {
    return await fetchStaticReleases();
  } catch {
    throw lastError instanceof Error ? lastError : new Error('Update check failed');
  }
}

/** 检查更新：返回 null = 已是最新；网络/接口异常会抛错，由调用方提示 */
export async function checkForUpdate(
  currentVersion: string,
  language: 'zh' | 'en' = 'zh',
): Promise<UpdateInfo | null> {
  const releases = await fetchReleases();
  // 无论当前界面语言如何，都把 update.json 的英文正文一并取回；
  // 这样用户在应用内切换语言时可以立即重建正文，不需要重启或重新检查。
  try {
    let staticReleases: ReleaseInfo[];
    try {
      // GitHub Raw 更新最及时；jsDelivr 缓存可能滞后，作为兜底
      staticReleases = await fetchStaticReleases(STATIC_UPDATE_RAW_URL);
    } catch {
      staticReleases = await fetchStaticReleases();
    }
    const english = new Map<string, string>();
    for (const item of staticReleases) {
      const text = (item.bodyEn ?? '').trim();
      if (text.length > 0) {
        english.set(item.version, text);
      }
    }
    for (const item of releases) {
      if (english.has(item.version)) {
        item.bodyEn = english.get(item.version);
      }
    }
  } catch {
    // 英文正文拿不到时保留原文，不阻断更新检查
  }
  return buildUpdateInfo(releases, currentVersion, language);
}

/**
 * 按当前界面语言重建更新说明（不重新请求网络）。
 * 用于应用内切换语言后立即刷新弹窗内容；缺失英文正文时回退中文。
 */
export function localizedUpdateMarkdown(info: UpdateInfo, language: 'zh' | 'en'): string {
  const bodyOf = (item: ReleaseInfo): string => {
    const english = (item.bodyEn ?? '').trim();
    return language === 'en' && english.length > 0 ? english : item.body;
  };
  return info.versions
    .filter((item) => stripDuplicateTitle(bodyOf(item)).length > 0)
    .map((item) => `## v${item.version}\n\n${stripDuplicateTitle(bodyOf(item))}`)
    .join('\n\n---\n\n');
}
