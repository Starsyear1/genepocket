/**
 * Android 原生文件工具（Capacitor 插件 FileTools / SAF 零权限版）。
 *
 * 存储模型：
 * - 用户一次性在系统选择器里选中「Download」，本应用自动在其中创建 GenePocket 子目录
 *   → 真实路径 /storage/emulated/0/Download/GenePocket（零存储权限，文件管理器可见）
 * - 目录/文件操作用 SAF（DocumentsContract），Web 层展示的路径始终是真实绝对路径
 * - 说明书 PDF 存在 App 专属外部目录 Android/data/cn.genepocket.app/files/manuals
 *   （同样零权限，可用系统应用打开）
 *
 * Web 端（vite dev / 浏览器）全部降级为 no-op，不影响 <input type=file> 导入。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

import { base64ToBytes } from './intentFile';

export interface PickedNativeFile {
  name: string;
  mime: string;
  size: number;
  base64: string;
  uri: string;
  displayPath: string;
}

/** GenePocket 目录里的一个文件（自动识别的磁盘条目） */
export interface GenePocketDiskEntry {
  /** 相对 GenePocket 的路径，如 质粒/pUC19.gb */
  relative: string;
  name: string;
  size: number;
  modified: number;
}

/** App 专属目录（Android/data/<包名>/files）里的 PDF */
export interface AppPdfEntry {
  name: string;
  path: string;
  size: number;
  modified: number;
}

interface FileToolsPlugin {
  pickFiles: () => Promise<{ cancelled: boolean; files: PickedNativeFile[] }>;
  pickPdf: () => Promise<{ cancelled: boolean; files: PickedNativeFile[] }>;
  selectStorageRoot: () => Promise<{ ok: boolean; reason?: string; path?: string; uri?: string }>;
  getStorageRoot: () => Promise<{ ok: boolean; path: string; uri: string }>;
  listFiles: () => Promise<{ ok: boolean; files: GenePocketDiskEntry[] }>;
  readFile: (options: {
    relative: string;
  }) => Promise<{ ok: boolean; reason?: string; size?: number; base64?: string }>;
  ensureDir: (options: { relative: string }) => Promise<{ ok: boolean; path?: string; reason?: string }>;
  writeFile: (options: {
    relative: string;
    base64: string;
    mime: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string; uri?: string }>;
  writeText: (options: {
    relative: string;
    text: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string }>;
  pathExists: (options: { relative?: string }) => Promise<{ exists: boolean }>;
  renamePath: (options: {
    relative: string;
    name: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string }>;
  movePath: (options: {
    relative: string;
    targetRelative: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string; uri?: string }>;
  copyPath: (options: {
    relative: string;
    targetRelative: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string; uri?: string }>;
  deletePath: (options: { relative: string }) => Promise<{ ok: boolean; reason?: string }>;
  openPath: (options: { relative: string; mime: string }) => Promise<{ ok: boolean; reason?: string }>;
  openAppFile: (options: { path: string; mime: string }) => Promise<{ ok: boolean; reason?: string }>;
  saveUriToRoot: (options: {
    uri: string;
    name: string;
    mime: string;
    relativeDir: string;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; relative?: string; uri?: string }>;
  downloadToPublic: (options: {
    url: string;
    fileName: string;
    overwrite?: boolean;
  }) => Promise<{ ok: boolean; reason?: string; path?: string; shared?: boolean }>;
  saveAppFile: (options: {
    name: string;
    base64: string;
    overwrite?: boolean;
  }) => Promise<{ ok: boolean; reason?: string; path?: string }>;
  saveAppFileRaw: (options: {
    name: string;
    base64: string;
    overwrite?: boolean;
  }) => Promise<{ ok: boolean; reason?: string; path?: string }>;
  listAppPdfs: () => Promise<{ ok: boolean; files: AppPdfEntry[] }>;
  readAppFile: (options: {
    path: string;
  }) => Promise<{ ok: boolean; reason?: string; base64?: string }>;
  deleteAppFile: (options: { path: string }) => Promise<{ ok: boolean; reason?: string }>;
  openAppSettings: () => Promise<void>;
  deleteUri: (options: {
    uri: string;
    name?: string;
    size?: number;
    path?: string | null;
  }) => Promise<{ ok: boolean; reason?: string; via?: string }>;
  shareFiles: (options: {
    files: Array<{ path: string; name: string; mime: string }>;
    title?: string;
  }) => Promise<{ ok: boolean; count?: number; reason?: string }>;
}

const FileTools = registerPlugin<FileToolsPlugin>('FileTools');

export function isNativeFileTools(): boolean {
  return Capacitor.isNativePlatform();
}

/** 一次分享多个文件（原生 ACTION_SEND_MULTIPLE，只弹一次系统面板） */
export async function shareFilePaths(
  files: Array<{ path: string; name: string; mime: string }>,
  title?: string,
): Promise<{ ok: boolean; count: number }> {
  if (!isNativeFileTools() || files.length === 0) {
    return { ok: false, count: 0 };
  }
  try {
    const result = await FileTools.shareFiles({ files, title });
    return { ok: result.ok, count: result.count ?? 0 };
  } catch {
    return { ok: false, count: 0 };
  }
}

/** 公共根目录（Download 下的 GenePocket） */
export const GENEPOCKET_ROOT = '/storage/emulated/0/Download/GenePocket';

/** 绝对路径 → GenePocket 相对路径（不在根目录下返回 null） */
export function toRelativePath(absolute: string): string | null {
  if (absolute === GENEPOCKET_ROOT) {
    return '';
  }
  if (absolute.startsWith(`${GENEPOCKET_ROOT}/`)) {
    return absolute.slice(GENEPOCKET_ROOT.length + 1);
  }
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 原生 SAF 多选；Web 返回 null，调用方回退到 input */
export async function pickNativeFiles(): Promise<PickedNativeFile[] | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.pickFiles();
    if (result.cancelled) {
      return [];
    }
    return result.files;
  } catch (err) {
    console.warn('[gp:fileTools] pick failed, fallback to input', err);
    return null;
  }
}

/** 选择 PDF 说明书（只显示 PDF） */
export async function pickPdfFile(): Promise<PickedNativeFile | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.pickPdf();
    if (result.cancelled || result.files.length === 0) {
      return null;
    }
    return result.files[0];
  } catch {
    return null;
  }
}

export function pickedFileBytes(file: PickedNativeFile): Uint8Array {
  return base64ToBytes(file.base64);
}

// ---------------------------------------------------------------------------
// 存储根（Download/GenePocket）
// ---------------------------------------------------------------------------

/** 当前已授权的根目录；未选择返回 null */
export async function getStorageRoot(): Promise<{ path: string; uri: string } | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.getStorageRoot();
    return result.ok ? { path: result.path, uri: result.uri } : null;
  } catch {
    return null;
  }
}

/** 打开系统选择器让用户选择 Download（插件会自动创建/复用 GenePocket） */
export async function selectStorageRoot(): Promise<{ ok: boolean; reason?: string; path?: string }> {
  if (!isNativeFileTools()) {
    return { ok: false, reason: 'web' };
  }
  try {
    return await FileTools.selectStorageRoot();
  } catch {
    return { ok: false, reason: 'permission' };
  }
}

/** 递归列出 GenePocket 内的文件（未授权返回 null） */
export async function listGenePocketFiles(): Promise<GenePocketDiskEntry[] | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.listFiles();
    return result.ok ? result.files : null;
  } catch {
    return null;
  }
}

/** 读取 GenePocket 内的文件内容（失败返回 null） */
export async function readGenePocketFile(relative: string): Promise<Uint8Array | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.readFile({ relative });
    if (!result.ok || typeof result.base64 !== 'string') {
      return null;
    }
    return base64ToBytes(result.base64);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// GenePocket 内真实文件 / 文件夹（SAF）
// ---------------------------------------------------------------------------

/** 确保真实目录存在（Web 端 no-op） */
export async function ensureRealDir(path: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return true;
  }
  const relative = toRelativePath(path);
  if (relative === null) {
    return false;
  }
  try {
    const result = await FileTools.ensureDir({ relative });
    return result.ok;
  } catch {
    return false;
  }
}

/** 写 UTF-8 文本到真实文件（Web 端 no-op） */
export async function writeRealText(path: string, text: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return true;
  }
  const relative = toRelativePath(path);
  if (relative === null) {
    return false;
  }
  try {
    const result = await FileTools.writeText({ relative, text });
    return result.ok;
  } catch {
    return false;
  }
}

/** 真实路径是否存在 */
export async function realPathExists(path: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  const relative = toRelativePath(path);
  if (relative === null) {
    return false;
  }
  try {
    const result = await FileTools.pathExists({ relative });
    return result.exists;
  } catch {
    return false;
  }
}

/**
 * 重命名 / 移动真实文件或文件夹（src/dst 都是绝对路径）。
 * 成功返回真实的新绝对路径（系统可能对非法字符做替换），失败返回 null。
 */
export async function renameRealPath(src: string, dst: string): Promise<string | null> {
  if (!isNativeFileTools()) {
    return dst;
  }
  const from = toRelativePath(src);
  const to = toRelativePath(dst);
  if (from === null || to === null) {
    return null;
  }
  try {
    const result = await FileTools.movePath({ relative: from, targetRelative: to });
    if (!result.ok) {
      return null;
    }
    const relative = result.relative ?? to;
    return `${GENEPOCKET_ROOT}/${relative}`;
  } catch {
    return null;
  }
}

/** 删除真实文件或文件夹（递归） */
export async function deleteRealPath(path: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return true;
  }
  const relative = toRelativePath(path);
  if (relative === null) {
    return false;
  }
  try {
    const result = await FileTools.deletePath({ relative });
    return result.ok;
  } catch {
    return false;
  }
}

/** 复制真实文件或文件夹 */
export async function copyRealPath(src: string, dst: string): Promise<string | null> {
  if (!isNativeFileTools()) {
    return dst;
  }
  const from = toRelativePath(src);
  const to = toRelativePath(dst);
  if (from === null || to === null) {
    return null;
  }
  try {
    const result = await FileTools.copyPath({ relative: from, targetRelative: to });
    return result.ok ? result.path ?? dst : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 导入 / 复制 / 说明书
// ---------------------------------------------------------------------------

/** 把导入的序列写入 GenePocket 的某个相对目录（自动重名加序号） */
export async function copyToPublicFolder(
  name: string,
  bytes: Uint8Array,
  mime: string,
  relativeDir = '',
): Promise<{ ok: boolean; path?: string }> {
  if (!isNativeFileTools()) {
    return { ok: false };
  }
  const relative = relativeDir.length === 0 ? name : `${relativeDir}/${name}`;
  try {
    const result = await FileTools.writeFile({
      relative,
      base64: bytesToBase64(bytes),
      mime: mime.length > 0 ? mime : 'application/octet-stream',
    });
    return result.ok ? { ok: true, path: result.path } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * 确保 GenePocket 里有这份文件：
 * 目标位置已有同名且内容一致的文件 → 直接复用，不再生成「xxx (2).gb」；
 * 否则正常写入（同目录已有同名但内容不同时，原生层仍会自动加序号，不覆盖）。
 */
export async function ensurePublicFile(
  name: string,
  bytes: Uint8Array,
  mime: string,
  relativeDir = '',
): Promise<{ ok: boolean; path?: string; reused?: boolean }> {
  if (!isNativeFileTools()) {
    return { ok: false };
  }
  const relative = relativeDir.length === 0 ? name : `${relativeDir}/${name}`;
  const entries = await listGenePocketFiles();
  const existing = entries?.find((entry) => entry.relative === relative);
  if (existing !== undefined && existing.size === bytes.length) {
    const existingBytes = await readGenePocketFile(relative);
    if (existingBytes !== null && bytesEqual(existingBytes, bytes)) {
      return { ok: true, path: `${GENEPOCKET_ROOT}/${relative}`, reused: true };
    }
  }
  return copyToPublicFolder(name, bytes, mime, relativeDir);
}

/** 两份字节是否完全一致 */
function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** 把 content:// 文件另存到 GenePocket（系统「用其他应用打开」时使用） */
export async function saveUriToRoot(
  uri: string,
  name: string,
  mime: string,
  relativeDir = '',
): Promise<{ ok: boolean; path?: string; uri?: string }> {
  if (!isNativeFileTools()) {
    return { ok: false };
  }
  try {
    const result = await FileTools.saveUriToRoot({ uri, name, mime, relativeDir });
    return result.ok ? { ok: true, path: result.path, uri: result.uri } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** 下载供应商说明书 PDF 到 Android/data/<包名>/files/manuals/<酶名>/（零权限） */
export async function downloadVendorPdf(
  url: string,
  fileName: string,
  overwrite = true,
  folder?: string,
): Promise<{ ok: boolean; path?: string; shared?: boolean }> {
  if (!isNativeFileTools()) {
    window.open(url, '_blank', 'noopener');
    return { ok: false };
  }
  const relative = folder !== undefined && folder.length > 0 ? `${folder}/${fileName}` : fileName;
  try {
    const result = await FileTools.downloadToPublic({ url, fileName: relative, overwrite });
    return result.ok ? { ok: true, path: result.path, shared: result.shared } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * 把字节写入 App 专属目录 Android/data/<包名>/files 下的任意相对路径
 * （回收站迁移文件用；relativeName 支持 `trash/20261128/153012-ab12cd/x.gb` 这种多级目录）。
 */
export async function saveAppBytes(
  relativeName: string,
  bytes: Uint8Array,
  overwrite = true,
): Promise<{ ok: boolean; path?: string }> {
  if (!isNativeFileTools()) {
    return { ok: false };
  }
  try {
    const result = await FileTools.saveAppFileRaw({
      name: relativeName,
      base64: bytesToBase64(bytes),
      overwrite,
    });
    return result.ok ? { ok: true, path: result.path } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** 把 PDF 说明书副本写入 App 专属目录（Android/data/<包名>/files/manuals/<酶名>/） */
export async function saveManualCopy(  name: string,
  bytes: Uint8Array,
  overwrite = true,
  folder?: string,
): Promise<{ ok: boolean; path?: string }> {
  if (!isNativeFileTools()) {
    return { ok: false };
  }
  const relative = folder !== undefined && folder.length > 0 ? `${folder}/${name}` : name;
  try {
    const result = await FileTools.saveAppFile({
      name: relative,
      base64: bytesToBase64(bytes),
      overwrite,
    });
    return result.ok ? { ok: true, path: result.path } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** 扫描 App 专属目录里的 PDF（系统文件选择器无法进入 Android/data，改由 App 自己扫描） */
export async function listAppPdfs(): Promise<AppPdfEntry[]> {
  if (!isNativeFileTools()) {
    return [];
  }
  try {
    const result = await FileTools.listAppPdfs();
    return result.ok ? result.files : [];
  } catch {
    return [];
  }
}

/** 读取 App 专属目录里的 PDF 内容（路径必须在 Android/data/<包名>/files 内） */
export async function readAppFile(path: string): Promise<Uint8Array | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  try {
    const result = await FileTools.readAppFile({ path });
    if (!result.ok || typeof result.base64 !== 'string') {
      return null;
    }
    return base64ToBytes(result.base64);
  } catch {
    return null;
  }
}

/** 删除 App 专属目录里的说明书文件（失败返回 false，不抛出） */
export async function deleteAppFile(path: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  try {
    const result = await FileTools.deleteAppFile({ path });
    return result.ok;
  } catch {
    return false;
  }
}

/** 用系统应用打开 App 专属目录里的文件（说明书 PDF） */
export async function viewLocalFile(path: string, mime = 'application/pdf'): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  try {
    const result = await FileTools.openAppFile({ path, mime });
    return result.ok;
  } catch {
    return false;
  }
}

/** 用系统应用打开 GenePocket 内的文件（真实路径 → SAF URI） */
export async function openGenePocketFile(absolutePath: string, mime: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  const relative = toRelativePath(absolutePath);
  if (relative === null) {
    return false;
  }
  try {
    const result = await FileTools.openPath({ relative, mime });
    return result.ok;
  } catch {
    return false;
  }
}

/** 打开系统「应用详情」页，用户可在此设置默认打开方式 */
export async function openAppSettings(): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  try {
    await FileTools.openAppSettings();
    return true;
  } catch {
    return false;
  }
}

/** 删除导入前的原文件（content:// 或 SAF document URI） */
export async function deleteOriginalUri(uri: string): Promise<boolean> {
  if (!isNativeFileTools() || uri.length === 0) {
    return false;
  }
  try {
    const result = await FileTools.deleteUri({ uri });
    return result.ok;
  } catch {
    return false;
  }
}

export type DeleteSourceReason =
  | 'noaccess'
  | 'permission'
  | 'notfound'
  | 'ambiguous'
  | 'failed'
  | 'web';

export interface DeleteSourceResult {
  ok: boolean;
  reason?: DeleteSourceReason;
}

function normalizeDeleteReason(reason: string | undefined): DeleteSourceReason {
  if (
    reason === 'noaccess' ||
    reason === 'permission' ||
    reason === 'notfound' ||
    reason === 'ambiguous'
  ) {
    return reason;
  }
  return 'failed';
}

/**
 * 删除导入前的源文件：
 * 1) 原生依次尝试：URI 直删 → 直接删文件路径 → 授权树内按路径精确定位 → 名称/大小搜索；
 * 2) 返回 noaccess（授权树不覆盖源文件目录）时，强制重新选择 Download 再试。
 * 说明：「所有文件访问」兜底暂时移除，先用重新授权 Download 的链路排查问题。
 */
export async function deleteSourceFile(options: {
  uri: string;
  name: string;
  size?: number;
  path?: string | null;
}): Promise<DeleteSourceResult> {
  if (!isNativeFileTools()) {
    return { ok: false, reason: 'web' };
  }
  const uri = options.uri ?? '';
  const name = options.name ?? '';
  const size = options.size ?? 0;
  const path = options.path ?? null;
  const attempt = () => FileTools.deleteUri({ uri, name, size, path });

  try {
    const first = await attempt();
    if (first.ok) {
      return { ok: true };
    }
    let reason = normalizeDeleteReason(first.reason);
    const root = await getStorageRoot();
    const needsGrant = first.reason === 'noaccess' || root === null;
    if (needsGrant) {
      // 常见原因：只授权了 GenePocket，授权树不覆盖 Download/Weixin → 重新选择 Download
      const picked = await selectStorageRoot();
      if (!picked.ok) {
        return { ok: false, reason: reason === 'noaccess' ? 'noaccess' : 'permission' };
      }
      const retry = await attempt();
      if (retry.ok) {
        return { ok: true };
      }
      reason = normalizeDeleteReason(retry.reason);
    }
    return { ok: false, reason };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
