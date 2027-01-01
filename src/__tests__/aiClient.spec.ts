/**
 * AI 客户端的多服务商兼容性单测。
 *
 * 关注点：思考参数是否按厂商下发，以及服务端拒绝可选参数时能否自动降级重试。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  chatCompletion,
  detectVendor,
  modelSupportsVision,
  supportsWebSearch,
  type AiConfig,
} from '../core/ai/client';
import { friendlyError } from '../core/ai/errors';

const ZHIHU: AiConfig = {
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  apiKey: 'test-key',
  model: 'glm-5.3-flash',
};

function okResponse(content: string): Response {
  return {
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  } as unknown as Response;
}

function errorResponse(status: number, message: string): Response {
  return {
    status,
    text: async () => JSON.stringify({ error: { message } }),
  } as unknown as Response;
}

/** 记录每次请求体，返回按顺序给出的响应 */
function stubFetch(responses: Response[]): Array<Record<string, unknown>> {
  const bodies: Array<Record<string, unknown>> = [];
  let index = 0;
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return response;
  });
  return bodies;
}

const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('服务商识别', () => {
  it('按地址识别常见厂商', () => {
    expect(detectVendor('https://open.bigmodel.cn/api/paas/v4')).toBe('zhipu');
    expect(detectVendor('https://api.deepseek.com')).toBe('deepseek');
    expect(detectVendor('https://api.moonshot.cn/v1')).toBe('moonshot');
    expect(detectVendor('https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe('dashscope');
    expect(detectVendor('https://api.siliconflow.cn/v1')).toBe('siliconflow');
    expect(detectVendor('https://api.openai.com/v1')).toBe('openai');
    expect(detectVendor('https://example.com/v1')).toBe('other');
  });

  it('联网搜索只对智谱开放', () => {
    expect(supportsWebSearch(ZHIHU.baseUrl)).toBe(true);
    expect(supportsWebSearch('https://api.deepseek.com')).toBe(false);
    expect(supportsWebSearch('https://api.openai.com/v1')).toBe(false);
  });

  it('读图能力按厂商 + 模型名判断（glm-4.6 不能读图）', () => {
    expect(modelSupportsVision(ZHIHU.baseUrl, 'glm-4.6')).toBe(false);
    expect(modelSupportsVision(ZHIHU.baseUrl, 'glm-4.6v')).toBe(true);
    expect(modelSupportsVision(ZHIHU.baseUrl, 'glm-4v-flash')).toBe(true);
    expect(modelSupportsVision('https://api.deepseek.com', 'deepseek-chat')).toBe(false);
    expect(
      modelSupportsVision('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-vl-max'),
    ).toBe(true);
    expect(modelSupportsVision('https://api.openai.com/v1', 'gpt-4o')).toBe(true);
    expect(modelSupportsVision('https://example.com/v1', 'whatever-model')).toBe(true);
  });
});

describe('错误提示归类', () => {
  it('图片内容被拒（code 1210）提示改用视觉模型', () => {
    const raw =
      'HTTP 400 {"error":{"code":"1210","message":"messages.content.type 参数非法，取值范围 [\'text\']"}}';
    const zh = friendlyError(raw, 'zh');
    expect(zh).toContain('不支持读图');
    expect(friendlyError(raw, 'en')).toContain('cannot read images');
  });
});

describe('思考参数按厂商适配', () => {
  it('智谱：高 → thinking.enabled，不带 reasoning_effort', async () => {
    const bodies = stubFetch([okResponse('ok')]);
    await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'high',
      signal,
    });
    expect(bodies[0].thinking).toEqual({ type: 'enabled' });
    expect(bodies[0].reasoning_effort).toBeUndefined();
    expect(bodies[0].enable_thinking).toBeUndefined();
  });

  it('智谱：极高 → 只发 thinking.enabled，不发 reasoning_effort（否则服务端不返回思考内容）', async () => {
    const bodies = stubFetch([okResponse('ok')]);
    await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'max',
      signal,
    });
    expect(bodies[0].thinking).toEqual({ type: 'enabled' });
    expect(bodies[0].reasoning_effort).toBeUndefined();
  });

  it('OpenAI：不下发 thinking，极高映射成 reasoning_effort=xhigh', async () => {
    const bodies = stubFetch([okResponse('ok')]);
    const config: AiConfig = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      model: 'gpt-6.3-astra',
    };
    await chatCompletion(config, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'max',
      signal,
    });
    expect(bodies[0].thinking).toBeUndefined();
    expect(bodies[0].reasoning_effort).toBe('xhigh');
  });

  it('通义 / 硅基流动：用 enable_thinking 开关', async () => {
    const bodies = stubFetch([okResponse('ok'), okResponse('ok')]);
    const dashscope: AiConfig = {
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiKey: 'test-key',
      model: 'qwen3-max',
    };
    await chatCompletion(dashscope, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'off',
      signal,
    });
    expect(bodies[0].enable_thinking).toBe(false);
    expect(bodies[0].thinking).toBeUndefined();

    const silicon: AiConfig = {
      baseUrl: 'https://api.siliconflow.cn/v1',
      apiKey: 'test-key',
      model: 'Qwen/Qwen3-235B',
    };
    await chatCompletion(silicon, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'low',
      signal,
    });
    expect(bodies[1].enable_thinking).toBe(true);
  });

  it('未知服务商：不下发任何思考参数', async () => {
    const bodies = stubFetch([okResponse('ok')]);
    const config: AiConfig = {
      baseUrl: 'https://example.com/v1',
      apiKey: 'test-key',
      model: 'custom',
    };
    await chatCompletion(config, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'max',
      signal,
    });
    expect(bodies[0].thinking).toBeUndefined();
    expect(bodies[0].reasoning_effort).toBeUndefined();
    expect(bodies[0].enable_thinking).toBeUndefined();
  });

  it('联网搜索只对智谱追加 web_search 工具', async () => {
    const bodies = stubFetch([okResponse('ok'), okResponse('ok')]);
    await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], {
      webSearch: true,
      signal,
    });
    const zhipuTools = bodies[0].tools as Array<{ type: string }>;
    expect(zhipuTools.some((tool) => tool.type === 'web_search')).toBe(true);

    const deepseek: AiConfig = {
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'test-key',
      model: 'deepseek-chat',
    };
    await chatCompletion(deepseek, [{ role: 'user', content: 'hi' }], {
      webSearch: true,
      signal,
    });
    expect(bodies[1].tools).toBeUndefined();
  });
});

describe('瞬时断线自动重发', () => {
  it('连接被中断后重发成功', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('Software caused connection abort');
      }
      return okResponse('重连成功');
    });
    const reply = await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], { signal });
    expect(reply.content).toBe('重连成功');
    expect(calls).toBe(2);
  });
});

describe('可选参数被拒绝时自动降级', () => {
  it('服务端不认 thinking → 去掉后重试成功', async () => {
    const bodies = stubFetch([
      errorResponse(400, 'Unrecognized request argument supplied: thinking'),
      okResponse('重试成功'),
    ]);
    const reply = await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], {
      thinkingEffort: 'high',
      signal,
    });
    expect(reply.content).toBe('重试成功');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].thinking).toEqual({ type: 'enabled' });
    expect(bodies[1].thinking).toBeUndefined();
  });

  it('服务端不认 tools → 去掉后重试成功', async () => {
    const bodies = stubFetch([
      errorResponse(400, 'tools is not supported by this model'),
      okResponse('重试成功'),
    ]);
    const reply = await chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], {
      tools: [
        {
          type: 'function',
          function: { name: 'list_files', description: 'list', parameters: {} },
        },
      ],
      signal,
    });
    expect(reply.content).toBe('重试成功');
    expect(bodies[1].tools).toBeUndefined();
    expect(bodies[1].tool_choice).toBeUndefined();
  });

  it('鉴权失败不重试', async () => {
    const bodies = stubFetch([errorResponse(401, 'invalid api key')]);
    await expect(
      chatCompletion(ZHIHU, [{ role: 'user', content: 'hi' }], { signal }),
    ).rejects.toThrow('invalid api key');
    expect(bodies).toHaveLength(1);
  });
});
