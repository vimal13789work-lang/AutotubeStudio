import type {
  DefaultRulesConfig,
  RegeneratableField,
  TokenUsageMetrics,
  YouTubePlaylist,
} from '../types/autotube';

const ZERO_USAGE: TokenUsageMetrics = {
  inputTokens: 0,
  outputTokens: 0,
  thinkingTokens: 0,
  totalTokens: 0,
};

function parseUsage(raw: unknown): TokenUsageMetrics {
  if (!raw || typeof raw !== 'object') return { ...ZERO_USAGE };
  const obj = raw as Record<string, unknown>;
  const inputTokens = Math.max(0, Number(obj.inputTokens ?? 0));
  const outputTokens = Math.max(0, Number(obj.outputTokens ?? 0));
  const thinkingTokens = Math.max(0, Number(obj.thinkingTokens ?? 0));
  const totalTokens = Math.max(
    0,
    Number(obj.totalTokens ?? inputTokens + outputTokens + thinkingTokens)
  );
  return { inputTokens, outputTokens, thinkingTokens, totalTokens };
}

export interface AnalyzeVideoItemPayload {
  id: string;
  filename: string;
  durationSeconds: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  isShort: boolean;
  framesBase64: string[];
}

export interface AnalyzeVideoRequest {
  filename: string;
  folderName: string;
  durationSeconds: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  isShort: boolean;
  framesBase64: string[];
  existingPlaylists: YouTubePlaylist[];
  defaultRules: DefaultRulesConfig;
}

export interface AnalyzeVideoResponse {
  id?: string;
  title: string;
  description: string;
  tags: string[];
  playlistName: string;
  isNewPlaylist: boolean;
  categoryId: string;
  madeForKids: boolean;
  contentTopic: string;
  analysisBadge: string;
  summaryLine: string;
  model?: string;
  usage?: TokenUsageMetrics;
}

export interface AnalyzeBatchRequest {
  folderName: string;
  videos: AnalyzeVideoItemPayload[];
  existingPlaylists: YouTubePlaylist[];
  defaultRules: DefaultRulesConfig;
}

export interface AnalyzeBatchResult {
  items: AnalyzeVideoResponse[];
  model: string;
  usage: TokenUsageMetrics;
}

export interface RegenerateFieldRequest {
  field: RegeneratableField;
  filename: string;
  folderName: string;
  durationSeconds: number;
  isShort: boolean;
  currentTitle: string;
  currentDescription: string;
  currentTags: string[];
  contentTopic: string;
  defaultRules: DefaultRulesConfig;
}

export interface RegenerateFieldResponse {
  title?: string;
  description?: string;
  tags?: string[];
  model: string;
  usage: TokenUsageMetrics;
}

export interface PlanScheduleRequest {
  videos: Array<{
    id: string;
    filename: string;
    title: string;
    durationSeconds: number;
    isShort: boolean;
    contentTopic: string;
    playlistName: string;
  }>;
  cadenceMode: 'ai' | 'fixed';
  fixedIntervalHours: number;
  defaultVisibility: 'scheduled' | 'unlisted' | 'private' | 'public';
  timezone: string;
  nowIso: string;
}

export interface PlanScheduleResponse {
  cadenceSummary: string;
  rationale: string;
  slots: Array<{
    id: string;
    orderIndex: number;
    publishAtIso: string;
    displaySlot: string;
  }>;
  model: string;
  usage: TokenUsageMetrics;
}

export async function analyzeVideoBatchWithAI(
  payload: AnalyzeBatchRequest,
  signal?: AbortSignal
): Promise<AnalyzeBatchResult> {
  const res = await fetch('/api/ai/analyze-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Batch AI analysis failed (${res.status})`);
  }
  return {
    items: Array.isArray(data?.items) ? (data.items as AnalyzeVideoResponse[]) : [],
    model: typeof data?.model === 'string' ? data.model : 'gemini-4-hydrogen',
    usage: parseUsage(data?.usage),
  };
}

export async function analyzeVideoWithAI(
  payload: AnalyzeVideoRequest,
  signal?: AbortSignal
): Promise<AnalyzeVideoResponse & { model: string; usage: TokenUsageMetrics }> {
  const res = await fetch('/api/ai/analyze-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI analysis failed (${res.status})`);
  }
  return {
    ...(data as AnalyzeVideoResponse),
    model: typeof data?.model === 'string' ? data.model : 'gemini-4-hydrogen',
    usage: parseUsage(data?.usage),
  };
}

export async function regenerateFieldWithAI(
  payload: RegenerateFieldRequest,
  signal?: AbortSignal
): Promise<RegenerateFieldResponse> {
  const res = await fetch('/api/ai/regenerate-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Field regeneration failed (${res.status})`);
  }
  return {
    title: data?.title,
    description: data?.description,
    tags: data?.tags,
    model: typeof data?.model === 'string' ? data.model : 'gemini-4-hydrogen',
    usage: parseUsage(data?.usage),
  };
}

export async function planBatchScheduleWithAI(
  payload: PlanScheduleRequest,
  signal?: AbortSignal
): Promise<PlanScheduleResponse> {
  const res = await fetch('/api/ai/plan-schedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI schedule planning failed (${res.status})`);
  }
  return {
    ...(data as PlanScheduleResponse),
    model: typeof data?.model === 'string' ? data.model : 'gemini-4-hydrogen',
    usage: parseUsage(data?.usage),
  };
}

export interface DetectTrimSample {
  position: 'start' | 'end';
  secondsFromEdge: number;
  timestampSeconds: number;
  dataUrl: string;
}

export interface DetectTrimResponse {
  trimStartSeconds: number;
  trimEndSeconds: number;
  reason: string;
  model: string;
  usage: TokenUsageMetrics;
}

export async function detectVideoTrimWithAI(
  payload: {
    filename: string;
    durationSeconds: number;
    samples: DetectTrimSample[];
  },
  signal?: AbortSignal
): Promise<DetectTrimResponse> {
  const res = await fetch('/api/ai/detect-trim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Intro/outro detection failed (${res.status})`);
  }
  return {
    trimStartSeconds: Number(data?.trimStartSeconds ?? 0),
    trimEndSeconds: Number(data?.trimEndSeconds ?? 0),
    reason: String(data?.reason ?? ''),
    model: typeof data?.model === 'string' ? data.model : 'gemini-4-hydrogen',
    usage: parseUsage(data?.usage),
  };
}
