export type AppView = 'landing' | 'dropzone' | 'tracker' | 'review' | 'rules';

export type VisibilityOption = 'scheduled' | 'unlisted' | 'private' | 'public';

export type VideoStatus =
  | 'pending'
  | 'analyzing'
  | 'ready'
  | 'queued'
  | 'uploading'
  | 'scheduled'
  | 'published'
  | 'error';

export interface YouTubeChannel {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
  videoCount?: string;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
  description?: string;
  itemCount?: number;
}

export interface DefaultRulesConfig {
  titlePrefix: string;
  descriptionFooter: string;
  alwaysIncludeTags: string;
  cadenceMode: 'ai' | 'fixed';
  fixedIntervalHours: number;
  defaultVisibility: VisibilityOption;
  madeForKidsMode: 'no' | 'ai';
  autoMatchPlaylists: boolean;
  autoTagShorts: boolean;
  fallbackPlaylist: string; // 'ai-create' | 'none' | existing playlist title
  autoStartUpload: boolean;
}

export const DEFAULT_RULES_INITIAL: DefaultRulesConfig = {
  titlePrefix: '',
  descriptionFooter: '',
  alwaysIncludeTags: '',
  cadenceMode: 'ai',
  fixedIntervalHours: 2,
  defaultVisibility: 'scheduled',
  madeForKidsMode: 'no',
  autoMatchPlaylists: true,
  autoTagShorts: true,
  fallbackPlaylist: 'ai-create',
  autoStartUpload: true,
};

export interface BatchVideoItem {
  id: string;
  file: File;
  filename: string;
  relativePath: string;
  fileSizeBytes: number;
  durationSeconds: number;
  width: number;
  height: number;
  isShort: boolean;
  frames: string[];

  // AI-generated or user-edited metadata
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  playlistName: string;
  playlistId?: string;
  isNewPlaylist: boolean;
  madeForKids: boolean;
  contentTopic: string;
  analysisSummary: string;
  sourceMode: 'auto-ai' | 'default-ai' | 'manual';

  // Scheduling
  publishAtIso: string;
  intervalTag: string;
  scheduleReason: string;
  visibility: VisibilityOption;

  // Upload execution state
  status: VideoStatus;
  progressPercent: number;
  bytesUploaded: number;
  speedBytesPerSec: number;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  playlistAssigned?: boolean;
  errorMessage?: string;
  approved: boolean;
}
