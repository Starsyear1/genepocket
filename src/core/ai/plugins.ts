/**
 * AI 插件：Download/GenePocket/Plugin 下「一个插件一个文件夹」。
 *
 * 目录结构：
 *   Plugin/primer-batch/manifest.json   { id, name, version, permissions[], tools[] }
 *   Plugin/primer-batch/index.js        必须定义 runTool(toolName, args, api)
 *   Plugin/primer-batch/assets/*        可选文本资源
 *
 * 来源：用户自己把文件夹拷进去，或在 App 内导入 .gpz/.zip（自动解到该目录）。
 * 运行：隔离 Web Worker，禁网、禁 importScripts；需要数据只能 api.call 回调宿主工具，
 * 且必须与 manifest 的权限匹配（read → 只读工具，compute → 计算工具）。
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { getLanguage } from '../../i18n';
import {
  GENEPOCKET_ROOT,
  deleteRealPath,
  ensureRealDir,
  isNativeFileTools,
  listGenePocketFiles,
  readGenePocketFile,
  writeRealText,
} from '../../native/fileTools';
import type { ToolDefinition } from './client';

const CACHE_KEY = 'gp.ai.plugins.v1';
const ENABLED_KEY = 'gp.ai.plugins.enabled.v1';
/** 插件目录（相对 Download/GenePocket） */
export const PLUGIN_DIR = 'Plugin';
/** 单个插件脚本上限 */
const MAX_CODE_BYTES = 256 * 1024;
/** 单次插件调用超时 */
const RUN_TIMEOUT_MS = 20000;

export type PluginPermission = 'read' | 'compute';

export interface PluginToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  permissions: PluginPermission[];
  tools: PluginToolSpec[];
}

export interface InstalledPlugin {
  manifest: PluginManifest;
  code: string;
  installedAt: number;
  enabled: boolean;
}

export interface PluginCallOutcome {
  text: string;
  label: string;
}

function zh(): boolean {
  return getLanguage() !== 'en';
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 粗校验 manifest；返回错误信息或规范化后的清单 */
export function normalizeManifest(value: unknown): { manifest: PluginManifest } | { error: string } {
  if (value === null || typeof value !== 'object') {
    return { error: zh() ? 'manifest.json 不是对象' : 'manifest.json is not an object' };
  }
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const version = typeof raw.version === 'string' ? raw.version.trim() : '1.0.0';
  if (!/^[a-zA-Z0-9._-]{3,64}$/.test(id)) {
    return {
      error: zh()
        ? 'manifest.id 只能包含字母、数字、点、下划线、连字符（3–64 位）'
        : 'manifest.id must match [a-zA-Z0-9._-]{3,64}',
    };
  }
  if (name === '') {
    return { error: zh() ? 'manifest.name 不能为空' : 'manifest.name is required' };
  }
  const permissions: PluginPermission[] = [];
  for (const item of asArray(raw.permissions)) {
    if (item === 'read' || item === 'compute') {
      permissions.push(item);
    }
  }
  const tools: PluginToolSpec[] = [];
  for (const item of asArray(raw.tools)) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const tool = item as Record<string, unknown>;
    const toolName = typeof tool.name === 'string' ? tool.name.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(toolName)) {
      continue;
    }
    tools.push({
      name: toolName,
      description: typeof tool.description === 'string' ? tool.description : toolName,
      parameters:
        tool.parameters !== null && typeof tool.parameters === 'object'
          ? (tool.parameters as Record<string, unknown>)
          : { type: 'object', properties: {}, required: [] },
    });
  }
  if (tools.length === 0) {
    return {
      error: zh() ? 'manifest.tools 至少要有 1 个工具' : 'manifest.tools needs at least one tool',
    };
  }
  return {
    manifest: {
      id,
      name,
      version,
      ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
      ...(typeof raw.author === 'string' ? { author: raw.author } : {}),
      permissions,
      tools,
    },
  };
}

// ---------------------------------------------------------------------------
// 启停状态与本地缓存（磁盘是唯一事实来源，localStorage 只做同步缓存）
// ---------------------------------------------------------------------------

function readEnabledMap(): Record<string, boolean> {
  if (typeof localStorage === 'undefined') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ENABLED_KEY) ?? '{}');
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeEnabledMap(map: Record<string, boolean>): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(ENABLED_KEY, JSON.stringify(map));
  } catch {
    // 配额满时忽略
  }
}

export function setPluginEnabled(id: string, enabled: boolean): void {
  const map = readEnabledMap();
  map[id] = enabled;
  writeEnabledMap(map);
  save(listPlugins().map((item) => (item.manifest.id === id ? { ...item, enabled } : item)));
}

/** 读取缓存（同步接口，供工具清单 / 记忆大纲使用） */
export function listPlugins(): InstalledPlugin[] {
  if (typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) {
      return [];
    }
    const enabled = readEnabledMap();
    return parsed.filter((item): item is InstalledPlugin => {
      if (item === null || typeof item !== 'object') {
        return false;
      }
      const plugin = item as InstalledPlugin;
      if (typeof plugin.code !== 'string') {
        return false;
      }
      const normalized = normalizeManifest(plugin.manifest);
      return 'manifest' in normalized;
    }).map((item) => ({
      ...item,
      enabled: enabled[item.manifest.id] ?? item.enabled,
    }));
  } catch {
    return [];
  }
}

function save(list: readonly InstalledPlugin[]): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list));
  } catch {
    // 配额满时插件仍在当前会话可用
  }
}

/**
 * 扫描 Download/GenePocket/Plugin：一个子文件夹一个插件。
 * 浏览器 / 未授权时回退到缓存，不报错。
 */
export async function syncPluginsFromDisk(): Promise<{ count: number; errors: string[] }> {
  if (!isNativeFileTools()) {
    return { count: listPlugins().length, errors: [] };
  }
  const files = await listGenePocketFiles();
  if (files === null) {
    return {
      count: listPlugins().length,
      errors: [zh() ? '未授权 Download/GenePocket，插件目录暂不可用' : 'Storage not granted'],
    };
  }
  const manifests = files.filter((file) =>
    new RegExp(`^${PLUGIN_DIR}/[^/]+/manifest\\.json$`, 'i').test(file.relative),
  );
  const plugins: InstalledPlugin[] = [];
  const errors: string[] = [];
  const enabled = readEnabledMap();
  for (const entry of manifests) {
    const folder = entry.relative.split('/')[1];
    try {
      const manifestBytes = await readGenePocketFile(`${PLUGIN_DIR}/${folder}/manifest.json`);
      const codeBytes = await readGenePocketFile(`${PLUGIN_DIR}/${folder}/index.js`);
      if (manifestBytes === null || codeBytes === null) {
        errors.push(zh() ? `${folder}：缺少 manifest.json 或 index.js` : `${folder}: missing files`);
        continue;
      }
      const normalized = normalizeManifest(JSON.parse(strFromU8(manifestBytes)));
      if ('error' in normalized) {
        errors.push(`${folder}：${normalized.error}`);
        continue;
      }
      plugins.push({
        manifest: normalized.manifest,
        code: strFromU8(codeBytes),
        installedAt: entry.modified || Date.now(),
        enabled: enabled[normalized.manifest.id] ?? true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${folder}：${message}`);
    }
  }
  save(plugins);
  return { count: plugins.length, errors };
}

// ---------------------------------------------------------------------------
// 导入 .gpz / .zip
// ---------------------------------------------------------------------------

export interface PluginPackage {
  manifest: PluginManifest;
  code: string;
  /** 包内其它文本文件（assets/…），安装时一并写到插件目录 */
  assets: Array<{ name: string; text: string }>;
}

const TEXT_ASSET = /\.(json|js|csv|tsv|txt|md|fasta|fa)$/i;

/** 解析插件包（zip），不落盘 */
export function parsePluginPackage(bytes: Uint8Array): PluginPackage | { error: string } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => file.name !== '' && !file.name.endsWith('/') && !/(^|\/)__MACOSX\//.test(file.name),
    });
  } catch {
    return { error: zh() ? '不是有效的 .gpz（zip）压缩包' : 'Not a valid .gpz (zip) package' };
  }
  // 兼容「压缩包里还套了一层文件夹」：自动把公共前缀剥掉
  const names = Object.keys(files);
  const hasRootManifest = names.includes('manifest.json');
  let prefix = '';
  if (!hasRootManifest) {
    const manifestName = names.find((name) => /^[^/]+\/manifest\.json$/.test(name));
    if (manifestName !== undefined) {
      prefix = `${manifestName.split('/')[0]}/`;
    }
  }
  const pick = (name: string): Uint8Array | undefined => files[`${prefix}${name}`];
  const manifestEntry = pick('manifest.json');
  const codeEntry = pick('index.js');
  if (manifestEntry === undefined) {
    return { error: zh() ? '压缩包里缺少 manifest.json' : 'manifest.json is missing' };
  }
  if (codeEntry === undefined) {
    return { error: zh() ? '压缩包里缺少 index.js' : 'index.js is missing' };
  }
  if (codeEntry.length > MAX_CODE_BYTES) {
    return { error: zh() ? 'index.js 超过 256 KB，请精简插件' : 'index.js exceeds 256 KB' };
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(strFromU8(manifestEntry));
  } catch {
    return { error: zh() ? 'manifest.json 不是合法 JSON' : 'manifest.json is not valid JSON' };
  }
  const normalized = normalizeManifest(manifestRaw);
  if ('error' in normalized) {
    return normalized;
  }
  const assets: Array<{ name: string; text: string }> = [];
  for (const [name, data] of Object.entries(files)) {
    const relative = prefix === '' ? name : name.startsWith(prefix) ? name.slice(prefix.length) : '';
    if (relative === '' || relative === 'manifest.json' || relative === 'index.js') {
      continue;
    }
    if (!TEXT_ASSET.test(relative)) {
      continue;
    }
    assets.push({ name: relative, text: strFromU8(data) });
  }
  return { manifest: normalized.manifest, code: strFromU8(codeEntry), assets };
}

/** 安装：写到 Download/GenePocket/Plugin/<id>/，一个插件一个文件夹（同 id 覆盖） */
export async function installPluginPackage(
  pkg: PluginPackage,
): Promise<{ ok: true; plugin: InstalledPlugin } | { ok: false; error: string }> {
  const folder = `${GENEPOCKET_ROOT}/${PLUGIN_DIR}/${pkg.manifest.id}`;
  if (!isNativeFileTools()) {
    // 浏览器 / 开发环境：只写缓存，方便调试插件
    const plugin: InstalledPlugin = {
      manifest: pkg.manifest,
      code: pkg.code,
      installedAt: Date.now(),
      enabled: true,
    };
    save([...listPlugins().filter((item) => item.manifest.id !== pkg.manifest.id), plugin]);
    return { ok: true, plugin };
  }
  const dirReady = await ensureRealDir(folder);
  if (!dirReady) {
    return {
      ok: false,
      error: zh()
        ? '无法写入 Download/GenePocket/Plugin，请到设置里重新授权 Download 目录'
        : 'Cannot write to Download/GenePocket/Plugin. Re-grant the Download folder.',
    };
  }
  const wroteManifest = await writeRealText(`${folder}/manifest.json`, JSON.stringify(pkg.manifest, null, 2));
  const wroteCode = await writeRealText(`${folder}/index.js`, pkg.code);
  for (const asset of pkg.assets) {
    const target = `${folder}/${asset.name}`;
    const slash = target.lastIndexOf('/');
    if (slash > 0) {
      await ensureRealDir(target.slice(0, slash));
    }
    await writeRealText(target, asset.text);
  }
  if (!wroteManifest || !wroteCode) {
    return {
      ok: false,
      error: zh() ? '写入插件文件失败（存储被占用或未授权）' : 'Failed to write plugin files',
    };
  }
  await syncPluginsFromDisk();
  const installed = listPlugins().find((item) => item.manifest.id === pkg.manifest.id);
  if (installed === undefined) {
    return { ok: false, error: zh() ? '插件写入后扫描不到' : 'Plugin not found after install' };
  }
  return { ok: true, plugin: installed };
}

/** 删除：清掉磁盘目录 + 缓存 */
export async function removePlugin(id: string): Promise<void> {
  save(listPlugins().filter((item) => item.manifest.id !== id));
  if (!isNativeFileTools()) {
    return;
  }
  // 逐个文件删除（SAF 不支持递归删目录时也能清干净）
  const files = await listGenePocketFiles();
  if (files === null) {
    return;
  }
  const prefix = `${PLUGIN_DIR}/${id}/`;
  for (const file of files.filter((item) => item.relative.startsWith(prefix))) {
    await deleteRealPath(`${GENEPOCKET_ROOT}/${file.relative}`);
  }
  await deleteRealPath(`${GENEPOCKET_ROOT}/${PLUGIN_DIR}/${id}`);
}

// ---------------------------------------------------------------------------
// 工具注册
// ---------------------------------------------------------------------------

/** 插件工具对外的函数名：加前缀避免与内置工具重名（OpenAI 限制 64 字符） */
export function pluginToolName(pluginId: string, tool: string): string {
  const slug = pluginId.replace(/[^a-zA-Z0-9]/g, '_');
  return `gp_${slug}_${tool}`.slice(0, 64);
}

/** 斜杠命令名：/<插件id>.<工具名>，短且可读 */
export function pluginCommandName(pluginId: string, tool: string): string {
  return `${pluginId}.${tool}`;
}

export function pluginToolDefinitions(): ToolDefinition[] {
  const out: ToolDefinition[] = [];
  for (const plugin of listPlugins()) {
    if (!plugin.enabled) {
      continue;
    }
    for (const tool of plugin.manifest.tools) {
      out.push({
        type: 'function',
        function: {
          name: pluginToolName(plugin.manifest.id, tool.name),
          description: `[插件 ${plugin.manifest.name}] ${tool.description}`,
          parameters: tool.parameters,
        },
      });
    }
  }
  return out;
}

/** 斜杠命令清单（插件工具 + 调用示例） */
export function pluginCommands(): Array<{ command: string; description: string; tool: string }> {
  const out: Array<{ command: string; description: string; tool: string }> = [];
  for (const plugin of listPlugins()) {
    if (!plugin.enabled) {
      continue;
    }
    for (const tool of plugin.manifest.tools) {
      out.push({
        command: pluginCommandName(plugin.manifest.id, tool.name),
        description: `${plugin.manifest.name}：${tool.description}`,
        tool: pluginToolName(plugin.manifest.id, tool.name),
      });
    }
  }
  return out;
}

export function pluginOutlineLines(): string[] {
  const plugins = listPlugins().filter((item) => item.enabled);
  if (plugins.length === 0) {
    return [];
  }
  return plugins.map(
    (plugin) =>
      `- [插件] ${plugin.manifest.name} v${plugin.manifest.version}（/${plugin.manifest.id}.<工具>）：${plugin.manifest.tools
        .map((tool) => tool.name)
        .join(', ')}`,
  );
}

interface PluginLookup {
  plugin: InstalledPlugin;
  toolName: string;
}

function lookup(publicName: string): PluginLookup | null {
  for (const plugin of listPlugins()) {
    if (!plugin.enabled) {
      continue;
    }
    for (const tool of plugin.manifest.tools) {
      if (pluginToolName(plugin.manifest.id, tool.name) === publicName) {
        return { plugin, toolName: tool.name };
      }
    }
  }
  return null;
}

/** 插件 Worker 源码：禁用网络 / 外部脚本，只留 runTool + api.call */
function workerSource(code: string): string {
  return `
'use strict';
self.fetch = function () { return Promise.reject(new Error('plugin network is disabled')); };
self.importScripts = function () { throw new Error('plugin importScripts is disabled'); };
if (typeof self.XMLHttpRequest !== 'undefined') {
  self.XMLHttpRequest = function () { throw new Error('plugin network is disabled'); };
}
if (typeof self.WebSocket !== 'undefined') {
  self.WebSocket = function () { throw new Error('plugin network is disabled'); };
}
var pending = new Map();
var seq = 1;
function callHost(name, args) {
  return new Promise(function (resolve, reject) {
    var id = seq++;
    pending.set(id, { resolve: resolve, reject: reject });
    self.postMessage({ kind: 'host-call', id: id, name: name, args: args });
  });
}
self.onmessage = function (event) {
  var msg = event.data;
  if (msg.kind === 'host-result') {
    var waiter = pending.get(msg.id);
    if (!waiter) { return; }
    pending.delete(msg.id);
    if (msg.ok) { waiter.resolve(msg.payload); } else { waiter.reject(new Error(msg.payload)); }
    return;
  }
  if (msg.kind === 'run') {
    Promise.resolve()
      .then(function () {
        if (typeof self.runTool !== 'function') {
          throw new Error('index.js must define runTool(toolName, args, api)');
        }
        return self.runTool(msg.tool, msg.args, { call: callHost });
      })
      .then(function (result) {
        self.postMessage({ kind: 'run-result', ok: true, payload: result == null ? '' : String(result) });
      })
      .catch(function (error) {
        self.postMessage({ kind: 'run-result', ok: false, payload: (error && error.message) || String(error) });
      });
  }
};
${code}
`;
}

export type HostToolCaller = (
  name: string,
  args: unknown,
  permissions: readonly PluginPermission[],
) => Promise<string>;

export async function runPluginTool(
  publicName: string,
  args: unknown,
  hostCall: HostToolCaller,
): Promise<PluginCallOutcome | null> {
  const hit = lookup(publicName);
  if (hit === null) {
    return null;
  }
  if (typeof Worker === 'undefined') {
    return {
      text: zh() ? '当前环境不支持运行插件' : 'Plugins are not supported here',
      label: zh() ? '插件' : 'Plugin',
    };
  }
  const label = `${hit.plugin.manifest.name}·${hit.toolName}`;
  const url = URL.createObjectURL(new Blob([workerSource(hit.plugin.code)], { type: 'text/javascript' }));
  const worker = new Worker(url);
  try {
    const text = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(zh() ? '插件执行超时' : 'Plugin timed out')),
        RUN_TIMEOUT_MS,
      );
      const finish = (error: Error | null, value: string): void => {
        clearTimeout(timer);
        if (error !== null) {
          reject(error);
        } else {
          resolve(value);
        }
      };
      worker.onerror = (event) => finish(new Error(event.message || 'plugin error'), '');
      worker.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          kind?: string;
          id?: number;
          name?: string;
          args?: unknown;
          ok?: boolean;
          payload?: unknown;
        };
        if (msg.kind === 'host-call') {
          void hostCall(String(msg.name), msg.args, hit.plugin.manifest.permissions)
            .then((result) => worker.postMessage({ kind: 'host-result', id: msg.id, ok: true, payload: result }))
            .catch((error: unknown) => {
              const message = error instanceof Error ? error.message : String(error);
              worker.postMessage({ kind: 'host-result', id: msg.id, ok: false, payload: message });
            });
          return;
        }
        if (msg.kind === 'run-result') {
          if (msg.ok === true) {
            finish(null, String(msg.payload ?? ''));
          } else {
            finish(new Error(String(msg.payload ?? 'plugin failed')), '');
          }
        }
      };
      worker.postMessage({ kind: 'run', tool: hit.toolName, args });
    });
    return {
      text: text === '' ? (zh() ? '（插件没有返回内容）' : '(plugin returned nothing)') : text,
      label,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      text: zh() ? `插件 ${label} 执行失败：${message}` : `Plugin ${label} failed: ${message}`,
      label: zh() ? `插件 ${label}` : `Plugin ${label}`,
    };
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

/** 供安装页生成示例包（文档 / 调试用） */
export function samplePluginPackage(): Uint8Array {
  const manifest = {
    id: 'primer-batch',
    name: '引物批量评估',
    version: '1.0.0',
    description: '把引物库里的引物批量算一遍 Tm 与二聚体，按 Tm 排序输出表格',
    permissions: ['read', 'compute'],
    tools: [
      {
        name: 'batch_tm',
        description: '批量计算引物 Tm / GC，入参 query 为名称关键词（可空）',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: '引物名称关键词，可省略' } },
          required: [],
        },
      },
    ],
  };
  const code = `
self.runTool = async function (tool, args, api) {
  if (tool !== 'batch_tm') { return '未知工具：' + tool; }
  var list = await api.call('search_primer_library', { query: (args && args.query) || '', limit: 100 });
  var rows = String(list.text || '').split('\\n').filter(function (line) { return /\\d+\\./.test(line); });
  var out = [];
  for (var i = 0; i < rows.length; i += 1) {
    var seq = rows[i].split('｜')[1];
    if (!seq) { continue; }
    var stats = await api.call('primer_stats', { sequence: seq });
    out.push(rows[i].split('｜')[0] + ' ' + String(stats.text || '').replace(/\\n/g, '；'));
  }
  return out.length === 0 ? '没有匹配的引物。' : out.join('\\n');
};
`;
  const entries: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'index.js': strToU8(code),
  };
  return zipSync(entries);
}
