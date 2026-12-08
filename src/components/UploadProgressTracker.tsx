import { useState } from 'react';
import type {
  BatchSummary,
  DefaultRulesConfig,
  TokenUsageEvent,
  VideoQueueItem,
} from '../types/autotube';
import { clampTrimValues, formatBytes, formatDuration, formatEta } from '../utils/videoAnalyzer';
import { TokensInlineSummary } from './TokensPanel';

interface UploadProgressTrackerProps {
  batch: BatchSummary;
  items: VideoQueueItem[];
  rules: DefaultRulesConfig;
  tokenEvents: TokenUsageEvent[];
  isPaused: boolean;
  isPipelineRunning: boolean;
  onTogglePause: () => void;
  onStopAllUploads: () => void;
  onStopSingleItem: (id: string) => void;
  onResumeStoppedAll: () => void;
  onStartUploadingReady: () => void;
  onRetryItem: (id: string) => void;
  onApplyTemplateToItem?: (id: string) => void;
  onApplyTemplateToAllErrors?: () => void;
  onInspectItem: (id: string) => void;
  onOpenTokensPanel: () => void;
  onGoToDropzone: () => void;
  onGoToReview: () => void;
}

function cleanDisplayError(msg?: string): string {
  if (!msg) return 'Upload failed';
  const lower = msg.toLowerCase();
  if (
    lower.includes('api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('access_token_type_unsupported') ||
    msg.includes('401')
  ) {
    return 'Gemini API key is not configured or invalid. Go to Settings > Secrets in AI Studio (or apply Series Template below).';
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return 'Gemini API permission denied. Please verify your API key in Settings > Secrets.';
  }
  try {
    const match = msg.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (parsed?.error?.message) {
        return String(parsed.error.message);
      }
    }
  } catch {
    // ignore
  }
  return msg;
}

type FilterKey = 'all' | 'uploading' | 'queued' | 'scheduled' | 'stopped' | 'failed';

export function UploadProgressTracker({
  batch,
  items,
  rules,
  tokenEvents,
  isPaused,
  isPipelineRunning,
  onTogglePause,
  onStopAllUploads,
  onStopSingleItem,
  onResumeStoppedAll,
  onStartUploadingReady,
  onRetryItem,
  onApplyTemplateToItem,
  onApplyTemplateToAllErrors,
  onInspectItem,
  onOpenTokensPanel,
  onGoToDropzone,
  onGoToReview,
}: UploadProgressTrackerProps) {
  const [filter, setFilter] = useState<FilterKey>('all');


  if (items.length === 0) {
    return (
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-12 flex flex-col items-center justify-center text-center gap-6">
        <div className="w-16 h-16 rounded-full bg-light-surface-variant text-light-primary inline-flex items-center justify-center">
          <span className="material-symbols-outlined text-[32px]" aria-hidden="true">
            cloud_upload
          </span>
        </div>
        <div className="flex flex-col gap-2 max-w-md">
          <h1 className="font-headline text-headline-md text-light-on-surface">
            No active upload batch yet
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Drop a folder of videos to let AI generate titles, descriptions, playlists, and upload intervals automatically.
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

  const uploadingItems = items.filter((i) => i.status === 'uploading' || i.status === 'trimming');
  const queuedItems = items.filter(
    (i) =>
      i.status === 'pending' ||
      i.status === 'extracting' ||
      i.status === 'analyzing' ||
      i.status === 'ready'
  );
  const readyItems = items.filter((i) => i.status === 'ready');
  const scheduledItems = items.filter((i) => i.status === 'scheduled' || i.status === 'published');
  const stoppedItems = items.filter((i) => i.status === 'stopped');
  const failedItems = items.filter((i) => i.status === 'error');

  const totalBytes = items.reduce((acc, i) => acc + i.fileSizeBytes, 0);
  const uploadedBytes = items.reduce((acc, i) => {
    if (i.status === 'scheduled' || i.status === 'published') return acc + i.fileSizeBytes;
    return acc + i.bytesUploaded;
  }, 0);

  // Combine analysis progress + trim/upload progress smoothly
  const completionPct = (() => {
    if (items.length === 0) return 0;
    const totalWeight = items.reduce((acc, item) => {
      if (item.status === 'scheduled' || item.status === 'published') return acc + 100;
      if (item.status === 'uploading') return acc + 25 + Math.round(item.uploadProgress * 0.75);
      if (item.status === 'trimming') return acc + 22;
      if (item.status === 'ready') return acc + 20;
      if (item.status === 'analyzing') return acc + 10;
      if (item.status === 'extracting') return acc + 5;
      return acc;
    }, 0);
    return Math.min(100, Math.round(totalWeight / items.length));
  })();

  const activeUpload = uploadingItems[0];
  const speedBps = isPaused ? 0 : activeUpload?.uploadSpeedBps || 0;
  const remainingBytes = Math.max(0, totalBytes - uploadedBytes);
  const speedMbps = speedBps > 0 ? `${(speedBps / (1024 * 1024)).toFixed(1)} MB/s` : '';

  const allCompleted = scheduledItems.length === items.length;
  const isBatchStopped =
    !isPipelineRunning && !isPaused && stoppedItems.length > 0 && uploadingItems.length === 0;
  const canStopUploading =
    !allCompleted && (isPipelineRunning || isPaused || uploadingItems.length > 0);
  const canStartReadyUploads = readyItems.length > 0 && !isPipelineRunning;
  const canResumeStopped = stoppedItems.length > 0 && !isPipelineRunning;

  const etaDisplay = (() => {
    if (allCompleted) return 'All videos synced';
    if (isBatchStopped) return 'Stopped by user';
    if (isPaused) return 'Paused • 0.0 MB/s';
    if (activeUpload?.status === 'trimming') {
      return 'Trimming intro/outro with FFmpeg...';
    }
    if (activeUpload) {
      return `${formatEta(remainingBytes, speedBps)}${speedMbps ? ` • ${speedMbps}` : ''}`;
    }
    if (items.some((i) => i.status === 'extracting' || i.status === 'analyzing')) {
      return 'AI analyzing video frames...';
    }
    if (readyItems.length > 0 && !isPipelineRunning) {
      return 'Ready for upload approval';
    }
    if (failedItems.length > 0 && uploadingItems.length === 0 && !isPipelineRunning) {
      return `${failedItems.length} failed — retry or use template`;
    }
    return 'Waiting';
  })();

  const hasCustomDefaults = Boolean(
    rules.titlePrefix.trim() || rules.descriptionFooter.trim() || rules.alwaysIncludeTags.trim()
  );

  const filteredItems = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'uploading') return item.status === 'uploading' || item.status === 'trimming';
    if (filter === 'queued') {
      return (
        item.status === 'pending' ||
        item.status === 'extracting' ||
        item.status === 'analyzing' ||
        item.status === 'ready'
      );
    }
    if (filter === 'scheduled') return item.status === 'scheduled' || item.status === 'published';
    if (filter === 'stopped') return item.status === 'stopped';
    if (filter === 'failed') return item.status === 'error';
    return true;
  });

  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-8 flex flex-col gap-8">
      {/* Page Heading + Batch Controls */}
      <section aria-labelledby="tracker-heading" className="flex flex-col gap-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div
              className={
                isBatchStopped
                  ? 'inline-flex items-center gap-1.5 text-light-error'
                  : 'inline-flex items-center gap-1.5 text-light-primary'
              }
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {isBatchStopped ? 'stop_circle' : 'auto_awesome'}
              </span>
              <span className="font-label text-label-sm uppercase tracking-wider">
                {allCompleted
                  ? 'Batch Complete'
                  : isBatchStopped
                  ? 'Upload Stopped'
                  : isPaused
                  ? 'Autopilot Paused'
                  : isPipelineRunning
                  ? 'Autopilot Active'
                  : 'AI Metadata Ready'}
              </span>
            </div>
            <h1 id="tracker-heading" className="font-headline text-headline-lg text-light-on-surface">
              Upload progress &amp; status tracker
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-prose">
              {batch.scheduleRationale ||
                'AI analyzes video content, writes titles and metadata, assigns playlists, and spaces publish slots automatically.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            {canStartReadyUploads && (
              <button
                type="button"
                onClick={onStartUploadingReady}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  cloud_upload
                </span>
                <span>Upload {readyItems.length} ready</span>
              </button>
            )}

            {canResumeStopped && (
              <button
                type="button"
                onClick={onResumeStoppedAll}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  play_arrow
                </span>
                <span>Resume stopped ({stoppedItems.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onGoToReview}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                edit_note
              </span>
              <span>Review metadata</span>
            </button>

            {canStopUploading && (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {isPaused ? 'play_arrow' : 'pause'}
                  </span>
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>

                <button
                  type="button"
                  onClick={onStopAllUploads}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-error-container text-light-on-error-container border border-light-error/30 font-label text-label-lg transition-colors hover:bg-light-error hover:text-light-on-error cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    stop_circle
                  </span>
                  <span>Stop uploading</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Overall Batch Progress Card */}
        <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-center">
            <div className="md:col-span-2 flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
                  folder_open
                </span>
                <span className="font-title text-title-md text-light-on-surface truncate">
                  {batch.folderName}
                </span>
              </div>
              <p className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {items.length} {items.length === 1 ? 'video' : 'videos'} • {formatBytes(totalBytes)} total • {batch.cadenceSummary}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Batch completion
              </span>
              <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                {completionPct}%
              </span>
            </div>

            <div className="flex flex-col gap-1 md:items-end">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Estimated time left
              </span>
              <span className="font-mono text-mono-md text-light-on-surface tabular-nums">
                {etaDisplay}
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="flex flex-col gap-2">
            <div
              className="w-full h-2.5 rounded-full bg-light-surface-container-high overflow-hidden"
              role="progressbar"
              aria-valuenow={completionPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Overall batch upload progress"
            >
              <div
                className={
                  isBatchStopped
                    ? 'h-full rounded-full bg-light-error transition-all duration-300'
                    : 'h-full rounded-full bg-light-primary transition-all duration-300'
                }
                style={{ width: `${completionPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
                  {scheduledItems.length} Scheduled on YouTube
                </span>
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-light-primary" aria-hidden="true" />
                  {uploadingItems.length} Uploading now
                </span>
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-light-secondary" aria-hidden="true" />
                  {queuedItems.length} Queued
                </span>
                {stoppedItems.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-error tabular-nums">
                    <span className="w-2 h-2 rounded-full bg-light-error" aria-hidden="true" />
                    {stoppedItems.length} Stopped
                  </span>
                )}
                {failedItems.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-error tabular-nums">
                    <span className="w-2 h-2 rounded-full bg-light-error" aria-hidden="true" />
                    {failedItems.length} Failed
                  </span>
                )}
              </div>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {batch.tokensSavedNote
                  ? batch.tokensSavedNote
                  : `Defaults: ${hasCustomDefaults ? 'Custom rules + AI' : 'None (Full AI metadata)'}`}
              </span>
            </div>
          </div>
        </article>

        {/* Inline Live Batch Token Usage Breakdown */}
        <TokensInlineSummary
          events={tokenEvents}
          activeBatchId={batch.batchId}
          onOpenFullPanel={onOpenTokensPanel}
        />
      </section>

      {/* Queue Filter Bar + Video Status List */}
      <section aria-label="Video upload queue" className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter uploads by status">
            {(
              [
                { key: 'all', label: `All (${items.length})` },
                { key: 'uploading', label: `Uploading (${uploadingItems.length})` },
                { key: 'queued', label: `Queued (${queuedItems.length})` },
                { key: 'scheduled', label: `Scheduled (${scheduledItems.length})` },
                ...(stoppedItems.length > 0
                  ? [{ key: 'stopped', label: `Stopped (${stoppedItems.length})` }]
                  : []),
                ...(failedItems.length > 0
                  ? [{ key: 'failed', label: `Failed (${failedItems.length})` }]
                  : []),
              ] as Array<{ key: FilterKey; label: string }>
            ).map((btn) => {
              const active = filter === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(btn.key)}
                  className={
                    active
                      ? 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-accent text-on-accent font-label text-label-sm transition-colors cursor-pointer'
                      : 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant font-label text-label-sm transition-colors hover:bg-light-surface-container cursor-pointer'
                  }
                >
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
            {isBatchStopped ? 'Upload halted — click Resume to restart' : 'Auto-syncing to YouTube Studio'}
          </span>
        </div>

        {/* Error Resolution Banner */}
        {failedItems.length > 0 && (
          <div
            role="alert"
            className="bg-light-error-container text-light-on-error-container border border-light-error/30 rounded-md p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
                error
              </span>
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-label text-label-lg">
                  {failedItems.length} {failedItems.length === 1 ? 'video needs' : 'videos need'} attention
                </span>
                <span className="font-body text-body-sm">
                  {cleanDisplayError(failedItems[0]?.errorMessage)}
                </span>
              </div>
            </div>
            {onApplyTemplateToAllErrors && (
              <button
                type="button"
                onClick={onApplyTemplateToAllErrors}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container transition-colors shrink-0 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  auto_fix_high
                </span>
                <span>Use Series Template (0 AI)</span>
              </button>
            )}
          </div>
        )}

        {/* Tracker Rows */}
        <div className="grid grid-cols-1 gap-4">
          {filteredItems.map((item, idx) => {
            const isTrimming = item.status === 'trimming';
            const isUploading = item.status === 'uploading';
            const isDone = item.status === 'scheduled' || item.status === 'published';
            const isAnalyzing = item.status === 'extracting' || item.status === 'analyzing';
            const isStopped = item.status === 'stopped';
            const isError = item.status === 'error';
            const hasTrim = item.trimStartSeconds > 0 || item.trimEndSeconds > 0;
            const trimBounds = hasTrim
              ? clampTrimValues(item.durationSeconds, item.trimStartSeconds, item.trimEndSeconds)
              : null;

            return (
              <article
                key={item.id}
                className={
                  isUploading || isTrimming
                    ? 'bg-light-surface-container-lowest border border-light-primary rounded-md p-6 shadow-sm flex flex-col gap-4'
                    : isError || isStopped
                    ? 'bg-light-surface-container-lowest border border-light-error/60 rounded-md p-6 flex flex-col gap-3'
                    : 'bg-light-surface-container-low border border-light-outline-variant rounded-md p-6 flex flex-col gap-3'
                }
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start lg:items-center">
                  <div className="lg:col-span-5 flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      <span className="truncate max-w-[260px]" title={item.filename}>
                        {item.filename}
                      </span>
                      <span>• {formatBytes(item.fileSizeBytes)}</span>
                      {item.durationSeconds > 0 && (
                        <span>
                          •{' '}
                          {trimBounds && trimBounds.effectiveDuration > 0
                            ? `${formatDuration(item.durationSeconds)} → ${formatDuration(trimBounds.effectiveDuration)}`
                            : formatDuration(item.durationSeconds)}
                        </span>
                      )}
                    </div>
                    <h2 className="font-title text-title-md text-light-on-surface">
                      {isAnalyzing
                        ? item.status === 'extracting'
                          ? 'Extracting video frames & resolution...'
                          : 'Analyzing video content with Gemini AI...'
                        : item.title || item.filename}
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {isError
                        ? cleanDisplayError(item.errorMessage)
                        : isStopped
                        ? item.errorMessage || 'Upload stopped by user'
                        : isTrimming
                        ? `Trimming -${item.trimStartSeconds}s start / -${item.trimEndSeconds}s end (${item.trimMode === 'exact' ? 'exact cut' : 'fast lossless'})...`
                        : isDone
                        ? 'Uploaded to YouTube • Ready in YouTube Studio'
                        : isAnalyzing
                        ? 'Inspecting video keyframes and matching channel playlists'
                        : item.summaryLine || 'AI metadata & schedule slot ready'}
                    </p>
                  </div>

                  <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
                    {(!isError || item.playlistName) && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface">
                        <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                          {isAnalyzing ? 'auto_awesome' : 'playlist_add_check'}
                        </span>
                        <span>
                          {isAnalyzing
                            ? 'Detecting playlist'
                            : item.playlistName || 'No playlist'}
                        </span>
                      </span>
                    )}

                    {item.displaySlot && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant text-light-on-surface-variant font-mono text-mono-sm tabular-nums">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          schedule
                        </span>
                        <span>{item.displaySlot}</span>
                      </span>
                    )}

                    {hasTrim && (
                      <span className="inline-flex items-center gap-1 font-mono text-mono-sm text-light-primary tabular-nums">
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          content_cut
                        </span>
                        <span>
                          -{item.trimStartSeconds}s / -{item.trimEndSeconds}s
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="lg:col-span-3 flex flex-wrap items-center lg:justify-end gap-2">
                    {isTrimming && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          content_cut
                        </span>
                        <span>Trimming...</span>
                      </span>
                    )}

                    {isUploading && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm tabular-nums">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          {isPaused ? 'pause_circle' : 'cloud_upload'}
                        </span>
                        <span>
                          {isPaused ? `Paused ${item.uploadProgress}%` : `Uploading ${item.uploadProgress}%`}
                        </span>
                      </span>
                    )}

                    {(isUploading || isTrimming) && (
                      <button
                        type="button"
                        onClick={() => onStopSingleItem(item.id)}
                        title="Stop uploading this video"
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-error-container text-light-on-error-container hover:bg-light-error hover:text-light-on-error font-label text-label-sm transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          stop_circle
                        </span>
                        <span>Stop</span>
                      </button>
                    )}

                    {isAnalyzing && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          psychology
                        </span>
                        <span>AI Analyzing</span>
                      </span>
                    )}

                    {(item.status === 'pending' || item.status === 'ready') && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          hourglass_top
                        </span>
                        <span>{item.status === 'ready' ? `Queued #${idx + 1}` : 'Pending'}</span>
                      </span>
                    )}

                    {isDone && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          check_circle
                        </span>
                        <span>{item.status === 'scheduled' ? 'Scheduled' : 'Uploaded'}</span>
                      </span>
                    )}

                    {isStopped && (
                      <>
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            stop_circle
                          </span>
                          <span>Stopped</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onRetryItem(item.id)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            play_arrow
                          </span>
                          <span>Upload</span>
                        </button>
                      </>
                    )}

                    {isError && (
                      <>
                        <button
                          type="button"
                          onClick={() => onRetryItem(item.id)}
                          className="inline-flex items-center gap-1 px-3.5 py-1 rounded-full bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            refresh
                          </span>
                          <span>Retry</span>
                        </button>
                        {onApplyTemplateToItem && !item.description && item.tags.length === 0 && (
                          <button
                            type="button"
                            onClick={() => onApplyTemplateToItem(item.id)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              auto_fix_high
                            </span>
                            <span>Use template</span>
                          </button>
                        )}
                      </>
                    )}

                    {item.youtubeUrl && (
                      <a
                        href={item.youtubeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors"
                      >
                        <span>Studio</span>
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          open_in_new
                        </span>
                      </a>
                    )}

                    {!isAnalyzing && (
                      <button
                        type="button"
                        onClick={() => onInspectItem(item.id)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors cursor-pointer"
                      >
                        <span>Inspect</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Per-File Progress Bar */}
                {isUploading && (
                  <div className="flex items-center gap-4">
                    <div
                      className="flex-1 h-2 rounded-full bg-light-surface-container-high overflow-hidden"
                      role="progressbar"
                      aria-valuenow={item.uploadProgress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${item.filename} upload progress`}
                    >
                      <div
                        className="h-full rounded-full bg-light-primary transition-all duration-200"
                        style={{ width: `${item.uploadProgress}%` }}
                      />
                    </div>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">
                      {formatBytes(item.bytesUploaded)} / {formatBytes(item.fileSizeBytes)}
                    </span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
