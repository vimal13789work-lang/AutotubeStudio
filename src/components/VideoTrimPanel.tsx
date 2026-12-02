import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrimMode } from '../types/autotube';
import { clampTrimValues, formatDuration } from '../utils/videoAnalyzer';

interface VideoTrimPanelProps {
  file: File;
  durationSeconds: number;
  trimStartSeconds: number;
  trimEndSeconds: number;
  trimMode: TrimMode;
  trimNote?: string;
  disabled?: boolean;
  onChangeTrim: (next: {
    trimStartSeconds: number;
    trimEndSeconds: number;
    trimMode: TrimMode;
    trimNote?: string;
  }) => void;
  onDetectTrimWithAI: () => Promise<{
    trimStartSeconds: number;
    trimEndSeconds: number;
    reason: string;
  }>;
}

export function VideoTrimPanel({
  file,
  durationSeconds,
  trimStartSeconds,
  trimEndSeconds,
  trimMode,
  trimNote,
  disabled = false,
  onChangeTrim,
  onDetectTrimWithAI,
}: VideoTrimPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopAtRef = useRef<number | null>(null);

  const [videoUrl, setVideoUrl] = useState<string>('');
  const [measuredDuration, setMeasuredDuration] = useState<number>(durationSeconds);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(
    trimStartSeconds > 0 || trimEndSeconds > 0
  );

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    setMeasuredDuration(durationSeconds);
    setDetectError(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file, durationSeconds]);

  const effectiveTotal = measuredDuration > 0 ? measuredDuration : durationSeconds;

  const bounds = useMemo(
    () => clampTrimValues(effectiveTotal, trimStartSeconds, trimEndSeconds),
    [effectiveTotal, trimStartSeconds, trimEndSeconds]
  );

  const hasTrim = bounds.trimStart > 0 || bounds.trimEnd > 0;
  const effectiveEnd = Math.max(0, effectiveTotal - bounds.trimEnd);

  const startPct = effectiveTotal > 0 ? Math.min(100, (bounds.trimStart / effectiveTotal) * 100) : 0;
  const endPct = effectiveTotal > 0 ? Math.min(100 - startPct, (bounds.trimEnd / effectiveTotal) * 100) : 0;

  const updateSafeTrim = (nextStart: number, nextEnd: number, nextMode = trimMode, nextNote = trimNote) => {
    const clamped = clampTrimValues(effectiveTotal, nextStart, nextEnd);
    onChangeTrim({
      trimStartSeconds: clamped.trimStart,
      trimEndSeconds: clamped.trimEnd,
      trimMode: nextMode,
      trimNote: nextNote,
    });
  };

  const handlePreviewStart = () => {
    const video = videoRef.current;
    if (!video) return;
    const startSec = bounds.trimStart;
    stopAtRef.current = Math.min(effectiveEnd || effectiveTotal, startSec + 3.5);
    video.currentTime = startSec;
    void video.play().catch(() => {});
  };

  const handlePreviewLast3s = () => {
    const video = videoRef.current;
    if (!video || effectiveTotal <= 0) return;
    const stopSec = Math.max(bounds.trimStart + 0.5, effectiveEnd);
    const playFrom = Math.max(bounds.trimStart, stopSec - 3);
    stopAtRef.current = stopSec;
    video.currentTime = playFrom;
    void video.play().catch(() => {});
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || stopAtRef.current === null) return;
    if (video.currentTime >= stopAtRef.current) {
      video.pause();
      stopAtRef.current = null;
    }
  };

  const handleRunDetect = async () => {
    setDetectError(null);
    setIsDetecting(true);
    try {
      const result = await onDetectTrimWithAI();
      setIsExpanded(true);
      updateSafeTrim(result.trimStartSeconds, result.trimEndSeconds, trimMode, result.reason);
    } catch (err: unknown) {
      setDetectError(err instanceof Error ? err.message : 'Could not detect intro/outro frames.');
    } finally {
      setIsDetecting(false);
    }
  };

  return (
    <section
      aria-label="Intro and outro video trimming"
      className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-4 flex flex-col gap-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-left cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
            content_cut
          </span>
          <span className="font-label text-label-lg text-light-on-surface">
            Trim intro / outro
          </span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
            {hasTrim && effectiveTotal > 0
              ? `${formatDuration(effectiveTotal)} → ${formatDuration(bounds.effectiveDuration)} (-${(bounds.trimStart + bounds.trimEnd).toFixed(1)}s)`
              : hasTrim
              ? `-${bounds.trimStart}s start, -${bounds.trimEnd}s end`
              : 'Off'}
          </span>
          <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
            {isExpanded ? 'expand_less' : 'expand_more'}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {!disabled && (
            <button
              type="button"
              disabled={isDetecting}
              onClick={handleRunDetect}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                auto_awesome
              </span>
              <span>{isDetecting ? 'Scanning edges...' : 'Detect intro/outro (AI)'}</span>
            </button>
          )}
          {hasTrim && !disabled && (
            <button
              type="button"
              onClick={() => updateSafeTrim(0, 0, trimMode, undefined)}
              className="font-label text-label-sm text-light-on-surface-variant hover:text-light-error cursor-pointer whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {trimNote && (
        <p className="font-body text-body-sm text-light-on-surface-variant">
          {trimNote}
        </p>
      )}

      {detectError && (
        <div
          role="alert"
          className="px-3 py-2 rounded bg-light-error-container text-light-on-error-container font-body text-body-sm"
        >
          {detectError}
        </div>
      )}

      {isExpanded && (
        <div className="flex flex-col gap-4 pt-2 border-t border-light-outline-variant">
          {/* Live Local Video Preview */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-6 flex flex-col gap-2">
              <div className="aspect-video rounded overflow-hidden border border-light-outline-variant bg-black">
                {videoUrl && (
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    controls
                    playsInline
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d) && d > 0) setMeasuredDuration(d);
                    }}
                    onTimeUpdate={handleTimeUpdate}
                    className="w-full h-full object-contain"
                  />
                )}
              </div>

              {/* Visual Trim Timeline Indicator */}
              {effectiveTotal > 0 && (
                <div className="flex flex-col gap-1">
                  <div className="w-full h-2.5 rounded-full bg-light-surface-container-highest overflow-hidden flex">
                    {startPct > 0 && (
                      <div
                        className="h-full bg-light-error/70"
                        style={{ width: `${startPct}%` }}
                        title={`Trimmed intro: ${bounds.trimStart}s`}
                      />
                    )}
                    <div
                      className="h-full bg-success/80 flex-1"
                      title={`Kept video: ${formatDuration(bounds.effectiveDuration)}`}
                    />
                    {endPct > 0 && (
                      <div
                        className="h-full bg-light-error/70"
                        style={{ width: `${endPct}%` }}
                        title={`Trimmed outro: ${bounds.trimEnd}s`}
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    <span>Start: {formatDuration(bounds.trimStart)}</span>
                    <span>Kept: {formatDuration(bounds.effectiveDuration)}</span>
                    <span>End: {formatDuration(effectiveEnd)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Numeric Trim Controls + Instant Verification Buttons */}
            <div className="md:col-span-6 flex flex-col gap-3">
              {/* Trim Start */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="review-trim-start" className="font-label text-label-sm text-light-on-surface">
                    Trim from start (sec)
                  </label>
                  <button
                    type="button"
                    onClick={handlePreviewStart}
                    className="font-label text-label-sm text-light-primary hover:underline cursor-pointer"
                  >
                    Jump to new start
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSafeTrim(Math.max(0, bounds.trimStart - 1), bounds.trimEnd)}
                    className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 cursor-pointer"
                  >
                    -1s
                  </button>
                  <input
                    id="review-trim-start"
                    type="number"
                    min={0}
                    step={0.5}
                    disabled={disabled}
                    value={bounds.trimStart}
                    onChange={(e) =>
                      updateSafeTrim(Math.max(0, Number(e.target.value) || 0), bounds.trimEnd)
                    }
                    className="flex-1 rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSafeTrim(bounds.trimStart + 1, bounds.trimEnd)}
                    className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 cursor-pointer"
                  >
                    +1s
                  </button>
                </div>
              </div>

              {/* Trim End */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="review-trim-end" className="font-label text-label-sm text-light-on-surface">
                    Trim from end (sec)
                  </label>
                  <button
                    type="button"
                    onClick={handlePreviewLast3s}
                    className="font-label text-label-sm text-light-primary hover:underline cursor-pointer"
                  >
                    Preview last 3s
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSafeTrim(bounds.trimStart, Math.max(0, bounds.trimEnd - 1))}
                    className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 cursor-pointer"
                  >
                    -1s
                  </button>
                  <input
                    id="review-trim-end"
                    type="number"
                    min={0}
                    step={0.5}
                    disabled={disabled}
                    value={bounds.trimEnd}
                    onChange={(e) =>
                      updateSafeTrim(bounds.trimStart, Math.max(0, Number(e.target.value) || 0))
                    }
                    className="flex-1 rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSafeTrim(bounds.trimStart, bounds.trimEnd + 1)}
                    className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 cursor-pointer"
                  >
                    +1s
                  </button>
                </div>
              </div>

              {/* Cut Mode */}
              <div className="flex flex-col gap-1">
                <label htmlFor="review-trim-mode" className="font-label text-label-sm text-light-on-surface-variant">
                  Pre-upload cut mode
                </label>
                <select
                  id="review-trim-mode"
                  disabled={disabled}
                  value={trimMode}
                  onChange={(e) =>
                    updateSafeTrim(bounds.trimStart, bounds.trimEnd, e.target.value as TrimMode)
                  }
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary disabled:opacity-50"
                >
                  <option value="fast">Fast Cut — Lossless stream copy</option>
                  <option value="exact">Exact Cut — Frame-accurate cut</option>
                </select>
              </div>

              {disabled && (
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Video is already uploaded to YouTube; trim applies only before upload.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
