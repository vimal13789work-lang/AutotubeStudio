import type {
  AnalysisDepth,
  DefaultRulesConfig,
  YouTubePlaylist,
} from '../types/autotube';

export interface CachedMetadataRecord {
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
  cachedAt: number;
}

const META_CACHE_STORAGE_KEY = 'autotube_meta_cache_v1';
const MAX_CACHE_ENTRIES = 300;

const GENERIC_FILENAME_PATTERNS = [
  /^(img|vid|mov|dsc|dscn|mvi|pxl|dji|gopr|gh\d+|gx\d+|c\d{3,}|clip|video|screen|recording|rec|capture|untitled|export|final|comp|render|sequence|sequence\s*\d+|whatsapp\s*video|screen\s*recording|trimmed)[_\-\s\d]*$/i,
  /^[\d_\-\s]+$/,
];

/**
 * Cleans a raw filename into readable Title Case text.
 */
export function cleanFilenameToTitle(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  const spaced = withoutExt
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return 'Untitled Video';
  return spaced
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

/**
 * Returns true if the filename looks like a generic camera dump (e.g. IMG_4821.MOV, VID_20261201.mp4)
 * that lacks meaningful words and benefits from visual keyframe inspection.
 */
export function isGenericFilename(filename: string): boolean {
  const base = filename.replace(/\.[^.]+$/, '').trim();
  if (!base) return true;
  if (GENERIC_FILENAME_PATTERNS.some((re) => re.test(base))) return true;

  const words = base
    .replace(/[_\-.]+/g, ' ')
    .split(/\s+/)
    .filter((w) => /^[a-zA-Z]{3,}$/.test(w) && !/^(mp4|mov|mkv|avi|webm|final|v\d+|copy|edit|export|video|clip|new)$/i.test(w));

  return words.length < 2;
}

/**
 * Determines how many frames to extract for a given file under the chosen analysis depth.
 */
export function resolveFrameCountForFile(filename: string, depth: AnalysisDepth): number {
  if (depth === 'eco') return 0;
  if (depth === 'balanced') return 1;
  if (depth === 'deep') return 4;
  // auto-eco: 0 frames if filename is descriptive, 1 midpoint frame if generic camera dump
  return isGenericFilename(filename) ? 1 : 0;
}

/**
 * Generates a short signature of rule fields that alter generated metadata so cache entries stay accurate.
 */
export function getRulesCacheSignature(rules: DefaultRulesConfig): string {
  return [
    rules.titlePrefix.trim().toLowerCase(),
    rules.descriptionFooter.trim().toLowerCase(),
    rules.alwaysIncludeTags.trim().toLowerCase(),
    rules.autoMatchPlaylists ? '1' : '0',
    rules.autoTagShorts ? '1' : '0',
    rules.fallbackPlaylist,
    rules.madeForKids,
  ].join('|');
}

export function makeVideoCacheKey(
  filename: string,
  fileSizeBytes: number,
  rules: DefaultRulesConfig
): string {
  return `${filename.toLowerCase()}::${fileSizeBytes}::${getRulesCacheSignature(rules)}`;
}

function readCacheStore(): Record<string, CachedMetadataRecord> {
  try {
    const raw = localStorage.getItem(META_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCacheStore(store: Record<string, CachedMetadataRecord>): void {
  try {
    const entries = Object.entries(store);
    if (entries.length > MAX_CACHE_ENTRIES) {
      entries.sort((a, b) => (b[1].cachedAt || 0) - (a[1].cachedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
      localStorage.setItem(META_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(META_CACHE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedVideoMetadata(
  filename: string,
  fileSizeBytes: number,
  rules: DefaultRulesConfig
): CachedMetadataRecord | null {
  const store = readCacheStore();
  const key = makeVideoCacheKey(filename, fileSizeBytes, rules);
  return store[key] || null;
}

export function setCachedVideoMetadata(
  filename: string,
  fileSizeBytes: number,
  rules: DefaultRulesConfig,
  record: Omit<CachedMetadataRecord, 'cachedAt'>
): void {
  const store = readCacheStore();
  const key = makeVideoCacheKey(filename, fileSizeBytes, rules);
  store[key] = { ...record, cachedAt: Date.now() };
  writeCacheStore(store);
}

export function getCacheEntryCount(): number {
  return Object.keys(readCacheStore()).length;
}

export function clearMetadataCache(): void {
  try {
    localStorage.removeItem(META_CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function countCacheHits(
  files: Array<{ file: File }>,
  rules: DefaultRulesConfig
): number {
  if (!rules.enableLocalCache) return 0;
  const store = readCacheStore();
  let hits = 0;
  for (const item of files) {
    const key = makeVideoCacheKey(item.file.name, item.file.size, rules);
    if (store[key]) hits++;
  }
  return hits;
}

/**
 * Generates zero-AI metadata from user-defined series templates and local file properties.
 */
export function buildTemplateMetadata(params: {
  filename: string;
  folderName: string;
  index: number;
  isShort: boolean;
  rules: DefaultRulesConfig;
  existingPlaylists: YouTubePlaylist[];
}): Omit<CachedMetadataRecord, 'cachedAt'> {
  const cleanFolder = params.folderName.replace(/^\/+/, '').replace(/[_\-]+/g, ' ').trim() || 'Uploads';
  const cleanName = cleanFilenameToTitle(params.filename);
  const rawName = params.filename.replace(/\.[^.]+$/, '');
  const dateStr = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  const interpolate = (tpl: string) =>
    tpl
      .replace(/\{folder\}/gi, cleanFolder)
      .replace(/\{clean_filename\}/gi, cleanName)
      .replace(/\{filename\}/gi, rawName)
      .replace(/\{index\}/gi, String(params.index + 1))
      .replace(/\{date\}/gi, dateStr)
      .replace(/\s+/g, ' ')
      .trim();

  let title = interpolate(params.rules.titleTemplate || '{clean_filename}');
  if (params.rules.titlePrefix.trim() && !title.toLowerCase().startsWith(params.rules.titlePrefix.trim().toLowerCase())) {
    title = `${params.rules.titlePrefix.trim()} ${title}`;
  }
  if (params.isShort && params.rules.autoTagShorts && !title.toLowerCase().includes('#shorts')) {
    if (title.length + 8 <= 100) title = `${title} #Shorts`;
  }
  if (title.length > 100) title = title.slice(0, 97).trimEnd() + '...';

  const descBase = (params.rules.descriptionTemplate || '{clean_filename}')
    .replace(/\{folder\}/gi, cleanFolder)
    .replace(/\{clean_filename\}/gi, cleanName)
    .replace(/\{filename\}/gi, rawName)
    .replace(/\{index\}/gi, String(params.index + 1))
    .replace(/\{date\}/gi, dateStr)
    .trim();

  let description = descBase;
  if (params.isShort && params.rules.autoTagShorts && !description.toLowerCase().includes('#shorts')) {
    description = `${description}\n\n#Shorts`;
  }
  if (params.rules.descriptionFooter.trim()) {
    description = description
      ? `${description}\n\n${params.rules.descriptionFooter.trim()}`
      : params.rules.descriptionFooter.trim();
  }

  const manualTags = (params.rules.alwaysIncludeTags || '')
    .split(',')
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);
  const autoKeywords = `${cleanFolder} ${cleanName}`
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4 && /^[a-z0-9]+$/.test(w));
  const tags = Array.from(new Set([...manualTags, ...autoKeywords])).slice(0, 10);

  let playlistName = '';
  let isNewPlaylist = false;
  if (params.rules.fallbackPlaylist && params.rules.fallbackPlaylist !== 'none' && params.rules.fallbackPlaylist !== 'ai-create') {
    playlistName = params.rules.fallbackPlaylist;
  } else if (params.rules.autoMatchPlaylists) {
    const matched = params.existingPlaylists.find(
      (p) => p.title.toLowerCase() === cleanFolder.toLowerCase()
    );
    if (matched) {
      playlistName = matched.title;
    } else if (params.rules.fallbackPlaylist === 'ai-create') {
      playlistName = cleanFolder;
      isNewPlaylist = true;
    }
  }

  return {
    title,
    description,
    tags,
    playlistName,
    isNewPlaylist,
    categoryId: '22',
    madeForKids: false,
    contentTopic: cleanFolder,
    analysisBadge: 'Series template (0 AI tokens)',
    summaryLine: 'Generated locally from series template — zero AI tokens used',
  };
}

/**
 * Computes deterministic future publish slots locally without spending any AI tokens.
 */
export function buildFixedIntervalSchedule(params: {
  videoIds: string[];
  fixedIntervalHours: number;
  nowMs?: number;
}): {
  cadenceSummary: string;
  rationale: string;
  slots: Array<{ id: string; orderIndex: number; publishAtIso: string; displaySlot: string }>;
} {
  const hours = Math.max(1, params.fixedIntervalHours || 2);
  const nowMs = params.nowMs ?? Date.now();
  const base = new Date(nowMs + 30 * 60 * 1000);
  // Round up cleanly to the next half hour
  if (base.getMinutes() > 0 && base.getMinutes() <= 30) {
    base.setMinutes(30, 0, 0);
  } else if (base.getMinutes() > 30) {
    base.setHours(base.getHours() + 1, 0, 0, 0);
  } else {
    base.setSeconds(0, 0);
  }

  const slots = params.videoIds.map((id, idx) => {
    const slotDate = new Date(base.getTime() + idx * hours * 60 * 60 * 1000);
    const formatted = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(slotDate);
    return {
      id,
      orderIndex: idx,
      publishAtIso: slotDate.toISOString(),
      displaySlot: idx === 0 ? formatted : `${formatted} (+${hours}h)`,
    };
  });

  return {
    cadenceSummary: hours === 24 ? 'Daily fixed (0 AI)' : `${hours}h fixed (0 AI)`,
    rationale: `Scheduled deterministically every ${hours} hour${hours === 1 ? '' : 's'} with zero AI scheduling tokens.`,
    slots,
  };
}
