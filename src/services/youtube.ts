import type { VideoVisibility, YouTubeChannel, YouTubePlaylist } from '../types/autotube';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YT_UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3/videos';

export interface YouTubeUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  visibility: VideoVisibility;
  publishAtIso?: string;
  madeForKids: boolean;
}

async function parseYouTubeError(res: Response): Promise<string> {
  try {
    const json = await res.json();
    const message = json?.error?.message;
    const reason = json?.error?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded') {
      return 'YouTube Data API daily upload quota exceeded for this project.';
    }
    if (reason === 'youtubeSignupRequired') {
      return 'This Google account does not have an active YouTube channel yet. Create a YouTube channel first.';
    }
    if (message) return message;
  } catch {
    // ignore JSON parse failure
  }
  return `YouTube API error (${res.status} ${res.statusText})`;
}

export async function fetchMyChannel(accessToken: string, fallbackEmail: string): Promise<YouTubeChannel> {
  const res = await fetch(
    `${YT_API_BASE}/channels?part=snippet,statistics&mine=true`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    throw new Error(await parseYouTubeError(res));
  }

  const data = await res.json();
  const item = data?.items?.[0];
  if (!item) {
    return {
      id: 'no-channel',
      title: fallbackEmail.split('@')[0] || 'YouTube Account',
      email: fallbackEmail,
    };
  }

  return {
    id: item.id,
    title: item.snippet?.title || 'My YouTube Channel',
    customUrl: item.snippet?.customUrl,
    thumbnailUrl: item.snippet?.thumbnails?.default?.url,
    subscriberCount: item.statistics?.subscriberCount,
    videoCount: item.statistics?.videoCount,
    email: fallbackEmail,
  };
}

export async function fetchMyPlaylists(accessToken: string): Promise<YouTubePlaylist[]> {
  const res = await fetch(
    `${YT_API_BASE}/playlists?part=snippet,contentDetails&mine=true&maxResults=50`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    throw new Error(await parseYouTubeError(res));
  }

  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map((item: { id: string; snippet?: { title?: string }; contentDetails?: { itemCount?: number } }) => ({
    id: item.id,
    title: item.snippet?.title || 'Untitled Playlist',
    itemCount: item.contentDetails?.itemCount ?? 0,
  }));
}

export async function createPlaylist(
  accessToken: string,
  title: string
): Promise<YouTubePlaylist> {
  const res = await fetch(`${YT_API_BASE}/playlists?part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      snippet: {
        title: title.slice(0, 150),
        description: 'Automatically organized by AutoTube Studio.',
      },
      status: {
        privacyStatus: 'public',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(await parseYouTubeError(res));
  }

  const data = await res.json();
  return {
    id: data.id,
    title: data.snippet?.title || title,
    itemCount: 0,
  };
}

export async function addVideoToPlaylist(
  accessToken: string,
  playlistId: string,
  videoId: string
): Promise<void> {
  const res = await fetch(`${YT_API_BASE}/playlistItems?part=snippet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      snippet: {
        playlistId,
        resourceId: {
          kind: 'youtube#video',
          videoId,
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(await parseYouTubeError(res));
  }
}

function buildYouTubeVideoResource(metadata: YouTubeUploadMetadata) {
  // YouTube Data API v3 rule: to schedule a video with publishAt,
  // status.privacyStatus MUST be "private" and publishAt MUST be ISO 8601 in the future.
  const isScheduled =
    metadata.visibility === 'scheduled' &&
    Boolean(metadata.publishAtIso) &&
    Date.parse(metadata.publishAtIso || '') > Date.now() + 5 * 60 * 1000;

  const status: Record<string, unknown> = {
    privacyStatus: isScheduled ? 'private' : metadata.visibility === 'scheduled' ? 'private' : metadata.visibility,
    selfDeclaredMadeForKids: metadata.madeForKids,
  };

  if (isScheduled && metadata.publishAtIso) {
    status.publishAt = new Date(metadata.publishAtIso).toISOString();
  }

  return {
    snippet: {
      title: metadata.title.slice(0, 100),
      description: metadata.description.slice(0, 5000),
      tags: metadata.tags.slice(0, 30),
      categoryId: metadata.categoryId || '22',
    },
    status,
  };
}

export async function uploadVideoResumable(
  accessToken: string,
  file: File,
  metadata: YouTubeUploadMetadata,
  onProgress: (loadedBytes: number, totalBytes: number, speedBps: number) => void,
  abortSignal?: AbortSignal
): Promise<{ videoId: string; url: string }> {
  const resource = buildYouTubeVideoResource(metadata);

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(
    `${YT_UPLOAD_BASE}?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(file.size),
        'X-Upload-Content-Type': file.type || 'video/mp4',
      },
      body: JSON.stringify(resource),
      signal: abortSignal,
    }
  );

  if (!initRes.ok) {
    throw new Error(await parseYouTubeError(initRes));
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload URL.');
  }

  // Step 2: Stream file bytes via XMLHttpRequest for live progress + speed telemetry
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');

    let lastLoaded = 0;
    let lastTime = performance.now();

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload paused by user.', 'AbortError'));
    };

    if (abortSignal) {
      if (abortSignal.aborted) {
        onAbort();
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const now = performance.now();
      const elapsedSec = Math.max((now - lastTime) / 1000, 0.05);
      const deltaBytes = Math.max(event.loaded - lastLoaded, 0);
      const speedBps = deltaBytes / elapsedSec;
      lastLoaded = event.loaded;
      lastTime = now;
      onProgress(event.loaded, event.total, speedBps);
    };

    xhr.onload = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const response = JSON.parse(xhr.responseText);
          const videoId = response.id as string;
          onProgress(file.size, file.size, 0);
          resolve({
            videoId,
            url: `https://studio.youtube.com/video/${videoId}/edit`,
          });
        } catch {
          reject(new Error('Upload succeeded, but could not parse YouTube video ID.'));
        }
      } else {
        let errMsg = `YouTube upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error?.message) errMsg = parsed.error.message;
        } catch {
          // keep default message
        }
        reject(new Error(errMsg));
      }
    };

    xhr.onerror = () => {
      abortSignal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error occurred while uploading video to YouTube.'));
    };

    xhr.send(file);
  });
}

export async function updateVideoMetadata(
  accessToken: string,
  videoId: string,
  metadata: YouTubeUploadMetadata
): Promise<void> {
  const resource = buildYouTubeVideoResource(metadata);
  const res = await fetch(`${YT_API_BASE}/videos?part=snippet,status`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: videoId,
      ...resource,
    }),
  });

  if (!res.ok) {
    throw new Error(await parseYouTubeError(res));
  }
}
