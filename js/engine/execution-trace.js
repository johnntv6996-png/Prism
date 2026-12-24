/**
 * @fileoverview Интерактивный таймлайн выполнения (Execution Trace / Waterfall — ТЗ 5 PR-CHAT-08).
 * Фиксирует инициатора, длительность (мс), расход токенов и причину срабатывания правила маршрутизации.
 * @module engine/execution-trace
 */

export class ExecutionTraceRecorder {
  constructor() {
    /** @type {Map<string, Object>} */
    this._spans = new Map();
    /** @type {string[]} */
    this._order = [];
  }

  /**
   * Начинает запись нового шага в таймлайне.
   * @param {{
   *   spanId?: string,
   *   runId: string,
   *   correlationId: string,
   *   agentId: string,
   *   agentName?: string,
   *   initiatorId: string,
   *   ruleId: string,
   *   reason: string,
   *   targetBus: string
   * }} meta
   */
  startSpan(meta) {
    const spanId = meta.spanId || `span-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      spanId,
      runId: meta.runId,
      correlationId: meta.correlationId,
      agentId: meta.agentId,
      agentName: meta.agentName || meta.agentId,
      initiatorId: meta.initiatorId,
      ruleId: meta.ruleId,
      reason: meta.reason,
      targetBus: meta.targetBus,
      startedAt: Date.now(),
      endedAt: null,
      durationMs: 0,
      status: 'running',
      inputTokens: 0,
      outputTokens: 0,
      error: null
    };
    this._spans.set(spanId, record);
    this._order.push(spanId);
    return spanId;
  }

  /**
   * Завершает запись шага с фиксацией времени ответа и токенов.
   * @param {string} spanId
   * @param {{ status?: 'done'|'error'|'aborted', usage?: { inputTokens?: number, outputTokens?: number }, error?: string }} result
   */
  finishSpan(spanId, result = {}) {
    const rec = this._spans.get(spanId);
    if (!rec) return null;

    rec.endedAt = Date.now();
    rec.durationMs = Math.max(0, rec.endedAt - rec.startedAt);
    rec.status = result.status || 'done';
    if (result.usage) {
      rec.inputTokens = Number(result.usage.inputTokens || 0);
      rec.outputTokens = Number(result.usage.outputTokens || 0);
    }
    if (result.error) {
      rec.error = String(result.error);
    }
    return { ...rec };
  }

  /**
   * Возвращает упорядоченный список шагов для рендера Waterfall-шкалы.
   */
  list() {
    return this._order.map((id) => ({ ...this._spans.get(id) }));
  }

  clear() {
    this._spans.clear();
    this._order.length = 0;
  }
}
