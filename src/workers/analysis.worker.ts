/**
 * 分析 Worker（ARCHITECTURE §2 / §7.5）：处理比对与大序列酶切扫描。
 *
 * 只在「重活」时使用：
 *   - alignPair（3 kb 读段 × 20 kb 参考 ≈ 每秒上百毫秒，必须离开主线程）；
 *   - 大序列（> 50 kb）或全酶库扫描。
 * 小任务主线程直接算，避免 Worker 启动开销与消息序列化成本。
 */
import { alignPair, type AlignOptions } from '../core/align';
import { findEnzymeSites } from '../core/enzymes';
import type { WorkerRequest, WorkerResponse } from '../types';

/** 最小化的 worker scope 类型（避免引入 webworker lib 与 DOM lib 冲突） */
interface WorkerScope {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (ev: MessageEvent<WorkerRequest>): void => {
  const request = ev.data;
  try {
    if (request.kind === 'align') {
      const payload = request.payload;
      const opts = payload.opts as unknown as Partial<AlignOptions> | undefined;
      const result = alignPair(payload.reference, payload.query, payload.topo, opts ?? {});
      scope.postMessage({ id: request.id, ok: true, kind: 'align', result });
      return;
    }
    const payload = request.payload;
    const map = findEnzymeSites(payload.seq, payload.enzymes, payload.topo);
    scope.postMessage({
      id: request.id,
      ok: true,
      kind: 'largeEnzymeScan',
      result: [...map.entries()],
    });
  } catch (err) {
    console.error('[gp:worker]', err);
    scope.postMessage({
      id: request.id,
      ok: false,
      error: err instanceof Error ? err.name : 'worker-failed',
    });
  }
};
