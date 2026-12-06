/**
 * GitHub Release 检查更新。
 *
 * 只在两种时机联网：App 启动后每日一次自动检查、设置页手动检查。
 * 公开仓库无需 token；请求只带 Accept 头，不上传任何本地数据。
 *
 * 版本聚合规则：当前版本 < v ≤ 最新版本的所有 Release 按版本升序拼接，
 * 因此从 2.2.9 直接升到 2.3.5 时，弹窗会显示 2.3.0 … 2.3.5 每个版本的内容。
 */

export const UPDATE_OWNER = 'Starsyear1';
export const UPDATE_REPO = 'genepocket';
export const RELEASES_API = `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases?per_page=100`;
export const RELEASES_PAGE = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases`;

export interface ReleaseInfo {
  /** 去掉 v 前缀的版本号，如 2.3.5 */
  version: string;
  /** 原始 tag，如 v2.3.5 */
  tag: string;
  /** Release 正文（Markdown） */
  body: string;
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
const REQUEST_TIMEOUT_MS = 8000;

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
export function buildUpdateInfo(releases: ReleaseInfo[], currentVersion: string): UpdateInfo | null {
  if (parseVersion(currentVersion) === null) {
    return null;
  }
  const newer = releases
    .filter((item) => compareVersions(item.version, currentVersion) > 0)
    .sort((a, b) => compareVersions(a.version, b.version));
  if (newer.length === 0) {
    return null;
  }
  const withBody = newer.filter((item) => stripDuplicateTitle(item.body).length > 0);
  const markdown = withBody
    .map((item) => `## v${item.version}\n\n${stripDuplicateTitle(item.body)}`)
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

/** 拉取全部 Release（draft / prerelease / 非法版本已过滤）；失败抛错 */
export async function fetchReleases(): Promise<ReleaseInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }
    const payload: unknown = await res.json();
    if (!Array.isArray(payload)) {
      throw new Error('Unexpected GitHub API payload');
    }
    return payload
      .map(normalizeRelease)
      .filter((item): item is ReleaseInfo => item !== null);
  } finally {
    clearTimeout(timer);
  }
}

/** 检查更新：返回 null = 已是最新；网络/接口异常会抛错，由调用方提示 */
export async function checkForUpdate(currentVersion: string): Promise<UpdateInfo | null> {
  const releases = await fetchReleases();
  return buildUpdateInfo(releases, currentVersion);
}
