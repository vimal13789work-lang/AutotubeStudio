const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'mkv',
  'webm',
  'm4v',
  'avi',
  'wmv',
  'mpeg',
  'mpg',
  'ogv',
]);

export function isVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return VIDEO_EXTENSIONS.has(ext);
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 100 || i < 2 ? val.toFixed(0) : val.toFixed(2)} ${units[i]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const s = Math.round(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatEta(remainingBytes: number, speedBps: number): string {
  if (remainingBytes <= 0) return 'Done';
  if (speedBps <= 1024) return 'Calculating...';
  const secs = Math.ceil(remainingBytes / speedBps);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `~${h}h ${m % 60}m`;
  }
  return m > 0 ? `~${m}m ${s}s` : `~${s}s`;
}

export interface ExtractedVideoInfo {
  durationSeconds: number;
  width: number;
  height: number;
  isShort: boolean;
  framesBase64: string[];
}

export interface SafeTrimBounds {
  trimStart: number;
  trimEnd: number;
  effectiveDuration: number;
  wasClamped: boolean;
}

/**
 * Safely clamps intro/outro trim values so a short clip is never accidentally erased.
 * Always preserves at least 2 seconds of playable content when duration is known.
 */
export function clampTrimValues(
  durationSeconds: number,
  rawStart: number,
  rawEnd: number
): SafeTrimBounds {
  const safeStartReq = Math.max(0, Number.isFinite(rawStart) ? Number(rawStart) : 0);
  const safeEndReq = Math.max(0, Number.isFinite(rawEnd) ? Number(rawEnd) : 0);

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return {
      trimStart: Math.round(safeStartReq * 10) / 10,
      trimEnd: Math.round(safeEndReq * 10) / 10,
      effectiveDuration: 0,
      wasClamped: false,
    };
  }

  const minRemaining = Math.min(2, durationSeconds);
  const maxTotalTrim = Math.max(0, durationSeconds - minRemaining);

  if (safeStartReq + safeEndReq <= maxTotalTrim) {
    const trimStart = Math.round(safeStartReq * 10) / 10;
    const trimEnd = Math.round(safeEndReq * 10) / 10;
    return {
      trimStart,
      trimEnd,
      effectiveDuration: Math.max(0, durationSeconds - trimStart - trimEnd),
      wasClamped: false,
    };
  }

  // Clamp proportionally / start-first so at least 2 seconds remain
  const clampedStart = Math.min(safeStartReq, maxTotalTrim);
  const clampedEnd = Math.max(0, Math.min(safeEndReq, maxTotalTrim - clampedStart));
  const trimStart = Math.round(clampedStart * 10) / 10;
  const trimEnd = Math.round(clampedEnd * 10) / 10;
  return {
    trimStart,
    trimEnd,
    effectiveDuration: Math.max(minRemaining, durationSeconds - trimStart - trimEnd),
    wasClamped: true,
  };
}

/**
 * Loads a local video File into an offscreen <video> element, reads true duration/resolution,
 * and captures up to `maxFrames` compressed JPEG keyframes strictly INSIDE the non-trimmed
 * content window so AI never analyzes trimmed ads or watermarks.
 */
export async function extractVideoMetadataAndFrames(
  file: File,
  maxFrames = 4,
  trimStartSeconds = 0,
  trimEndSeconds = 0
): Promise<ExtractedVideoInfo> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Metadata timeout')), 7000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Browser cannot decode video stream'));
      };
    });

    const durationSeconds = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const bounds = clampTrimValues(durationSeconds, trimStartSeconds, trimEndSeconds);
    const effectiveDuration = bounds.effectiveDuration || durationSeconds;
    const isShort = effectiveDuration > 0 && effectiveDuration <= 61 && height > width;

    const framesBase64: string[] = [];
    if (maxFrames > 0 && width > 0 && height > 0) {
      const maxDim = maxFrames === 1 ? 420 : 384;
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const winStart = bounds.trimStart;
        const winSpan = Math.max(0.2, effectiveDuration);
        const ratios =
          maxFrames === 1
            ? [0.38]
            : winSpan > 3
            ? [0.12, 0.38, 0.65, 0.86].slice(0, maxFrames)
            : [0.25, 0.7].slice(0, maxFrames);
        for (const ratio of ratios) {
          const targetTime = Math.min(
            Math.max(winStart + 0.1, winStart + winSpan * ratio),
            Math.max(0.1, durationSeconds - bounds.trimEnd - 0.1)
          );
          try {
            await new Promise<void>((resolve, reject) => {
              const seekTimeout = window.setTimeout(() => reject(new Error('Seek timeout')), 3000);
              const onSeeked = () => {
                window.clearTimeout(seekTimeout);
                video.removeEventListener('seeked', onSeeked);
                resolve();
              };
              video.addEventListener('seeked', onSeeked);
              video.currentTime = targetTime;
            });
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
            if (dataUrl && dataUrl.length > 200) {
              framesBase64.push(dataUrl);
            }
          } catch {
            // Skip individual frame capture failure gracefully
          }
        }
      }
    }

    return {
      durationSeconds,
      width,
      height,
      isShort,
      framesBase64,
    };
  } catch {
    return {
      durationSeconds: 0,
      width: 0,
      height: 0,
      isShort: file.name.toLowerCase().includes('short'),
      framesBase64: [],
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface BoundaryFrameSample {
  position: 'start' | 'end';
  secondsFromEdge: number;
  timestampSeconds: number;
  dataUrl: string;
}

/**
 * Samples compact boundary frames near the start and end of a video so the opt-in
 * AI intro/outro detector can locate ads, bumpers, or editor watermarks.
 */
export async function extractBoundaryFramesForTrimDetection(
  file: File
): Promise<{ durationSeconds: number; samples: BoundaryFrameSample[] }> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video decode timeout')), 7000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Browser cannot decode this video format for visual trim detection.'));
      };
    });

    const durationSeconds = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    if (durationSeconds < 4 || width === 0 || height === 0) {
      return { durationSeconds, samples: [] };
    }

    const maxDim = 320;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { durationSeconds, samples: [] };

    const maxEdge = Math.min(8, Math.floor(durationSeconds * 0.35));
    const offsets = [0.4, 2, 4, 6, 8].filter((s) => s <= maxEdge);

    const targets: Array<{ position: 'start' | 'end'; secondsFromEdge: number; timestampSeconds: number }> = [
      ...offsets.map((s) => ({ position: 'start' as const, secondsFromEdge: s, timestampSeconds: s })),
      ...offsets
        .slice()
        .reverse()
        .map((s) => ({
          position: 'end' as const,
          secondsFromEdge: s,
          timestampSeconds: Math.max(0.2, durationSeconds - s),
        })),
    ];

    const samples: BoundaryFrameSample[] = [];
    for (const target of targets) {
      try {
        await new Promise<void>((resolve, reject) => {
          const seekTimeout = window.setTimeout(() => reject(new Error('Seek timeout')), 2500);
          const onSeeked = () => {
            window.clearTimeout(seekTimeout);
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = target.timestampSeconds;
        });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
        if (dataUrl && dataUrl.length > 200) {
          samples.push({
            ...target,
            dataUrl,
          });
        }
      } catch {
        // skip individual seek errors
      }
    }

    return { durationSeconds, samples };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface DroppedBatchResult {
  folderName: string;
  files: Array<{ file: File; relativePath: string }>;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: FileSystemEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function traverseEntry(
  entry: FileSystemEntryLike,
  prefix = ''
): Promise<Array<{ file: File; relativePath: string }>> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (file) => {
          if (isVideoFile(file)) {
            resolve([{ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name }]);
          } else {
            resolve([]);
          }
        },
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: FileSystemEntryLike[] = [];

    const readBatch = (): Promise<void> =>
      new Promise((resolve) => {
        reader.readEntries(
          async (entries) => {
            if (!entries || entries.length === 0) {
              resolve();
            } else {
              allEntries.push(...entries);
              await readBatch();
              resolve();
            }
          },
          () => resolve()
        );
      });

    await readBatch();
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(allEntries.map((child) => traverseEntry(child, nextPrefix)));
    return nested.flat();
  }

  return [];
}

export async function extractVideoFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<DroppedBatchResult> {
  const items = Array.from(dataTransfer.items || []);
  const entries: FileSystemEntryLike[] = [];

  for (const item of items) {
    const entry = (item as unknown as { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry?.();
    if (entry) {
      entries.push(entry);
    }
  }

  if (entries.length > 0) {
    const firstDir = entries.find((e) => e.isDirectory);
    const folderName = firstDir ? `/${firstDir.name}` : '/Dropped-Videos';
    const collected = (await Promise.all(entries.map((e) => traverseEntry(e)))).flat();
    return {
      folderName,
      files: collected.slice(0, 50),
    };
  }

  // Fallback to direct FileList
  const rawFiles = Array.from(dataTransfer.files || []).filter(isVideoFile);
  return {
    folderName: '/Dropped-Videos',
    files: rawFiles.slice(0, 50).map((file) => ({ file, relativePath: file.name })),
  };
}

export function extractVideoFilesFromInput(fileList: FileList | null): DroppedBatchResult {
  if (!fileList || fileList.length === 0) {
    return { folderName: '/Local-Videos', files: [] };
  }

  const allFiles = Array.from(fileList).filter(isVideoFile);
  let folderName = '/Selected-Videos';
  const firstRel = (allFiles[0] as File & { webkitRelativePath?: string })?.webkitRelativePath;
  if (firstRel && firstRel.includes('/')) {
    folderName = `/${firstRel.split('/')[0]}`;
  }

  return {
    folderName,
    files: allFiles.slice(0, 50).map((file) => ({
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    })),
  };
}
