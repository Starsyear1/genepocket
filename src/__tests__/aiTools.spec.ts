import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { aiToolDefinitions, buildToolOutline, runTool } from '../core/ai/tools';
import {
  installPluginPackage,
  listPlugins,
  parsePluginPackage,
  pluginCommands,
  pluginToolDefinitions,
  pluginToolName,
  removePlugin,
  setPluginEnabled,
  syncPluginsFromDisk,
} from '../core/ai/plugins';

beforeEach(() => {
  // node 环境没有 localStorage：给插件存储一个内存实现
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      store.set(key, value);
    },
    removeItem: (key: string): void => {
      store.delete(key);
    },
    clear: (): void => store.clear(),
  });
});

describe('AI 工具注册表', () => {
  it('内置工具已覆盖文件、引物库、酶切、ORF、序列查找与引物评估', () => {
    const names = aiToolDefinitions().map((item) => item.function.name);
    for (const expected of [
      'list_files',
      'find_files',
      'get_file_info',
      'read_sequence',
      'list_file_primers',
      'find_features',
      'search_primer_library',
      'list_enzymes',
      'enzyme_sites',
      'digest_fragments',
      'find_orfs',
      'search_sequence',
      'primer_stats',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('找不到文件时返回可读提示而不是抛异常', async () => {
    const outcome = await runTool('get_file_info', JSON.stringify({ file: '不存在的文件' }));
    expect(outcome.text).toContain('没有找到');
  });

  it('未知工具名给出明确提示', async () => {
    const outcome = await runTool('no_such_tool', '{}');
    expect(outcome.text).toContain('未知工具');
  });

  it('记忆大纲包含数据概览与工具清单', () => {
    const outline = buildToolOutline();
    expect(outline).toContain('可用工具');
    expect(outline).toContain('search_primer_library');
    expect(outline).toContain('引物库');
  });

  it('引物评估能算出 Tm 与 GC', async () => {
    const outcome = await runTool(
      'primer_stats',
      JSON.stringify({ sequence: 'ATGGCTGCCGCGCGGCACCAG' }),
    );
    expect(outcome.text).toContain('Tm');
    expect(outcome.text).toContain('GC');
  });
});

describe('AI 插件包', () => {
  const manifest = {
    id: 'demo.primer-plugin',
    name: '示例插件',
    version: '1.0.0',
    permissions: ['read'],
    tools: [{ name: 'echo', description: '回显', parameters: { type: 'object', properties: {} } }],
  };

  function pack(files: Record<string, string>): Uint8Array {
    const entries: Record<string, Uint8Array> = {};
    for (const [name, text] of Object.entries(files)) {
      entries[name] = strToU8(text);
    }
    return zipSync(entries);
  }

  it('缺少 index.js 时拒绝安装', () => {
    const parsed = parsePluginPackage(pack({ 'manifest.json': JSON.stringify(manifest) }));
    expect('error' in parsed).toBe(true);
  });

  it('合法包解析出 manifest 与代码', () => {
    const parsed = parsePluginPackage(
      pack({
        'manifest.json': JSON.stringify(manifest),
        'index.js': 'self.runTool = async () => "ok";',
      }),
    );
    expect('manifest' in parsed).toBe(true);
    if ('manifest' in parsed) {
      expect(parsed.manifest.tools[0].name).toBe('echo');
    }
  });

  it('安装后出现在工具清单与斜杠命令里，停用后消失', async () => {
    const code = 'self.runTool = async () => "ok";';
    const result = await installPluginPackage({
      manifest: {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        permissions: ['read'],
        tools: manifest.tools,
      },
      code,
      assets: [],
    });
    expect(result.ok).toBe(true);
    const expected = pluginToolName(manifest.id, 'echo');
    expect(pluginToolDefinitions().map((item) => item.function.name)).toContain(expected);
    expect(pluginCommands().map((item) => item.command)).toContain(`${manifest.id}.echo`);
    setPluginEnabled(manifest.id, false);
    expect(pluginToolDefinitions()).toHaveLength(0);
    await removePlugin(manifest.id);
    expect(listPlugins()).toHaveLength(0);
  });

  it('扫描目录在浏览器环境回退到缓存，不报错', async () => {
    const result = await syncPluginsFromDisk();
    expect(result.errors).toEqual([]);
  });
});
