import { useEffect, useState } from 'react';
import type {
  BatchSummary,
  RegeneratableField,
  TrimMode,
  VideoQueueItem,
  VideoVisibility,
  YouTubePlaylist,
} from '../types/autotube';
import { clampTrimValues, formatBytes, formatDuration } from '../utils/videoAnalyzer';
import { VideoTrimPanel } from './VideoTrimPanel';

interface AIMetadataReviewProps {
  batch: BatchSummary;
  items: VideoQueueItem[];
  playlists: YouTubePlaylist[];
  selectedId: string | null;
  onSelectId: (id: string) => void;
  onSaveVideo: (
    id: string,
    updates: {
      title: string;
      description: string;
      tags: string[];
      playlistName: string;
      visibility: VideoVisibility;
      publishAtIso: string;
      displaySlot: string;
      madeForKids: boolean;
    }
  ) => Promise<void>;
  onRegenerateVideo: (id: string) => Promise<void>;
  onRegenerateField: (
    id: string,
    field: RegeneratableField,
    draft: { title: string; description: string; tags: string[] }
  ) => Promise<{ title?: string; description?: string; tags?: string[] }>;
  onUpdateTrim: (
    id: string,
    trim: {
      trimStartSeconds: number;
      trimEndSeconds: number;
      trimMode: TrimMode;
      trimNote?: string;
    }
  ) => void;
  onDetectTrim: (id: string) => Promise<{
    trimStartSeconds: number;
    trimEndSeconds: number;
    reason: string;
  }>;
  onApproveAllAndSync: () => void;
  onBackToTracker: () => void;
  onGoToDropzone: () => void;
}

function isoToDatetimeLocal(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatLocalSlot(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export function AIMetadataReview({
  batch,
  items,
  playlists,
  selectedId,
  onSelectId,
  onSaveVideo,
  onRegenerateVideo,
  onRegenerateField,
  onUpdateTrim,
  onDetectTrim,
  onApproveAllAndSync,
  onBackToTracker,
  onGoToDropzone,
}: AIMetadataReviewProps) {
  const activeItem = items.find((i) => i.id === selectedId) || items[0] || null;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [playlistName, setPlaylistName] = useState('');
  const [scheduleLocal, setScheduleLocal] = useState('');
  const [visibility, setVisibility] = useState<VideoVisibility>('scheduled');
  const [madeForKids, setMadeForKids] = useState(false);

  const [isRegeneratingAll, setIsRegeneratingAll] = useState(false);
  const [regeneratingField, setRegeneratingField] = useState<RegeneratableField | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Changes sync automatically to your active upload queue.'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!activeItem) return;
    setTitle(activeItem.title);
    setDescription(activeItem.description);
    setTags(activeItem.tags);
    setPlaylistName(activeItem.playlistName);
    setScheduleLocal(isoToDatetimeLocal(activeItem.publishAtIso));
    setVisibility(activeItem.visibility);
    setMadeForKids(activeItem.madeForKids);
    setErrorMessage(null);
    setStatusMessage(
      activeItem.youtubeVideoId
        ? 'Already uploaded to YouTube — saving will update metadata live on your channel.'
        : 'Changes sync automatically to your active upload queue.'
    );
  }, [
    activeItem?.id,
    activeItem?.title,
    activeItem?.description,
    activeItem?.publishAtIso,
    activeItem?.playlistName,
  ]);

  if (!activeItem) {
    return (
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-12 flex flex-col items-center justify-center text-center gap-6">
        <div className="w-16 h-16 rounded-full bg-light-surface-variant text-light-primary inline-flex items-center justify-center">
          <span className="material-symbols-outlined text-[32px]" aria-hidden="true">
            auto_awesome
          </span>
        </div>
        <div className="flex flex-col gap-2 max-w-md">
          <h1 className="font-headline text-headline-md text-light-on-surface">
            No videos to inspect yet
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Drop a folder of videos first. AutoTube will generate titles, descriptions, tags, playlists, and upload intervals for review.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToDropzone}
          className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors cursor-pointer"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            drive_folder_upload
          </span>
          <span>Drop a video folder</span>
        </button>
      </main>
    );
  }

  const playlistOptions = Array.from(
    new Set([
      ...playlists.map((p) => p.title),
      ...items.map((i) => i.playlistName).filter(Boolean),
      ...(playlistName ? [playlistName] : []),
    ])
  );

  const handleAddTag = () => {
    const cleaned = newTag.replace(/^#/, '').trim();
    if (!cleaned) return;
    if (!tags.includes(cleaned)) {
      setTags([...tags, cleaned]);
    }
    setNewTag('');
  };

  const handleRemoveTag = (idx: number) => {
    setTags(tags.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const parsedDate = scheduleLocal
        ? new Date(scheduleLocal)
        : new Date(activeItem.publishAtIso || Date.now() + 3600000);
      const publishAtIso = Number.isNaN(parsedDate.getTime())
        ? activeItem.publishAtIso
        : parsedDate.toISOString();
      const displaySlot = formatLocalSlot(publishAtIso);

      await onSaveVideo(activeItem.id, {
        title: title.trim() || activeItem.filename,
        description: description.trim(),
        tags,
        playlistName,
        visibility,
        publishAtIso,
        displaySlot,
        madeForKids,
      });
      setStatusMessage(`Saved and approved for ${activeItem.filename}.`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save metadata.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRegenerateAll = async () => {
    setErrorMessage(null);
    setIsRegeneratingAll(true);
    try {
      await onRegenerateVideo(activeItem.id);
      setStatusMessage(`Regenerated all AI metadata for ${activeItem.filename}.`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to regenerate AI metadata.');
    } finally {
      setIsRegeneratingAll(false);
    }
  };

  const handleRegenerateSingleField = async (field: RegeneratableField) => {
    setErrorMessage(null);
    setRegeneratingField(field);
    try {
      const updated = await onRegenerateField(activeItem.id, field, {
        title,
        description,
        tags,
      });
      if (field === 'title' && updated.title) setTitle(updated.title);
      if (field === 'description' && updated.description) setDescription(updated.description);
      if (field === 'tags' && updated.tags) setTags(updated.tags);
      setStatusMessage(
        `Refreshed ${field} using text-only prompt (no video frames re-sent).`
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : `Failed to refresh ${field}.`);
    } finally {
      setRegeneratingField(null);
    }
  };

  const unuploadedReadyCount = items.filter(
    (i) => i.status === 'ready' || i.status === 'pending' || i.status === 'error'
  ).length;

  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-8 flex flex-col gap-8">
      {/* Page Header */}
      <section aria-labelledby="review-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={onBackToTracker}
            className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline self-start mb-1 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Upload Tracker</span>
          </button>
          <h1 id="review-heading" className="font-headline text-headline-lg text-light-on-surface">
            AI metadata &amp; title review
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-prose">
            Inspect or override titles, descriptions, playlists, and upload intervals for{' '}
            <span className="font-mono text-mono-md text-light-on-surface">{batch.folderName}</span>. Use single-field refresh buttons below to save tokens.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            disabled={isRegeneratingAll || regeneratingField !== null}
            onClick={handleRegenerateAll}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              auto_awesome
            </span>
            <span>{isRegeneratingAll ? 'Regenerating...' : 'Regenerate all'}</span>
          </button>

          <button
            type="button"
            onClick={onApproveAllAndSync}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              done_all
            </span>
            <span>
              {unuploadedReadyCount > 0
                ? `Approve all & upload (${unuploadedReadyCount})`
                : `All ${items.length} synced`}
            </span>
          </button>
        </div>
      </section>

      {/* Two-Column Split Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Batch Video Selector */}
        <aside className="lg:col-span-4 flex flex-col gap-2" aria-label="Videos in batch">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant">
              Batch videos ({items.length})
            </span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {batch.cadenceSummary}
            </span>
          </div>

          <div className="flex flex-col gap-2 max-h-[760px] overflow-y-auto pr-1">
            {items.map((video) => {
              const isSelected = video.id === activeItem.id;
              const badgeLabel =
                video.status === 'scheduled' || video.status === 'published'
                  ? 'Scheduled'
                  : video.status === 'uploading'
                  ? `Uploading ${video.uploadProgress}%`
                  : video.status === 'analyzing' || video.status === 'extracting'
                  ? 'Analyzing...'
                  : video.metadataSource === 'cached'
                  ? 'Cached'
                  : video.metadataSource === 'template'
                  ? 'Template'
                  : video.approved
                  ? 'Approved'
                  : video.metadataSource === 'default+ai'
                  ? 'Default + AI'
                  : 'Auto-AI';

              const badgeColor =
                video.status === 'scheduled' ||
                video.status === 'published' ||
                video.approved ||
                video.metadataSource === 'cached' ||
                video.metadataSource === 'template'
                  ? 'text-success'
                  : video.status === 'error'
                  ? 'text-light-error'
                  : video.metadataSource === 'default+ai'
                  ? 'text-light-secondary'
                  : 'text-light-primary';

              return (
                <button
                  key={video.id}
                  type="button"
                  onClick={() => onSelectId(video.id)}
                  className={
                    isSelected
                      ? 'w-full text-left bg-light-surface-container-lowest border-2 border-light-primary rounded p-4 flex flex-col gap-1 shadow-sm transition-colors cursor-pointer'
                      : 'w-full text-left bg-light-surface-container-low border border-light-outline-variant rounded p-4 flex flex-col gap-1 transition-colors hover:bg-light-surface-container cursor-pointer'
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums truncate">
                      {video.filename}
                    </span>
                    <span className={`font-label text-label-sm shrink-0 ${badgeColor}`}>
                      {badgeLabel}
                    </span>
                  </div>
                  <span className="font-title text-title-md text-light-on-surface line-clamp-1">
                    {video.title || video.filename}
                  </span>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums truncate">
                    {video.displaySlot || 'Auto slot'} • {video.playlistName || 'No playlist'}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Column: Metadata & Schedule Inspector */}
        <div className="lg:col-span-8">
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6">
            {/* Source File Telemetry Header */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0" aria-hidden="true">
                    {activeItem.isShort ? 'smartphone' : 'movie'}
                  </span>
                  <span className="font-mono text-mono-md text-light-on-surface truncate">
                    {activeItem.filename}
                  </span>
                </div>
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  {activeItem.durationSeconds > 0
                    ? activeItem.trimStartSeconds > 0 || activeItem.trimEndSeconds > 0
                      ? `${formatDuration(activeItem.durationSeconds)} → ${formatDuration(
                          clampTrimValues(
                            activeItem.durationSeconds,
                            activeItem.trimStartSeconds,
                            activeItem.trimEndSeconds
                          ).effectiveDuration
                        )} • `
                      : `${formatDuration(activeItem.durationSeconds)} • `
                    : ''}
                  {activeItem.width > 0 ? `${activeItem.width}x${activeItem.height} • ` : ''}
                  {formatBytes(activeItem.fileSizeBytes)}
                </span>
              </div>

              <span className="font-label text-label-sm text-success shrink-0">
                {activeItem.analysisBadge || 'Analyzed by Gemini'}
              </span>
            </header>

            {/* Per-Video Visual Intro/Outro Trim Editor */}
            <VideoTrimPanel
              file={activeItem.file}
              durationSeconds={activeItem.durationSeconds}
              trimStartSeconds={activeItem.trimStartSeconds}
              trimEndSeconds={activeItem.trimEndSeconds}
              trimMode={activeItem.trimMode}
              trimNote={activeItem.trimNote}
              disabled={Boolean(activeItem.youtubeVideoId)}
              onChangeTrim={(next) => onUpdateTrim(activeItem.id, next)}
              onDetectTrimWithAI={() => onDetectTrim(activeItem.id)}
            />

            {/* Real Extracted Keyframe Preview Strip */}
            {activeItem.framesBase64.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Captured video {activeItem.framesBase64.length === 1 ? 'frame' : 'frames'} inspected by AI
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {activeItem.framesBase64.map((frame, i) => (
                    <div
                      key={i}
                      className="aspect-video rounded overflow-hidden border border-light-outline-variant bg-light-surface-container-low"
                    >
                      <img
                        src={frame}
                        alt={`Video frame ${i + 1} from ${activeItem.filename}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Video Title Input + Text-Only Field Refresh */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="input-title" className="font-label text-label-lg text-light-on-surface">
                  YouTube title
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={regeneratingField !== null || isRegeneratingAll}
                    onClick={() => handleRegenerateSingleField('title')}
                    className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      refresh
                    </span>
                    <span>{regeneratingField === 'title' ? 'Rewriting...' : 'Rewrite title (text-only)'}</span>
                  </button>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    {title.length} / 100
                  </span>
                </div>
              </div>
              <input
                id="input-title"
                type="text"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-body text-body-md text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </div>

            {/* Video Description Textarea + Text-Only Field Refresh */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="input-description" className="font-label text-label-lg text-light-on-surface">
                  Description &amp; AI chapters
                </label>
                <button
                  type="button"
                  disabled={regeneratingField !== null || isRegeneratingAll}
                  onClick={() => handleRegenerateSingleField('description')}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>
                    {regeneratingField === 'description' ? 'Rewriting...' : 'Rewrite description (text-only)'}
                  </span>
                </button>
              </div>
              <textarea
                id="input-description"
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-body text-body-md text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </div>

            {/* AI Tags + Text-Only Field Refresh */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-lg text-light-on-surface">AI tags</span>
                <button
                  type="button"
                  disabled={regeneratingField !== null || isRegeneratingAll}
                  onClick={() => handleRegenerateSingleField('tags')}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>{regeneratingField === 'tags' ? 'Refreshing...' : 'Refresh tags (text-only)'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {tags.map((tag, idx) => (
                  <span
                    key={`${tag}-${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface"
                  >
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(idx)}
                      aria-label={`Remove ${tag}`}
                      className="inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="Add tag..."
                    className="w-28 rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1 font-label text-label-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-2.5 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>
            </div>

            {/* Playlist, Schedule & Visibility Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-light-outline-variant">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="select-playlist" className="font-label text-label-sm text-light-on-surface-variant">
                  AI-assigned playlist
                </label>
                <select
                  id="select-playlist"
                  value={playlistName}
                  onChange={(e) => setPlaylistName(e.target.value)}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                >
                  <option value="">Do not assign playlist</option>
                  {playlistOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="input-schedule" className="font-label text-label-sm text-light-on-surface-variant">
                  Publish slot (AI interval)
                </label>
                <input
                  id="input-schedule"
                  type="datetime-local"
                  value={scheduleLocal}
                  onChange={(e) => setScheduleLocal(e.target.value)}
                  disabled={visibility !== 'scheduled'}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary disabled:opacity-50"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="select-visibility" className="font-label text-label-sm text-light-on-surface-variant">
                  Visibility
                </label>
                <select
                  id="select-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as VideoVisibility)}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                >
                  <option value="scheduled">Scheduled (Public)</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                  <option value="public">Public immediately</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={madeForKids}
                  onChange={(e) => setMadeForKids(e.target.checked)}
                  className="rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                />
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Marked as &ldquo;Made for kids&rdquo;
                </span>
              </label>

              {activeItem.isNewPlaylist && playlistName && (
                <span className="font-label text-label-sm text-light-primary">
                  New playlist &ldquo;{playlistName}&rdquo; will be created automatically
                </span>
              )}
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="px-4 py-2.5 rounded bg-light-error-container text-light-on-error-container font-body text-body-sm"
              >
                {errorMessage}
              </div>
            )}

            {/* Card Footer Actions */}
            <footer className="pt-4 border-t border-light-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {statusMessage}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    check
                  </span>
                  <span>
                    {isSaving
                      ? 'Saving...'
                      : activeItem.youtubeVideoId
                      ? 'Update on YouTube'
                      : 'Save & approve video'}
                  </span>
                </button>
              </div>
            </footer>
          </article>
        </div>
      </section>
    </main>
  );
}
