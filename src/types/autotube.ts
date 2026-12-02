export type ActiveView = 'landing' | 'dropzone' | 'tracker' | 'review' | 'rules';

export type VideoVisibility = 'scheduled' | 'unlisted' | 'private' | 'public';

export type AnalysisDepth = 'auto-eco' | 'eco' | 'balanced' | 'deep';

export type TrimMode = 'fast' | 'exact';

export type RegeneratableField = 'title' | 'description' | 'tags';

export type VideoItemStatus =
  | 'pending'
  | 'extracting'
  | 'analyzing'
  | 'ready'
  | 'trimming'
  | 'uploading'
  | 'scheduled'
  | 'published'
  | 'stopped'
  | 'error';

export type TokenUsageStep =
  | 'batch_metadata'
  | 'schedule_planning'
  | 'single_regenerate'
  | 'field_regenerate'
  | 'trim_detection'
  | 'template_metadata'
  | 'cache_reuse'
  | 'fixed_schedule'
  | 'ffmpeg_trim';

export interface TokenUsageMetrics {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface TokenUsageEvent {
  id: string;
  batchId: string;
  timestamp: number;
  step: TokenUsageStep;
  label: string;
  detail: string;
  model: string;
  isAiCall: boolean;
  itemsProcessed: number;
  framesSent: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
  videoCount?: string;
  email: string;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
  itemCount?: number;
}

export interface DefaultRulesConfig {
  titlePrefix: string;
  descriptionFooter: string;
  alwaysIncludeTags: string;
  cadenceMode: 'ai' | 'fixed';
  fixedIntervalHours: number;
  defaultVisibility: VideoVisibility;
  madeForKids: 'no' | 'ai';
  autoMatchPlaylists: boolean;
  autoTagShorts: boolean;
  fallbackPlaylist: string; // 'ai-create' | 'none' | playlist title
  autoStartUpload: boolean;

  // Token-saving controls
  analysisDepth: AnalysisDepth;
  enableLocalCache: boolean;
  templateOnlyMode: boolean;
  titleTemplate: string;
  descriptionTemplate: string;

  // Intro / Outro auto-trim controls
  trimStartSeconds: number;
  trimEndSeconds: number;
  trimMode: TrimMode;
}

export const DEFAULT_RULES: DefaultRulesConfig = {
  titlePrefix: '',
  descriptionFooter: '',
  alwaysIncludeTags: '',
  cadenceMode: 'ai',
  fixedIntervalHours: 2,
  defaultVisibility: 'scheduled',
  madeForKids: 'no',
  autoMatchPlaylists: true,
  autoTagShorts: true,
  fallbackPlaylist: 'ai-create',
  autoStartUpload: true,

  analysisDepth: 'auto-eco',
  enableLocalCache: true,
  templateOnlyMode: false,
  titleTemplate: '{folder} — {clean_filename}',
  descriptionTemplate: '{clean_filename}\n\nEpisode {index} from {folder}.',

  trimStartSeconds: 0,
  trimEndSeconds: 0,
  trimMode: 'fast',
};

export interface VideoQueueItem {
  id: string;
  file: File;
  filename: string;
  relativePath: string;
  fileSizeBytes: number;
  durationSeconds: number;
  width: number;
  height: number;
  isShort: boolean;
  framesBase64: string[];

  // Intro / Outro Trim Settings
  trimStartSeconds: number;
  trimEndSeconds: number;
  trimMode: TrimMode;
  trimNote?: string;

  // AI / Editable Metadata
  title: string;
  description: string;
  tags: string[];
  playlistName: string;
  playlistId?: string;
  isNewPlaylist: boolean;
  categoryId: string;
  madeForKids: boolean;
  visibility: VideoVisibility;
  publishAtIso: string;
  displaySlot: string;
  contentTopic: string;
  analysisBadge: string;
  summaryLine: string;
  metadataSource: 'ai' | 'default+ai' | 'edited' | 'cached' | 'template';
  approved: boolean;

  // Upload & Pipeline State
  status: VideoItemStatus;
  uploadProgress: number; // 0 - 100
  bytesUploaded: number;
  uploadSpeedBps: number;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  errorMessage?: string;
}

export interface BatchSummary {
  batchId: string;
  folderName: string;
  cadenceSummary: string;
  scheduleRationale: string;
  startedAt: number | null;
  tokensSavedNote?: string;
}
