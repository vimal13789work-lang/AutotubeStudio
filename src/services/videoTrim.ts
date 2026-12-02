import type { TrimMode } from '../types/autotube';

export interface TrimVideoResult {
  file: File;
  trimmedDurationSeconds?: number;
}

/**
 * Streams a local video File to the backend FFmpeg trimmer and returns a new trimmed File
 * ready for direct resumable upload to YouTube. Original local file is never modified.
 */
export async function trimVideoFileOnServer(params: {
  file: File;
  trimStartSeconds: number;
  trimEndSeconds: number;
  trimMode: TrimMode;
  durationSeconds: number;
  signal?: AbortSignal;
}): Promise<TrimVideoResult> {
  const { file, trimStartSeconds, trimEndSeconds, trimMode, durationSeconds, signal } = params;

  if (trimStartSeconds <= 0 && trimEndSeconds <= 0) {
    return { file };
  }

  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  const query = new URLSearchParams({
    start: String(Math.max(0, trimStartSeconds)),
    end: String(Math.max(0, trimEndSeconds)),
    mode: trimMode,
    ext,
    duration: String(Math.max(0, durationSeconds)),
  });

  const res = await fetch(`/api/video/trim?${query.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
    signal,
  });

  if (!res.ok) {
    let message = `Video trim failed (${res.status})`;
    try {
      const json = await res.json();
      if (json?.error) message = json.error;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const trimmedFile = new File([blob], `${baseName}_trimmed.mp4`, {
    type: 'video/mp4',
    lastModified: Date.now(),
  });

  const headerDuration = Number(res.headers.get('X-Trimmed-Duration'));
  return {
    file: trimmedFile,
    trimmedDurationSeconds: Number.isFinite(headerDuration) && headerDuration > 0 ? headerDuration : undefined,
  };
}
