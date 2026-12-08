import { useMemo, useRef, useState } from 'react';
import type { AnalysisDepth, DefaultRulesConfig, TrimMode, YouTubeChannel } from '../types/autotube';
import {
  countCacheHits,
  resolveFrameCountForFile,
} from '../utils/tokenSaver';
import {
  extractVideoFilesFromDataTransfer,
  extractVideoFilesFromInput,
  formatBytes,
} from '../utils/videoAnalyzer';

export interface StagedVideoFile {
  id: string;
  file: File;
  relativePath: string;
}

interface FolderDropzoneProps {
  channel: YouTubeChannel | null;
  rules: DefaultRulesConfig;
  aiConfigured?: boolean;
  stagedFolderName: string;
  stagedFiles: StagedVideoFile[];
  onSetStagedBatch: (folderName: string, files: StagedVideoFile[]) => void;
  onRemoveStagedFile: (id: string) => void;
  onClearStaged: () => void;
  onUpdateRules: (patch: Partial<DefaultRulesConfig>) => void;
  onLaunchBatch: (autoUpload: boolean) => void;
  onOpenRules: () => void;
}

type DropzoneMode = AnalysisDepth | 'template';

const MODE_OPTIONS: Array<{
  id: DropzoneMode;
  label: string;
  shortHint: string;
}> = [
  { id: 'auto-eco', label: 'Smart Auto-Eco', shortHint: '0 frames for clear names, 1 for camera dumps' },
  { id: 'eco', label: 'Eco (0 frames)', shortHint: 'Filename & specs only (~80% fewer tokens)' },
  { id: 'balanced', label: 'Balanced (1 frame)', shortHint: '1 midpoint frame per video' },
  { id: 'deep', label: 'Deep (4 frames)', shortHint: '4 keyframes per video for full visual review' },
  { id: 'template', label: 'Template (0 AI)', shortHint: 'Uses series template locally — zero AI tokens' },
];

export function FolderDropzone({
  channel,
  rules,
  aiConfigured = true,
  stagedFolderName,
  stagedFiles,
  onSetStagedBatch,
  onRemoveStagedFile,
  onClearStaged,
  onUpdateRules,
  onLaunchBatch,
  onOpenRules,
}: FolderDropzoneProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const activeMode: DropzoneMode = rules.templateOnlyMode ? 'template' : rules.analysisDepth;

  const hasCustomOverrides = Boolean(
    rules.titlePrefix.trim() ||
      rules.descriptionFooter.trim() ||
      rules.alwaysIncludeTags.trim() ||
      rules.cadenceMode === 'fixed' ||
      rules.templateOnlyMode ||
      rules.trimStartSeconds > 0 ||
      rules.trimEndSeconds > 0
  );

  const totalBytes = stagedFiles.reduce((acc, item) => acc + item.file.size, 0);

  const batchPlanSummary = useMemo(() => {
    if (stagedFiles.length === 0) return null;
    if (rules.templateOnlyMode) {
      return {
        cacheHits: 0,
        zeroFrameCount: stagedFiles.length,
        visionCount: 0,
        bundledCalls: 0,
        summaryText: `Series template active — 0 AI metadata calls for all ${stagedFiles.length} ${stagedFiles.length === 1 ? 'video' : 'videos'}${rules.cadenceMode === 'fixed' ? ' • Fixed schedule (0 AI)' : ''}`,
      };
    }

    const cacheHits = countCacheHits(stagedFiles, rules);
    let zeroFrameCount = 0;
    let visionCount = 0;

    for (const item of stagedFiles) {
      const frames = resolveFrameCountForFile(item.file.name, rules.analysisDepth);
      if (frames === 0) zeroFrameCount++;
      else visionCount++;
    }

    const uncachedEstimate = Math.max(0, stagedFiles.length - cacheHits);
    const bundledCalls =
      uncachedEstimate === 0
        ? 0
        : rules.analysisDepth === 'deep'
        ? Math.ceil(uncachedEstimate / 3)
        : Math.ceil(uncachedEstimate / 8);

    const parts: string[] = [];
    if (cacheHits > 0) parts.push(`${cacheHits} cached (0 tokens)`);
    if (uncachedEstimate > 0) {
      parts.push(
        `${bundledCalls} bundled AI ${bundledCalls === 1 ? 'call' : 'calls'} for ${uncachedEstimate} ${uncachedEstimate === 1 ? 'video' : 'videos'}`
      );
      if (rules.analysisDepth === 'auto-eco') {
        parts.push(`${zeroFrameCount} text-only, ${visionCount} single-frame`);
      } else if (rules.analysisDepth === 'eco') {
        parts.push('0 frames sent');
      } else if (rules.analysisDepth === 'balanced') {
        parts.push('1 frame/video');
      } else {
        parts.push('4 frames/video');
      }
    }
    if (rules.cadenceMode === 'fixed') {
      parts.push('Fixed schedule (0 AI)');
    }

    return {
      cacheHits,
      zeroFrameCount,
      visionCount,
      bundledCalls,
      summaryText: parts.join(' • '),
    };
  }, [stagedFiles, rules]);

  const handleSelectMode = (mode: DropzoneMode) => {
    if (mode === 'template') {
      onUpdateRules({ templateOnlyMode: true });
    } else {
      onUpdateRules({ templateOnlyMode: false, analysisDepth: mode });
    }
  };

  const ingestResults = (folderName: string, files: Array<{ file: File; relativePath: string }>) => {
    setDropError(null);
    if (files.length === 0) {
      setDropError('No supported video files (MP4, MOV, MKV, WebM) were found in that selection.');
      return;
    }
    const staged: StagedVideoFile[] = files.map((f, idx) => ({
      id: `${Date.now()}-${idx}-${f.file.name}`,
      file: f.file,
      relativePath: f.relativePath,
    }));
    onSetStagedBatch(folderName, staged);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const result = await extractVideoFilesFromDataTransfer(e.dataTransfer);
    ingestResults(result.folderName, result.files);
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const result = extractVideoFilesFromInput(e.target.files);
    ingestResults(result.folderName, result.files);
    e.target.value = '';
  };

  const activeModeObj = MODE_OPTIONS.find((m) => m.id === activeMode) || MODE_OPTIONS[0];

  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-8 flex flex-col gap-8">
      {/* Hidden native pickers */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        onChange={handleFolderInputChange}
        className="hidden"
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept="video/*,.mp4,.mov,.mkv,.webm,.m4v"
        onChange={handleFolderInputChange}
        className="hidden"
      />

      {/* Page Header */}
      <section aria-labelledby="dropzone-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="inline-flex items-center gap-1.5 text-light-primary">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              drive_folder_upload
            </span>
            <span className="font-label text-label-sm uppercase tracking-wider">New Batch Upload</span>
          </div>
          <h1 id="dropzone-heading" className="font-headline text-headline-lg text-light-on-surface">
            Drop a video folder to start
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-prose">
            Select a folder of MP4, MOV, or MKV files. AutoTube generates titles, descriptions, tags, playlists, and upload intervals, then publishes to{' '}
            <span className="font-label text-label-lg text-light-on-surface">
              {channel?.title || 'your YouTube channel'}
            </span>
            .
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              tune
            </span>
            <span>{hasCustomOverrides ? 'Custom rules active' : '100% AI Autopilot'}</span>
          </button>
        </div>
      </section>

      {dropError && (
        <div
          role="alert"
          className="px-5 py-3.5 rounded-md bg-light-error-container text-light-on-error-container font-body text-body-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              error
            </span>
            <span>{dropError}</span>
          </div>
          <button
            type="button"
            onClick={() => setDropError(null)}
            className="font-label text-label-sm underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact Analysis Depth & Token Saver Bar */}
      <section
        aria-label="AI analysis depth and token saver"
        className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 md:p-5 flex flex-col gap-3"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
              eco
            </span>
            <span className="font-label text-label-lg text-light-on-surface">
              AI Analysis Depth
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              — {activeModeObj.shortHint}
            </span>
          </div>

          <span className="font-mono text-mono-sm text-light-on-surface-variant">
            {!aiConfigured
              ? 'No AI key needed • Zero-AI Template mode active'
              : `${rules.enableLocalCache ? 'Local cache on' : 'Cache off'} • Batched prompts`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Select analysis depth">
          {MODE_OPTIONS.map((opt) => {
            const isSelected = activeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectMode(opt.id)}
                className={
                  isSelected
                    ? 'px-3.5 py-2 rounded-full bg-accent text-on-accent font-label text-label-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer'
                    : 'px-3.5 py-2 rounded-full bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0 cursor-pointer'
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Global Intro / Outro Batch Trim Row */}
        <div className="pt-3 border-t border-light-outline-variant flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                content_cut
              </span>
              <span className="font-label text-label-lg text-light-on-surface whitespace-nowrap">
                Intro / Outro Trim
              </span>
            </div>

            {/* Start trim */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="batch-trim-start" className="font-label text-label-sm text-light-on-surface-variant whitespace-nowrap">
                Start
              </label>
              <input
                id="batch-trim-start"
                type="number"
                min={0}
                max={300}
                step={0.5}
                value={rules.trimStartSeconds}
                onChange={(e) =>
                  onUpdateRules({ trimStartSeconds: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-16 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary"
              />
              <span className="font-mono text-mono-sm text-light-on-surface-variant">s</span>
              {[0, 3, 5].map((sec) => (
                <button
                  key={`start-${sec}`}
                  type="button"
                  onClick={() => onUpdateRules({ trimStartSeconds: sec })}
                  className={
                    rules.trimStartSeconds === sec
                      ? 'px-2 py-0.5 rounded bg-accent text-on-accent font-mono text-mono-sm cursor-pointer'
                      : 'px-2 py-0.5 rounded bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container font-mono text-mono-sm cursor-pointer'
                  }
                >
                  {sec}s
                </button>
              ))}
            </div>

            {/* End trim */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="batch-trim-end" className="font-label text-label-sm text-light-on-surface-variant whitespace-nowrap">
                End
              </label>
              <input
                id="batch-trim-end"
                type="number"
                min={0}
                max={300}
                step={0.5}
                value={rules.trimEndSeconds}
                onChange={(e) =>
                  onUpdateRules({ trimEndSeconds: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-16 rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary"
              />
              <span className="font-mono text-mono-sm text-light-on-surface-variant">s</span>
              {[0, 3, 5].map((sec) => (
                <button
                  key={`end-${sec}`}
                  type="button"
                  onClick={() => onUpdateRules({ trimEndSeconds: sec })}
                  className={
                    rules.trimEndSeconds === sec
                      ? 'px-2 py-0.5 rounded bg-accent text-on-accent font-mono text-mono-sm cursor-pointer'
                      : 'px-2 py-0.5 rounded bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container font-mono text-mono-sm cursor-pointer'
                  }
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Trim cut mode"
              value={rules.trimMode}
              onChange={(e) => onUpdateRules({ trimMode: e.target.value as TrimMode })}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1 font-label text-label-sm text-light-on-surface focus:outline-none focus:border-light-primary"
            >
              <option value="fast">Fast Cut (Lossless)</option>
              <option value="exact">Exact Cut (Frame-accurate)</option>
            </select>
            <span className="font-mono text-mono-sm text-light-on-surface-variant whitespace-nowrap">
              {rules.trimStartSeconds > 0 || rules.trimEndSeconds > 0
                ? 'Active · 0 AI tokens'
                : 'Off · 0 AI tokens'}
            </span>
          </div>
        </div>
      </section>

      {/* Empty Folder Dropzone */}
      {stagedFiles.length === 0 ? (
        <section className="flex flex-col gap-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={handleDrop}
            className={`bg-light-surface-container-lowest border-2 border-dashed rounded-md p-10 md:p-12 flex flex-col items-center justify-center text-center gap-6 shadow-sm transition-colors ${
              isDragging
                ? 'border-light-primary bg-light-surface-variant/30'
                : 'border-light-outline'
            }`}
          >
            <div className="w-16 h-16 rounded-full bg-light-surface-variant text-light-primary inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[32px]" aria-hidden="true">
                {isDragging ? 'file_download' : 'folder_zip'}
              </span>
            </div>

            <div className="flex flex-col gap-1.5 max-w-md">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                {isDragging ? 'Release to inspect video folder' : 'Drag & drop your video folder here'}
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
                Supports bulk MP4, MOV, MKV, and WebM exports up to 50 files per batch. Re-dropped files automatically reuse cached metadata with zero AI tokens.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  folder_open
                </span>
                <span>Choose local folder</span>
              </button>

              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  video_library
                </span>
                <span>Select multiple videos</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-2 font-body text-body-sm text-light-on-surface-variant">
              <span>Bundled AI prompts</span>
              <span aria-hidden="true">·</span>
              <span>Auto-Eco frame skipping</span>
              <span aria-hidden="true">·</span>
              <span>Local metadata cache</span>
              <span aria-hidden="true">·</span>
              <span>Auto-playlist matching</span>
            </div>
          </div>
        </section>
      ) : (
        /* Folder Dropped & Ready for Autopilot Launch */
        <section className="flex flex-col gap-6">
          <article
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={handleDrop}
            className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6"
          >
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[22px] text-light-primary" aria-hidden="true">
                    folder_open
                  </span>
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    {stagedFolderName}
                  </h2>
                </div>
                <p className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  {stagedFiles.length} video {stagedFiles.length === 1 ? 'file' : 'files'} detected • {formatBytes(totalBytes)} total
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    swap_horiz
                  </span>
                  <span>Change folder</span>
                </button>
                <button
                  type="button"
                  onClick={onClearStaged}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-full text-light-on-surface-variant hover:text-light-error font-label text-label-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    close
                  </span>
                  <span>Clear</span>
                </button>
              </div>
            </header>

            {/* Compact Detected Files Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
              {stagedFiles.map((item) => {
                const looksShort = item.file.name.toLowerCase().includes('short');
                const framesPlanned = rules.templateOnlyMode
                  ? 0
                  : resolveFrameCountForFile(item.file.name, rules.analysisDepth);
                const fileModeTag = rules.templateOnlyMode
                  ? 'Template'
                  : framesPlanned === 0
                  ? '0 frames'
                  : framesPlanned === 1
                  ? '1 frame'
                  : '4 frames';

                return (
                  <div
                    key={item.id}
                    className="bg-light-surface-container-low border border-light-outline-variant rounded p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0" aria-hidden="true">
                        {looksShort ? 'smartphone' : 'movie'}
                      </span>
                      <span
                        className="font-mono text-mono-sm text-light-on-surface truncate"
                        title={item.relativePath}
                      >
                        {item.file.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                        {fileModeTag} · {formatBytes(item.file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveStagedFile(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="text-light-on-surface-variant hover:text-light-error transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          close
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Token-Saver Plan + Launch Footer */}
            <footer className="pt-4 border-t border-light-outline-variant flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-success font-label text-label-sm">
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      eco
                    </span>
                    <span>{activeModeObj.label}</span>
                  </span>
                  {batchPlanSummary && (
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      {batchPlanSummary.summaryText}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onLaunchBatch(false)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    fact_check
                  </span>
                  <span>Analyze &amp; review first</span>
                </button>

                <button
                  type="button"
                  onClick={() => onLaunchBatch(true)}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    rocket_launch
                  </span>
                  <span>
                    Start auto-upload ({stagedFiles.length} {stagedFiles.length === 1 ? 'video' : 'videos'})
                  </span>
                </button>
              </div>
            </footer>
          </article>
        </section>
      )}
    </main>
  );
}
