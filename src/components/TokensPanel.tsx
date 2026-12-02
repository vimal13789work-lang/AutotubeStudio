import { useEffect, useState } from 'react';
import type { TokenUsageEvent } from '../types/autotube';
import {
  formatCompactTokens,
  formatTokenCount,
  summarizeTokenEvents,
} from '../utils/tokenTracker';

interface TokensDrawerPanelProps {
  open: boolean;
  onClose: () => void;
  events: TokenUsageEvent[];
  activeBatchId: string;
  activeBatchName: string;
  onClearHistory: () => void;
}

function formatTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function TokensDrawerPanel({
  open,
  onClose,
  events,
  activeBatchId,
  activeBatchName,
  onClearHistory,
}: TokensDrawerPanelProps) {
  const [scope, setScope] = useState<'batch' | 'all'>('all');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasBatch = Boolean(activeBatchId);
  const effectiveScope = hasBatch ? scope : 'all';
  const scopedEvents =
    effectiveScope === 'batch' && activeBatchId
      ? events.filter((e) => e.batchId === activeBatchId)
      : events;

  const summary = summarizeTokenEvents(scopedEvents);
  const avgTokensPerCall =
    summary.totalAiCalls > 0 ? Math.round(summary.totalTokens / summary.totalAiCalls) : 0;
  const activeZeroAiSteps = summary.zeroAiSteps.filter((s) => s.localRuns > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-light-on-background/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tokens-panel-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-[640px] h-full bg-light-surface border-l border-light-outline-variant shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-light-outline-variant bg-light-surface-container-lowest flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 text-light-primary">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                toll
              </span>
              <span className="font-label text-label-sm uppercase tracking-wider">
                AI Token Usage Ledger
              </span>
            </div>
            <h2 id="tokens-panel-title" className="font-headline text-headline-md text-light-on-surface">
              Tokens &amp; calls by step
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Exact Gemini token consumption reported per API call across every workflow step.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close tokens panel"
            className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container transition-colors cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Scope Toggle + Reset Bar */}
        <div className="px-6 py-3 border-b border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5" role="group" aria-label="Token usage scope">
            <button
              type="button"
              onClick={() => setScope('all')}
              aria-pressed={effectiveScope === 'all'}
              className={
                effectiveScope === 'all'
                  ? 'px-3.5 py-1.5 rounded-full bg-accent text-on-accent font-label text-label-sm cursor-pointer'
                  : 'px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm hover:text-light-on-surface cursor-pointer'
              }
            >
              All session ({events.length})
            </button>
            {hasBatch && (
              <button
                type="button"
                onClick={() => setScope('batch')}
                aria-pressed={effectiveScope === 'batch'}
                className={
                  effectiveScope === 'batch'
                    ? 'px-3.5 py-1.5 rounded-full bg-accent text-on-accent font-label text-label-sm cursor-pointer max-w-[240px] truncate'
                    : 'px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm hover:text-light-on-surface cursor-pointer max-w-[240px] truncate'
                }
                title={`Current batch: ${activeBatchName}`}
              >
                Current batch
              </button>
            )}
          </div>

          {events.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container/50 font-label text-label-sm transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                delete_sweep
              </span>
              <span>Reset stats</span>
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 flex flex-col gap-6">
          {/* Top Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Total tokens
              </span>
              <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                {formatCompactTokens(summary.totalTokens)}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {formatTokenCount(summary.totalInputTokens)} in / {formatTokenCount(summary.totalOutputTokens)} out
              </span>
            </div>

            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                AI API calls
              </span>
              <span className="font-headline text-headline-md text-light-primary tabular-nums">
                {summary.totalAiCalls}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {avgTokensPerCall > 0 ? `~${formatCompactTokens(avgTokensPerCall)} / call` : '0 avg / call'}
              </span>
            </div>

            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Frames sent
              </span>
              <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                {summary.totalFramesSent}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {summary.totalThinkingTokens > 0
                  ? `${formatCompactTokens(summary.totalThinkingTokens)} think`
                  : 'Low-think mode'}
              </span>
            </div>

            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Zero-AI runs
              </span>
              <span className="font-headline text-headline-md text-success tabular-nums">
                {summary.totalLocalZeroAiRuns}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">
                0 tokens spent
              </span>
            </div>
          </div>

          {/* Step-by-Step AI Breakdown Table */}
          <section className="flex flex-col gap-3" aria-labelledby="step-breakdown-heading">
            <div className="flex items-center justify-between gap-2">
              <h3 id="step-breakdown-heading" className="font-title text-title-md text-light-on-surface">
                AI consumption by step
              </h3>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">
                Model: gemini-4-hydrogen
              </span>
            </div>

            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant">
                      <th className="py-2.5 px-4 font-medium">Step</th>
                      <th className="py-2.5 px-3 font-medium text-right">Calls</th>
                      <th className="py-2.5 px-3 font-medium text-right">Input</th>
                      <th className="py-2.5 px-3 font-medium text-right">Output</th>
                      <th className="py-2.5 px-4 font-medium text-right">Total tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant/60">
                    {summary.aiSteps.map((row) => {
                      const hasUsage = row.aiCalls > 0;
                      return (
                        <tr
                          key={row.step}
                          className={hasUsage ? 'bg-light-surface-container-lowest' : 'bg-light-surface-container-low/40 opacity-70'}
                        >
                          <td className="py-3 px-4 align-top">
                            <div className="flex items-start gap-2.5">
                              <span
                                className="material-symbols-outlined text-[18px] text-light-primary mt-0.5 shrink-0"
                                aria-hidden="true"
                              >
                                {row.definition.icon}
                              </span>
                              <div className="flex flex-col gap-0.5 min-w-0">
                                <span className="font-label text-label-lg text-light-on-surface">
                                  {row.definition.title}
                                </span>
                                <span className="font-body text-body-sm text-light-on-surface-variant">
                                  {row.itemsProcessed > 0
                                    ? `${row.itemsProcessed} ${row.itemsProcessed === 1 ? 'item' : 'items'}${row.framesSent > 0 ? ` • ${row.framesSent} ${row.framesSent === 1 ? 'frame' : 'frames'}` : ' • text only'}`
                                    : row.definition.description}
                                </span>
                                {hasUsage && summary.totalTokens > 0 && (
                                  <div className="mt-1.5 flex items-center gap-2">
                                    <div className="w-24 h-1.5 rounded-full bg-light-surface-container-high overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-light-primary"
                                        style={{ width: `${Math.max(4, row.sharePercent)}%` }}
                                      />
                                    </div>
                                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                                      {row.sharePercent}%
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right align-top font-mono text-mono-md text-light-on-surface tabular-nums">
                            {row.aiCalls}
                          </td>
                          <td className="py-3 px-3 text-right align-top font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                            {formatTokenCount(row.inputTokens)}
                          </td>
                          <td className="py-3 px-3 text-right align-top font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                            {formatTokenCount(row.outputTokens)}
                            {row.thinkingTokens > 0 && (
                              <div className="text-[11px] text-light-on-surface-variant/80">
                                +{formatCompactTokens(row.thinkingTokens)} thk
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right align-top font-mono text-mono-md font-semibold text-light-on-surface tabular-nums">
                            {formatTokenCount(row.totalTokens)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Zero-Token Local Steps */}
          <section className="flex flex-col gap-2.5" aria-labelledby="zero-ai-heading">
            <h3 id="zero-ai-heading" className="font-title text-title-md text-light-on-surface">
              Zero-AI local steps (0 tokens)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {summary.zeroAiSteps.map((row) => (
                <div
                  key={row.step}
                  className={
                    row.localRuns > 0
                      ? 'bg-success-container/40 border border-success/30 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2'
                      : 'bg-light-surface-container-low border border-light-outline-variant/60 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2 opacity-70'
                  }
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={
                        row.localRuns > 0
                          ? 'material-symbols-outlined text-[18px] text-success shrink-0'
                          : 'material-symbols-outlined text-[18px] text-light-on-surface-variant shrink-0'
                      }
                      aria-hidden="true"
                    >
                      {row.definition.icon}
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span className="font-label text-label-sm text-light-on-surface truncate">
                        {row.definition.title}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                        {row.itemsProcessed} {row.itemsProcessed === 1 ? 'item' : 'items'} • {row.localRuns}{' '}
                        {row.localRuns === 1 ? 'run' : 'runs'}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-mono-sm font-semibold text-success shrink-0">
                    0 tok
                  </span>
                </div>
              ))}
            </div>
            {activeZeroAiSteps.length === 0 && (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Enable Local Cache, Fixed Schedule, Series Templates, or FFmpeg Trim to process steps locally at 0 AI tokens.
              </p>
            )}
          </section>

          {/* Recent Per-Call Log */}
          <section className="flex flex-col gap-3" aria-labelledby="call-log-heading">
            <div className="flex items-center justify-between gap-2">
              <h3 id="call-log-heading" className="font-title text-title-md text-light-on-surface">
                Call-by-call history
              </h3>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {scopedEvents.length} {scopedEvents.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {scopedEvents.length === 0 ? (
              <div className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-6 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[28px] text-light-on-surface-variant" aria-hidden="true">
                  receipt_long
                </span>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  No AI calls recorded yet. Drop a folder of videos or refresh metadata to see live token usage per step.
                </p>
              </div>
            ) : (
              <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md divide-y divide-light-outline-variant/60">
                {scopedEvents.slice(0, 40).map((ev) => (
                  <div
                    key={ev.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-label text-label-lg text-light-on-surface">
                          {ev.label}
                        </span>
                        <span
                          className={
                            ev.isAiCall
                              ? 'px-2 py-0.5 rounded bg-light-surface-variant text-light-primary font-mono text-[11px]'
                              : 'px-2 py-0.5 rounded bg-success-container text-on-success-container font-mono text-[11px]'
                          }
                        >
                          {ev.isAiCall ? ev.model : '0 AI'}
                        </span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                          {formatTime(ev.timestamp)}
                        </span>
                      </div>
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {ev.detail}
                      </span>
                    </div>

                    <div className="flex flex-col sm:items-end shrink-0 tabular-nums">
                      <span
                        className={
                          ev.totalTokens > 0
                            ? 'font-mono text-mono-md font-semibold text-light-on-surface'
                            : 'font-mono text-mono-md font-semibold text-success'
                        }
                      >
                        {formatTokenCount(ev.totalTokens)} tok
                      </span>
                      {ev.isAiCall && (
                        <span className="font-mono text-[11px] text-light-on-surface-variant">
                          {formatTokenCount(ev.inputTokens)} in • {formatTokenCount(ev.outputTokens)} out
                          {ev.thinkingTokens > 0 ? ` • ${formatTokenCount(ev.thinkingTokens)} thk` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

interface TokensInlineSummaryProps {
  events: TokenUsageEvent[];
  activeBatchId: string;
  onOpenFullPanel: () => void;
}

export function TokensInlineSummary({
  events,
  activeBatchId,
  onOpenFullPanel,
}: TokensInlineSummaryProps) {
  const batchEvents = activeBatchId
    ? events.filter((e) => e.batchId === activeBatchId)
    : events;
  const summary = summarizeTokenEvents(batchEvents);
  const activeSteps = [
    ...summary.aiSteps.filter((s) => s.aiCalls > 0),
    ...summary.zeroAiSteps.filter((s) => s.localRuns > 0),
  ];

  return (
    <article
      aria-label="Current batch AI token usage"
      className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 flex flex-col gap-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="inline-flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
              toll
            </span>
            <span className="font-title text-title-md text-light-on-surface">
              Batch token usage
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-mono-sm tabular-nums">
            <span className="text-light-on-surface font-semibold">
              {formatTokenCount(summary.totalTokens)} tokens
            </span>
            <span className="text-light-on-surface-variant">
              {summary.totalAiCalls} AI {summary.totalAiCalls === 1 ? 'call' : 'calls'}
            </span>
            <span className="text-light-on-surface-variant">
              {formatTokenCount(summary.totalInputTokens)} in / {formatTokenCount(summary.totalOutputTokens)} out
            </span>
            {summary.totalLocalZeroAiRuns > 0 && (
              <span className="text-success font-medium">
                {summary.totalLocalZeroAiRuns} zero-AI {summary.totalLocalZeroAiRuns === 1 ? 'step' : 'steps'}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenFullPanel}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors cursor-pointer self-start sm:self-auto shrink-0"
        >
          <span>Full tokens panel</span>
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            open_in_new
          </span>
        </button>
      </div>

      {activeSteps.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {activeSteps.map((step) => (
            <div
              key={step.step}
              className="bg-light-surface-container-low border border-light-outline-variant/70 rounded px-3 py-2 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={
                    step.definition.isAiStep
                      ? 'material-symbols-outlined text-[16px] text-light-primary shrink-0'
                      : 'material-symbols-outlined text-[16px] text-success shrink-0'
                  }
                  aria-hidden="true"
                >
                  {step.definition.icon}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="font-label text-label-sm text-light-on-surface truncate">
                    {step.definition.shortTitle}
                  </span>
                  <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    {step.definition.isAiStep
                      ? `${step.aiCalls} ${step.aiCalls === 1 ? 'call' : 'calls'}${step.framesSent > 0 ? ` • ${step.framesSent}f` : ''}`
                      : `${step.localRuns} ${step.localRuns === 1 ? 'run' : 'runs'} • local`}
                  </span>
                </div>
              </div>

              <span
                className={
                  step.definition.isAiStep
                    ? 'font-mono text-mono-sm font-semibold text-light-on-surface tabular-nums shrink-0'
                    : 'font-mono text-mono-sm font-semibold text-success tabular-nums shrink-0'
                }
              >
                {formatCompactTokens(step.totalTokens)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Token counts per step will populate live as each analysis, schedule, or local step finishes.
        </p>
      )}
    </article>
  );
}
