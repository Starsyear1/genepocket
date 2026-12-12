import { describe, expect, it, vi } from 'vitest';

import {
  STATIC_UPDATE_URL,
  buildUpdateInfo,
  compareVersions,
  fetchReleases,
  findApkUrl,
  localizedUpdateMarkdown,
  normalizeRelease,
  normalizeStaticRelease,
  parseVersion,
  type ReleaseInfo,
} from '../core/update';

function release(
  version: string,
  body = `- ${version} 更新`,
  apkUrl: string | null = `https://example.com/GenePocket-${version}.apk`,
): ReleaseInfo {
  return {
    version,
    tag: `v${version}`,
    body,
    htmlUrl: `https://github.com/Starsyear1/genepocket/releases/tag/v${version}`,
    apkUrl,
  };
}

describe('parseVersion', () => {
  it('解析标准版本与 v 前缀', () => {
    expect(parseVersion('2.2.8')).toEqual([2, 2, 8]);
    expect(parseVersion('v2.3.5')).toEqual([2, 3, 5]);
    expect(parseVersion(' v10.0.12 ')).toEqual([10, 0, 12]);
  });

  it('忽略预发布后缀', () => {
    expect(parseVersion('2.3.5-beta.1')).toEqual([2, 3, 5]);
  });

  it('非法版本返回 null', () => {
    expect(parseVersion('')).toBeNull();
    expect(parseVersion('2.3')).toBeNull();
    expect(parseVersion('abc')).toBeNull();
    expect(parseVersion('v2.3.x')).toBeNull();
  });
});

describe('compareVersions', () => {
  it('按数值逐段比较', () => {
    expect(compareVersions('2.2.8', '2.2.8')).toBe(0);
    expect(compareVersions('2.2.8', '2.2.9')).toBe(-1);
    expect(compareVersions('2.10.0', '2.9.9')).toBe(1);
    expect(compareVersions('3.0.0', '2.99.99')).toBe(1);
  });

  it('允许 v 前缀混用', () => {
    expect(compareVersions('v2.3.0', '2.2.8')).toBe(1);
  });
});

describe('findApkUrl', () => {
  it('优先精确匹配 GenePocket-<version>.apk', () => {
    const assets = [
      { name: 'GenePocket-2.3.0.apk', browser_download_url: 'https://example.com/old.apk' },
      { name: 'GenePocket-2.3.1.apk', browser_download_url: 'https://example.com/new.apk' },
    ];
    expect(findApkUrl(assets, '2.3.1')).toBe('https://example.com/new.apk');
  });

  it('精确匹配大小写不敏感', () => {
    const assets = [
      { name: 'genepocket-2.3.1.APK', browser_download_url: 'https://example.com/lower.apk' },
    ];
    expect(findApkUrl(assets, '2.3.1')).toBe('https://example.com/lower.apk');
  });

  it('没有精确匹配时回退到文件名含版本号的 APK', () => {
    const assets = [
      { name: 'app-release.apk', browser_download_url: 'https://example.com/plain.apk' },
      { name: 'GenePocket-v2.3.1-signed.apk', browser_download_url: 'https://example.com/signed.apk' },
    ];
    expect(findApkUrl(assets, '2.3.1')).toBe('https://example.com/signed.apk');
  });

  it('都没有时取第一个 APK', () => {
    const assets = [
      { name: 'notes.txt', browser_download_url: 'https://example.com/notes.txt' },
      { name: 'first.apk', browser_download_url: 'https://example.com/first.apk' },
      { name: 'second.apk', browser_download_url: 'https://example.com/second.apk' },
    ];
    expect(findApkUrl(assets, '2.3.1')).toBe('https://example.com/first.apk');
  });

  it('无 APK 或非数组返回 null', () => {
    expect(findApkUrl([], '2.3.1')).toBeNull();
    expect(findApkUrl(undefined, '2.3.1')).toBeNull();
    expect(findApkUrl([{ name: 'a.zip', browser_download_url: 'https://example.com/a.zip' }], '2.3.1')).toBeNull();
  });
});

describe('normalizeRelease', () => {
  it('过滤 draft / prerelease / 非法 tag', () => {
    expect(normalizeRelease({ tag_name: 'v2.3.1', draft: true })).toBeNull();
    expect(normalizeRelease({ tag_name: 'v2.3.1', prerelease: true })).toBeNull();
    expect(normalizeRelease({ tag_name: 'nightly' })).toBeNull();
    expect(normalizeRelease(null)).toBeNull();
  });

  it('归一化版本并提取正文、页面与 APK', () => {
    const info = normalizeRelease({
      tag_name: 'v2.3.1',
      body: '## GenePocket 2.3.1\n\n- 修复问题',
      html_url: 'https://github.com/Starsyear1/genepocket/releases/tag/v2.3.1',
      assets: [
        { name: 'GenePocket-2.3.1.apk', browser_download_url: 'https://example.com/GenePocket-2.3.1.apk' },
      ],
    });
    expect(info).not.toBeNull();
    expect(info?.version).toBe('2.3.1');
    expect(info?.tag).toBe('v2.3.1');
    expect(info?.body).toContain('修复问题');
    expect(info?.apkUrl).toBe('https://example.com/GenePocket-2.3.1.apk');
  });

  it('附件缺失时 apkUrl 为 null', () => {
    const info = normalizeRelease({ tag_name: '2.3.1' });
    expect(info?.apkUrl).toBeNull();
  });
});

describe('normalizeStaticRelease', () => {
  it('解析 update.json 条目', () => {
    const info = normalizeStaticRelease({
      version: '2.3.5',
      tag: 'v2.3.5',
      body: '- 更新',
      htmlUrl: 'https://github.com/Starsyear1/genepocket/releases/tag/v2.3.5',
      apkUrl: 'https://example.com/GenePocket-2.3.5.apk',
    });
    expect(info).not.toBeNull();
    expect(info?.version).toBe('2.3.5');
    expect(info?.tag).toBe('v2.3.5');
    expect(info?.apkUrl).toBe('https://example.com/GenePocket-2.3.5.apk');
  });

  it('非法版本返回 null', () => {
    expect(normalizeStaticRelease({ version: 'abc' })).toBeNull();
    expect(normalizeStaticRelease(null)).toBeNull();
  });

  it('读取 update.json 的 bodyEn', () => {
    const item = normalizeStaticRelease({ version: '2.3.5', body: '- 中文', bodyEn: '- English' });
    expect(item?.bodyEn).toBe('- English');
  });
});

describe('fetchReleases 备源', () => {
  it('GitHub 连续失败后回退到 jsDelivr', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('api.github.com')) {
          return new Response('', { status: 500 });
        }
        return new Response(
          JSON.stringify({
            releases: [
              {
                version: '2.3.5',
                tag: 'v2.3.5',
                body: '- 更新',
                htmlUrl: 'https://github.com/Starsyear1/genepocket/releases/tag/v2.3.5',
                apkUrl: 'https://example.com/GenePocket-2.3.5.apk',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    try {
      const releases = await fetchReleases();
      expect(releases.map((item) => item.version)).toEqual(['2.3.5']);
      expect(calls.filter((url) => url.includes('api.github.com'))).toHaveLength(2);
      expect(calls.filter((url) => url === STATIC_UPDATE_URL)).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('GitHub 成功时不请求备源', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        calls.push(String(input));
        return new Response(
          JSON.stringify([
            {
              tag_name: 'v2.3.5',
              body: '- 更新',
              html_url: 'https://github.com/Starsyear1/genepocket/releases/tag/v2.3.5',
              assets: [],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    try {
      const releases = await fetchReleases();
      expect(releases.map((item) => item.version)).toEqual(['2.3.5']);
      expect(calls.some((url) => url.includes('jsdelivr'))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('buildUpdateInfo', () => {
  it('当前已是最新时返回 null', () => {
    const releases = [release('2.2.7'), release('2.2.8')];
    expect(buildUpdateInfo(releases, '2.2.8')).toBeNull();
  });

  it('当前版本无法解析时返回 null', () => {
    expect(buildUpdateInfo([release('2.3.1')], 'dev')).toBeNull();
  });

  it('跨多个版本时聚合当前版本之后的全部 Release，按版本升序', () => {
    // GitHub API 返回顺序为新 → 旧
    const releases = [
      release('2.4.0'),
      release('2.3.1'),
      release('2.3.0'),
      release('2.2.8'),
      release('2.2.7'),
    ];
    const info = buildUpdateInfo(releases, '2.2.8');
    expect(info).not.toBeNull();
    expect(info?.versions.map((item) => item.version)).toEqual(['2.3.0', '2.3.1', '2.4.0']);
    expect(info?.latest.version).toBe('2.4.0');
    expect(info?.apkUrl).toBe('https://example.com/GenePocket-2.4.0.apk');
    expect(info?.markdown).toContain('## v2.3.0');
    expect(info?.markdown).toContain('## v2.3.1');
    expect(info?.markdown).toContain('## v2.4.0');
    expect(info?.markdown).not.toContain('## v2.2.8');
    expect(info?.markdown.indexOf('## v2.3.0')).toBeLessThan(info?.markdown.indexOf('## v2.4.0') ?? -1);
  });

  it('去掉正文开头与版本重复的标题，避免双层标题', () => {
    const info = buildUpdateInfo(
      [release('2.3.1', '## GenePocket 2.3.1\n\n- 修复崩溃')],
      '2.2.8',
    );
    expect(info).not.toBeNull();
    expect(info?.markdown).toBe('## v2.3.1\n\n- 修复崩溃');
  });

  it('保留正文内部的其它标题', () => {
    const info = buildUpdateInfo(
      [release('2.3.1', '## GenePocket 2.3.1\n\n### 修复\n\n- 修复崩溃')],
      '2.2.8',
    );
    expect(info?.markdown).toContain('### 修复');
  });

  it('空正文的版本不写入 Markdown，但仍计入版本列表', () => {
    const info = buildUpdateInfo(
      [release('2.3.1', ''), release('2.3.2', '- 新功能')],
      '2.2.8',
    );
    expect(info?.versions.map((item) => item.version)).toEqual(['2.3.1', '2.3.2']);
    expect(info?.markdown).not.toContain('## v2.3.1');
    expect(info?.markdown).toContain('## v2.3.2');
  });

  it('最新版本没有 APK 时 apkUrl 为 null（调用方回退到 Release 页）', () => {
    const info = buildUpdateInfo([release('2.3.1', '- 更新', null)], '2.2.8');
    expect(info?.apkUrl).toBeNull();
    expect(info?.latest.htmlUrl).toContain('/tag/v2.3.1');
  });

  it('英文模式优先使用 bodyEn，缺失时回退 body', () => {
    const withEn = release('2.3.1', '- 中文正文');
    withEn.bodyEn = '- English body';
    const info = buildUpdateInfo([withEn, release('2.3.2', '- 仅中文')], '2.2.8', 'en');
    expect(info?.markdown).toContain('- English body');
    expect(info?.markdown).toContain('- 仅中文');
    expect(info?.markdown).not.toContain('- 中文正文');
  });

  it('切换语言时可从同一次检查结果重建正文，无需重新请求', () => {
    const first = release('2.3.1', '- 中文正文');
    first.bodyEn = '- English body';
    const info = buildUpdateInfo([first], '2.2.8', 'zh');
    expect(info).not.toBeNull();
    expect(localizedUpdateMarkdown(info!, 'zh')).toContain('- 中文正文');
    expect(localizedUpdateMarkdown(info!, 'en')).toContain('- English body');
    expect(localizedUpdateMarkdown(info!, 'en')).not.toContain('- 中文正文');
  });
});
