import type { TokenUsageEvent, TokenUsageStep } from '../types/autotube';

const TOKEN_LEDGER_STORAGE_KEY = 'autotube_token_ledger_v1';
const MAX_STORED_EVENTS = 250;

export interface StepDefinition {
  step: TokenUsageStep;
  title: string;
  shortTitle: string;
  description: string;
  icon: string;
  isAiStep: boolean;
}

export const TOKEN_STEP_DEFINITIONS: Record<TokenUsageStep, StepDefinition> = {
  batch_metadata: {
    step: 'batch_metadata',
    title: 'Batch Video Analysis',
    shortTitle: 'Batch Metadata',
    description: 'Bundled Gemini call generating titles, descriptions, tags, and playlists.',
    icon: 'auto_awesome',
    isAiStep: true,
  },
  schedule_planning: {
    step: 'schedule_planning',
    title: 'AI Schedule Planning',
    shortTitle: 'AI Schedule',
    description: 'Orders videos and picks staggered YouTube publish slots.',
    icon: 'calendar_month',
    isAiStep: true,
  },
  single_regenerate: {
    step: 'single_regenerate',
    title: 'Full Video Regenerate',
    shortTitle: 'Full Regenerate',
    description: 'Single-video AI re-analysis from Review or failed-item retry.',
    icon: 'refresh',
    isAiStep: true,
  },
  field_regenerate: {
    step: 'field_regenerate',
    title: 'Single-Field Refresh',
    shortTitle: 'Field Refresh',
    description: 'Text-only AI refresh for title, description, or tags (0 frames).',
    icon: 'edit_note',
    isAiStep: true,
  },
  trim_detection: {
    step: 'trim_detection',
    title: 'AI Intro/Outro Detector',
    shortTitle: 'Trim Detection',
    description: 'Opt-in boundary frame scan to locate intro ads or outro watermarks.',
    icon: 'content_cut',
    isAiStep: true,
  },
  template_metadata: {
    step: 'template_metadata',
    title: 'Series Template Metadata',
    shortTitle: 'Templates (0 AI)',
    description: 'Local title/description templates applied without any AI request.',
    icon: 'style',
    isAiStep: false,
  },
  cache_reuse: {
    step: 'cache_reuse',
    title: 'Local Metadata Cache',
    shortTitle: 'Cache Reuse (0 AI)',
    description: 'Previously generated metadata reused locally with zero tokens.',
    icon: 'cached',
    isAiStep: false,
  },
  fixed_schedule: {
    step: 'fixed_schedule',
    title: 'Fixed Interval Schedule',
    shortTitle: 'Fixed Schedule (0 AI)',
    description: 'Deterministic time spacing computed locally with zero tokens.',
    icon: 'schedule',
    isAiStep: false,
  },
  ffmpeg_trim: {
    step: 'ffmpeg_trim',
    title: 'FFmpeg Pre-Upload Trim',
    shortTitle: 'FFmpeg Trim (0 AI)',
    description: 'Server-side native FFmpeg intro/outro cut using zero AI tokens.',
    icon: 'movie_edit',
    isAiStep: false,
  },
};

export interface StepTokenBreakdown {
  step: TokenUsageStep;
  definition: StepDefinition;
  aiCalls: number;
  localRuns: number;
  itemsProcessed: number;
  framesSent: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  sharePercent: number;
}

export interface TokenLedgerSummary {
  totalAiCalls: number;
  totalLocalZeroAiRuns: number;
  totalFramesSent: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalThinkingTokens: number;
  totalTokens: number;
  aiSteps: StepTokenBreakdown[];
  zeroAiSteps: StepTokenBreakdown[];
}

export function loadTokenLedger(): TokenUsageEvent[] {
  try {
    const raw = localStorage.getItem(TOKEN_LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TokenUsageEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveTokenLedger(events: TokenUsageEvent[]): void {
  try {
    localStorage.setItem(
      TOKEN_LEDGER_STORAGE_KEY,
      JSON.stringify(events.slice(0, MAX_STORED_EVENTS))
    );
  } catch {
    // ignore quota errors
  }
}

export function clearTokenLedgerStorage(): void {
  try {
    localStorage.removeItem(TOKEN_LEDGER_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatTokenCount(count: number): string {
  const safe = Math.max(0, Math.round(count));
  return new Intl.NumberFormat('en-US').format(safe);
}

export function formatCompactTokens(count: number): string {
  const safe = Math.max(0, Math.round(count));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(2)}M`;
  if (safe >= 10_000) return `${(safe / 1_000).toFixed(1)}k`;
  return new Intl.NumberFormat('en-US').format(safe);
}

export function summarizeTokenEvents(events: TokenUsageEvent[]): TokenLedgerSummary {
  const byStep = new Map<TokenUsageStep, StepTokenBreakdown>();

  for (const def of Object.values(TOKEN_STEP_DEFINITIONS)) {
    byStep.set(def.step, {
      step: def.step,
      definition: def,
      aiCalls: 0,
      localRuns: 0,
      itemsProcessed: 0,
      framesSent: 0,
      inputTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      totalTokens: 0,
      sharePercent: 0,
    });
  }

  let totalAiCalls = 0;
  let totalLocalZeroAiRuns = 0;
  let totalFramesSent = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalThinkingTokens = 0;
  let totalTokens = 0;

  for (const ev of events) {
    const bucket = byStep.get(ev.step);
    if (!bucket) continue;

    if (ev.isAiCall) {
      bucket.aiCalls += 1;
      totalAiCalls += 1;
    } else {
      bucket.localRuns += 1;
      totalLocalZeroAiRuns += 1;
    }

    bucket.itemsProcessed += ev.itemsProcessed;
    bucket.framesSent += ev.framesSent;
    bucket.inputTokens += ev.inputTokens;
    bucket.outputTokens += ev.outputTokens;
    bucket.thinkingTokens += ev.thinkingTokens;
    bucket.totalTokens += ev.totalTokens;

    totalFramesSent += ev.framesSent;
    totalInputTokens += ev.inputTokens;
    totalOutputTokens += ev.outputTokens;
    totalThinkingTokens += ev.thinkingTokens;
    totalTokens += ev.totalTokens;
  }

  const allBuckets = Array.from(byStep.values()).map((b) => ({
    ...b,
    sharePercent: totalTokens > 0 ? Math.round((b.totalTokens / totalTokens) * 100) : 0,
  }));

  const aiSteps = allBuckets.filter((b) => b.definition.isAiStep);
  const zeroAiSteps = allBuckets.filter((b) => !b.definition.isAiStep);

  return {
    totalAiCalls,
    totalLocalZeroAiRuns,
    totalFramesSent,
    totalInputTokens,
    totalOutputTokens,
    totalThinkingTokens,
    totalTokens,
    aiSteps,
    zeroAiSteps,
  };
}
