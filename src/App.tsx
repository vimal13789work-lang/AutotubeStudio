import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShellHeader } from './components/AppShellHeader';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DefaultRules } from './components/DefaultRules';
import { FolderDropzone, type StagedVideoFile } from './components/FolderDropzone';
import { GoogleSignInLanding } from './components/GoogleSignInLanding';
import { AIMetadataReview } from './components/AIMetadataReview';
import { TokensDrawerPanel } from './components/TokensPanel';
import { UploadProgressTracker } from './components/UploadProgressTracker';
import {
  analyzeVideoBatchWithAI,
  analyzeVideoWithAI,
  detectVideoTrimWithAI,
  planBatchScheduleWithAI,
  regenerateFieldWithAI,
  type AnalyzeVideoItemPayload,
} from './services/ai';
import { getAccessToken, googleSignIn, initAuth, logout } from './services/auth';
import { trimVideoFileOnServer } from './services/videoTrim';
import {
  addVideoToPlaylist,
  createPlaylist,
  fetchMyChannel,
  fetchMyPlaylists,
  updateVideoMetadata,
  uploadVideoResumable,
} from './services/youtube';
import {
  DEFAULT_RULES,
  type ActiveView,
  type BatchSummary,
  type DefaultRulesConfig,
  type RegeneratableField,
  type TokenUsageEvent,
  type TokenUsageMetrics,
  type TokenUsageStep,
  type TrimMode,
  type VideoQueueItem,
  type VideoVisibility,
  type YouTubeChannel,
  type YouTubePlaylist,
} from './types/autotube';
import {
  buildFixedIntervalSchedule,
  buildTemplateMetadata,
  getCachedVideoMetadata,
  resolveFrameCountForFile,
  setCachedVideoMetadata,
} from './utils/tokenSaver';
import {
  clearTokenLedgerStorage,
  loadTokenLedger,
  saveTokenLedger,
  summarizeTokenEvents,
  TOKEN_STEP_DEFINITIONS,
} from './utils/tokenTracker';
import {
  clampTrimValues,
  extractBoundaryFramesForTrimDetection,
  extractVideoMetadataAndFrames,
} from './utils/videoAnalyzer';

const RULES_STORAGE_KEY = 'autotube_default_rules_v1';

function loadSavedRules(): DefaultRulesConfig {
  try {
    const raw = localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return DEFAULT_RULES;
    return { ...DEFAULT_RULES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_RULES;
  }
}

interface PendingConfirm {
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [channel, setChannel] = useState<YouTubeChannel | null>(null);
  const [playlists, setPlaylists] = useState<YouTubePlaylist[]>([]);

  const [activeView, setActiveView] = useState<ActiveView>('landing');
  const [rules, setRules] = useState<DefaultRulesConfig>(() => loadSavedRules());
  const [isAiConfigured, setIsAiConfigured] = useState(true);

  // Staged local folder before batch launch
  const [stagedFolderName, setStagedFolderName] = useState('');
  const [stagedFiles, setStagedFiles] = useState<StagedVideoFile[]>([]);

  // Active upload queue
  const [batch, setBatch] = useState<BatchSummary>({
    batchId: '',
    folderName: '',
    cadenceSummary: 'AI smart cadence',
    scheduleRationale: '',
    startedAt: null,
    tokensSavedNote: '',
  });
  const [queueItems, setQueueItems] = useState<VideoQueueItem[]>([]);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isPipelineRunning, setIsPipelineRunning] = useState(false);

  // Token usage ledger & drawer panel
  const [tokenEvents, setTokenEvents] = useState<TokenUsageEvent[]>(() => loadTokenLedger());
  const [isTokensPanelOpen, setIsTokensPanelOpen] = useState(false);

  // Confirmation modal state (for explicit consent before mutating YouTube API calls)
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);

  // Refs for real-time queue orchestration and pause/stop/abort handling
  const queueRef = useRef<VideoQueueItem[]>([]);
  const playlistsRef = useRef<YouTubePlaylist[]>([]);
  const activeBatchIdRef = useRef<string>('');
  const pausedRef = useRef(false);
  const stoppedRef = useRef(false);
  const abortReasonRef = useRef<'pause' | 'stop-all' | 'stop-item' | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const pipelineAbortRef = useRef<AbortController | null>(null);

  const tokenSessionSummary = useMemo(() => summarizeTokenEvents(tokenEvents), [tokenEvents]);

  const recordTokenEvent = useCallback(
    (params: {
      step: TokenUsageStep;
      detail: string;
      model: string;
      isAiCall: boolean;
      itemsProcessed: number;
      framesSent?: number;
      usage?: TokenUsageMetrics;
      batchId?: string;
    }) => {
      const def = TOKEN_STEP_DEFINITIONS[params.step];
      const u = params.usage ?? {
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        totalTokens: 0,
      };
      const ev: TokenUsageEvent = {
        id: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        batchId: params.batchId ?? activeBatchIdRef.current ?? '',
        timestamp: Date.now(),
        step: params.step,
        label: def.title,
        detail: params.detail,
        model: params.model,
        isAiCall: params.isAiCall,
        itemsProcessed: params.itemsProcessed,
        framesSent: params.framesSent ?? 0,
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        thinkingTokens: u.thinkingTokens,
        totalTokens: u.totalTokens,
      };
      setTokenEvents((prev) => {
        const next = [ev, ...prev].slice(0, 250);
        saveTokenLedger(next);
        return next;
      });
    },
    []
  );

  const handleClearTokenHistory = useCallback(() => {
    setTokenEvents([]);
    clearTokenLedgerStorage();
  }, []);

  useEffect(() => {
    queueRef.current = queueItems;
  }, [queueItems]);

  useEffect(() => {
    playlistsRef.current = playlists;
  }, [playlists]);

  const loadChannelAndPlaylists = useCallback(async (token: string, email: string) => {
    const [ch, pls] = await Promise.all([
      fetchMyChannel(token, email),
      fetchMyPlaylists(token).catch(() => [] as YouTubePlaylist[]),
    ]);
    setChannel(ch);
    setPlaylists(pls);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setIsAuthenticated(true);
        setActiveView((prev) => (prev === 'landing' ? 'dropzone' : prev));
        void loadChannelAndPlaylists(token, user.email || '');
      },
      () => {
        setIsAuthenticated(false);
        setChannel(null);
        setPlaylists([]);
        setActiveView('landing');
      }
    );
    return unsubscribe;
  }, [loadChannelAndPlaylists]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          return { aiConfigured: false };
        }
        return (await res.json()) as { aiConfigured?: boolean };
      })
      .then((data) => {
        if (cancelled) return;
        const configured = Boolean(data?.aiConfigured);
        setIsAiConfigured(configured);
        if (!configured) {
          setRules((prev) => ({
            ...prev,
            templateOnlyMode: true,
            cadenceMode: 'fixed',
          }));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setIsAiConfigured(false);
        setRules((prev) => ({
          ...prev,
          templateOnlyMode: true,
          cadenceMode: 'fixed',
        }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { user, accessToken } = await googleSignIn();
      setIsAuthenticated(true);
      setActiveView('dropzone');
      await loadChannelAndPlaylists(accessToken, user.email || '');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setAuthError(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleDisconnect = () => {
    setConfirmState({
      title: 'Disconnect Google account?',
      description:
        'This will sign you out of AutoTube Studio and clear your active YouTube session token. Any active uploads will be stopped.',
      confirmLabel: 'Disconnect',
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        stoppedRef.current = true;
        abortReasonRef.current = 'stop-all';
        pipelineAbortRef.current?.abort();
        activeAbortRef.current?.abort();
        await logout();
        setIsAuthenticated(false);
        setChannel(null);
        setPlaylists([]);
        setQueueItems([]);
        setStagedFiles([]);
        setIsPipelineRunning(false);
        setIsPaused(false);
        setActiveView('landing');
      },
    });
  };

  const handleSaveRules = useCallback((next: DefaultRulesConfig) => {
    setRules(next);
    try {
      localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const handlePatchRules = useCallback(
    (patch: Partial<DefaultRulesConfig>) => {
      setRules((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    []
  );

  const updateItem = useCallback((id: string, patch: Partial<VideoQueueItem>) => {
    setQueueItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, ...patch } : item));
      queueRef.current = next;
      return next;
    });
  }, []);

  const uploadSingleItemToYouTube = useCallback(
    async (itemId: string) => {
      const token = getAccessToken();
      if (!token) {
        updateItem(itemId, {
          status: 'error',
          errorMessage: 'Session expired. Please sign in with Google again.',
        });
        return;
      }

      const current = queueRef.current.find((i) => i.id === itemId);
      if (!current) return;

      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        // Pre-upload automatic FFmpeg trimming when start/end trim is configured
        let fileToUpload = current.file;
        const bounds = clampTrimValues(
          current.durationSeconds,
          current.trimStartSeconds,
          current.trimEndSeconds
        );
        if (bounds.trimStart > 0 || bounds.trimEnd > 0) {
          updateItem(itemId, {
            status: 'trimming',
            uploadProgress: 0,
            bytesUploaded: 0,
            uploadSpeedBps: 0,
            errorMessage: undefined,
          });
          const trimmed = await trimVideoFileOnServer({
            file: current.file,
            trimStartSeconds: bounds.trimStart,
            trimEndSeconds: bounds.trimEnd,
            trimMode: current.trimMode,
            durationSeconds: current.durationSeconds,
            signal: controller.signal,
          });
          fileToUpload = trimmed.file;
          recordTokenEvent({
            step: 'ffmpeg_trim',
            detail: `${current.filename} (-${bounds.trimStart}s / -${bounds.trimEnd}s, ${current.trimMode})`,
            model: 'ffmpeg',
            isAiCall: false,
            itemsProcessed: 1,
          });
        }

        updateItem(itemId, {
          status: 'uploading',
          uploadProgress: 0,
          bytesUploaded: 0,
          uploadSpeedBps: 0,
          errorMessage: undefined,
        });

        const result = await uploadVideoResumable(
          token,
          fileToUpload,
          {
            title: current.title || current.filename,
            description: current.description,
            tags: current.tags,
            categoryId: current.categoryId,
            visibility: current.visibility,
            publishAtIso: current.publishAtIso,
            madeForKids: current.madeForKids,
          },
          (loaded, total, speedBps) => {
            const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;
            updateItem(itemId, {
              uploadProgress: pct,
              bytesUploaded: loaded,
              uploadSpeedBps: speedBps,
            });
          },
          controller.signal
        );

        // Assign to matching or newly-created YouTube playlist
        let resolvedPlaylistId = current.playlistId;
        if (current.playlistName) {
          const existing = playlistsRef.current.find(
            (p) => p.title.toLowerCase() === current.playlistName.toLowerCase()
          );
          if (existing) {
            resolvedPlaylistId = existing.id;
          } else if (current.isNewPlaylist || rules.fallbackPlaylist === 'ai-create') {
            try {
              const created = await createPlaylist(token, current.playlistName);
              resolvedPlaylistId = created.id;
              setPlaylists((prev) => {
                const updated = [...prev, created];
                playlistsRef.current = updated;
                return updated;
              });
            } catch (plErr) {
              console.warn('Could not create playlist:', plErr);
            }
          }

          if (resolvedPlaylistId) {
            try {
              await addVideoToPlaylist(token, resolvedPlaylistId, result.videoId);
            } catch (addErr) {
              console.warn('Could not attach video to playlist:', addErr);
            }
          }
        }

        const finalStatus = current.visibility === 'scheduled' ? 'scheduled' : 'published';
        updateItem(itemId, {
          status: finalStatus,
          uploadProgress: 100,
          bytesUploaded: current.fileSizeBytes,
          uploadSpeedBps: 0,
          playlistId: resolvedPlaylistId,
          youtubeVideoId: result.videoId,
          youtubeUrl: result.url,
          approved: true,
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          const reason = abortReasonRef.current;
          if (reason === 'stop-all' || reason === 'stop-item' || stoppedRef.current) {
            updateItem(itemId, {
              status: 'stopped',
              uploadProgress: 0,
              bytesUploaded: 0,
              uploadSpeedBps: 0,
              errorMessage: 'Upload stopped by user',
            });
          } else {
            updateItem(itemId, {
              status: 'ready',
              uploadSpeedBps: 0,
            });
          }
          if (reason === 'stop-item') {
            abortReasonRef.current = null;
          }
          return;
        }
        const message = err instanceof Error ? err.message : 'Failed to upload video to YouTube.';
        updateItem(itemId, {
          status: 'error',
          uploadSpeedBps: 0,
          errorMessage: message,
        });
      } finally {
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
      }
    },
    [recordTokenEvent, rules.fallbackPlaylist, updateItem]
  );

  const runUploadLoop = useCallback(async () => {
    setIsPipelineRunning(true);
    pausedRef.current = false;
    stoppedRef.current = false;
    abortReasonRef.current = null;
    setIsPaused(false);

    try {
      while (!pausedRef.current && !stoppedRef.current) {
        const nextReady = queueRef.current.find((i) => i.status === 'ready');
        if (!nextReady) break;
        await uploadSingleItemToYouTube(nextReady.id);
      }
    } finally {
      setIsPipelineRunning(false);
    }
  }, [uploadSingleItemToYouTube]);

  const executeBatchPipeline = useCallback(
    async (folderName: string, files: StagedVideoFile[], autoUpload: boolean) => {
      const batchId = `batch-${Date.now()}`;
      activeBatchIdRef.current = batchId;

      setIsPipelineRunning(true);
      pausedRef.current = false;
      stoppedRef.current = false;
      abortReasonRef.current = null;
      setIsPaused(false);

      const pipelineController = new AbortController();
      pipelineAbortRef.current = pipelineController;

      const hasCustomDefaults = Boolean(
        rules.titlePrefix.trim() || rules.descriptionFooter.trim() || rules.alwaysIncludeTags.trim()
      );

      const initialItems: VideoQueueItem[] = files.map((f) => ({
        id: f.id,
        file: f.file,
        filename: f.file.name,
        relativePath: f.relativePath,
        fileSizeBytes: f.file.size,
        durationSeconds: 0,
        width: 0,
        height: 0,
        isShort: false,
        framesBase64: [],
        trimStartSeconds: rules.trimStartSeconds || 0,
        trimEndSeconds: rules.trimEndSeconds || 0,
        trimMode: rules.trimMode || 'fast',
        title: f.file.name.replace(/\.[^.]+$/, ''),
        description: '',
        tags: [],
        playlistName: '',
        isNewPlaylist: false,
        categoryId: '22',
        madeForKids: false,
        visibility: rules.defaultVisibility,
        publishAtIso: '',
        displaySlot: '',
        contentTopic: '',
        analysisBadge: '',
        summaryLine: '',
        metadataSource: rules.templateOnlyMode
          ? 'template'
          : hasCustomDefaults
          ? 'default+ai'
          : 'ai',
        approved: autoUpload,
        status: 'pending',
        uploadProgress: 0,
        bytesUploaded: 0,
        uploadSpeedBps: 0,
      }));

      queueRef.current = initialItems;
      setQueueItems(initialItems);
      setSelectedReviewId(initialItems[0]?.id || null);
      setBatch({
        batchId,
        folderName,
        cadenceSummary:
          rules.cadenceMode === 'fixed' || rules.templateOnlyMode
            ? `${rules.fixedIntervalHours}h fixed (0 AI)`
            : 'AI smart cadence',
        scheduleRationale: rules.templateOnlyMode
          ? 'Applying local series templates with zero AI calls...'
          : 'Preparing smart eco extraction, local cache check, and bundled AI analysis...',
        startedAt: Date.now(),
        tokensSavedNote: '',
      });

      setStagedFiles([]);
      setStagedFolderName('');
      setActiveView('tracker');

      let cacheHits = 0;
      let templateHits = 0;
      let aiBatchCalls = 0;
      let totalFramesSent = 0;

      // Step 1: Resolve template-only items, local cache hits, and extract required frames for uncached AI items
      const uncachedForAI: AnalyzeVideoItemPayload[] = [];

      for (let i = 0; i < initialItems.length; i++) {
        const item = initialItems[i];
        if (pausedRef.current || stoppedRef.current) break;

        // 1A: Template-Only Mode (0 AI tokens)
        if (rules.templateOnlyMode) {
          updateItem(item.id, { status: 'extracting' });
          const extracted = await extractVideoMetadataAndFrames(
            item.file,
            0,
            rules.trimStartSeconds,
            rules.trimEndSeconds
          );
          const tpl = buildTemplateMetadata({
            filename: item.filename,
            folderName,
            index: i,
            isShort: extracted.isShort,
            rules,
            existingPlaylists: playlistsRef.current,
          });
          const matchedPlaylist = playlistsRef.current.find(
            (p) => p.title.toLowerCase() === tpl.playlistName.toLowerCase()
          );
          updateItem(item.id, {
            durationSeconds: extracted.durationSeconds,
            width: extracted.width,
            height: extracted.height,
            isShort: extracted.isShort,
            framesBase64: [],
            title: tpl.title,
            description: tpl.description,
            tags: tpl.tags,
            playlistName: tpl.playlistName,
            playlistId: matchedPlaylist?.id,
            isNewPlaylist: matchedPlaylist ? false : tpl.isNewPlaylist,
            categoryId: tpl.categoryId,
            madeForKids: tpl.madeForKids,
            contentTopic: tpl.contentTopic,
            analysisBadge: tpl.analysisBadge,
            summaryLine: tpl.summaryLine,
            metadataSource: 'template',
            status: 'ready',
          });
          templateHits++;
          continue;
        }

        // 1B: Smart Local Cache Lookup (0 AI tokens)
        if (rules.enableLocalCache) {
          const cached = getCachedVideoMetadata(item.filename, item.fileSizeBytes, rules);
          if (cached) {
            updateItem(item.id, { status: 'extracting' });
            const extracted = await extractVideoMetadataAndFrames(
              item.file,
              0,
              rules.trimStartSeconds,
              rules.trimEndSeconds
            );
            const matchedPlaylist = playlistsRef.current.find(
              (p) => p.title.toLowerCase() === cached.playlistName.toLowerCase()
            );
            updateItem(item.id, {
              durationSeconds: extracted.durationSeconds,
              width: extracted.width,
              height: extracted.height,
              isShort: extracted.isShort,
              framesBase64: [],
              title: cached.title,
              description: cached.description,
              tags: cached.tags,
              playlistName: cached.playlistName,
              playlistId: matchedPlaylist?.id,
              isNewPlaylist: matchedPlaylist ? false : cached.isNewPlaylist,
              categoryId: cached.categoryId,
              madeForKids: cached.madeForKids,
              contentTopic: cached.contentTopic,
              analysisBadge: 'Reused from local cache (0 tokens)',
              summaryLine: 'Loaded from local cache — zero AI tokens spent',
              metadataSource: 'cached',
              status: 'ready',
            });
            cacheHits++;
            continue;
          }
        }

        // 1C: Extract frames strictly inside non-trimmed bounds according to AnalysisDepth / Smart Auto-Eco
        updateItem(item.id, { status: 'extracting' });
        const maxFrames = resolveFrameCountForFile(item.filename, rules.analysisDepth);
        const extracted = await extractVideoMetadataAndFrames(
          item.file,
          maxFrames,
          rules.trimStartSeconds,
          rules.trimEndSeconds
        );
        const safeBounds = clampTrimValues(
          extracted.durationSeconds,
          rules.trimStartSeconds,
          rules.trimEndSeconds
        );
        totalFramesSent += extracted.framesBase64.length;

        updateItem(item.id, {
          durationSeconds: extracted.durationSeconds,
          width: extracted.width,
          height: extracted.height,
          isShort: extracted.isShort,
          framesBase64: extracted.framesBase64,
          trimStartSeconds: safeBounds.trimStart,
          trimEndSeconds: safeBounds.trimEnd,
          status: 'analyzing',
        });

        uncachedForAI.push({
          id: item.id,
          filename: item.filename,
          durationSeconds: safeBounds.effectiveDuration || extracted.durationSeconds,
          width: extracted.width,
          height: extracted.height,
          fileSizeBytes: item.fileSizeBytes,
          isShort: extracted.isShort,
          framesBase64: extracted.framesBase64,
        });
      }

      // Record local zero-AI template & cache hits in token ledger
      if (templateHits > 0) {
        recordTokenEvent({
          batchId,
          step: 'template_metadata',
          detail: `${templateHits} ${templateHits === 1 ? 'video' : 'videos'} formatted with local series template`,
          model: 'local',
          isAiCall: false,
          itemsProcessed: templateHits,
        });
      }
      if (cacheHits > 0) {
        recordTokenEvent({
          batchId,
          step: 'cache_reuse',
          detail: `${cacheHits} ${cacheHits === 1 ? 'video' : 'videos'} reused from local metadata cache`,
          model: 'local',
          isAiCall: false,
          itemsProcessed: cacheHits,
        });
      }

      // Step 2: Bundled Multi-Video AI Prompting (send up to 8 videos in one call to eliminate repeated prompt overhead)
      if (uncachedForAI.length > 0 && !pausedRef.current && !stoppedRef.current) {
        const chunkSize = rules.analysisDepth === 'deep' ? 3 : 8;
        for (let start = 0; start < uncachedForAI.length; start += chunkSize) {
          if (pausedRef.current || stoppedRef.current) break;
          const chunk = uncachedForAI.slice(start, start + chunkSize);
          const chunkFrames = chunk.reduce((sum, v) => sum + v.framesBase64.length, 0);
          aiBatchCalls++;

          try {
            const batchResponse = await analyzeVideoBatchWithAI(
              {
                folderName,
                videos: chunk,
                existingPlaylists: playlistsRef.current,
                defaultRules: rules,
              },
              pipelineController.signal
            );

            recordTokenEvent({
              batchId,
              step: 'batch_metadata',
              detail: `${folderName} • ${chunk.length} ${chunk.length === 1 ? 'video' : 'videos'} (${chunkFrames} ${chunkFrames === 1 ? 'frame' : 'frames'})`,
              model: batchResponse.model,
              isAiCall: true,
              itemsProcessed: chunk.length,
              framesSent: chunkFrames,
              usage: batchResponse.usage,
            });

            if (stoppedRef.current) break;

            const results = batchResponse.items;
            const resultById = new Map(results.map((r) => [r.id || '', r]));

            chunk.forEach((payloadItem, idx) => {
              const aiMeta = resultById.get(payloadItem.id) || results[idx];
              if (!aiMeta) {
                updateItem(payloadItem.id, {
                  status: 'error',
                  errorMessage: 'AI batch response omitted this video.',
                });
                return;
              }

              const matchedPlaylist = playlistsRef.current.find(
                (p) => p.title.toLowerCase() === aiMeta.playlistName.toLowerCase()
              );

              if (rules.enableLocalCache) {
                setCachedVideoMetadata(payloadItem.filename, payloadItem.fileSizeBytes, rules, {
                  title: aiMeta.title,
                  description: aiMeta.description,
                  tags: aiMeta.tags,
                  playlistName: aiMeta.playlistName,
                  isNewPlaylist: matchedPlaylist ? false : aiMeta.isNewPlaylist,
                  categoryId: aiMeta.categoryId,
                  madeForKids: aiMeta.madeForKids,
                  contentTopic: aiMeta.contentTopic,
                  analysisBadge: aiMeta.analysisBadge,
                  summaryLine: aiMeta.summaryLine,
                });
              }

              updateItem(payloadItem.id, {
                title: aiMeta.title,
                description: aiMeta.description,
                tags: aiMeta.tags,
                playlistName: aiMeta.playlistName,
                playlistId: matchedPlaylist?.id,
                isNewPlaylist: matchedPlaylist ? false : aiMeta.isNewPlaylist,
                categoryId: aiMeta.categoryId,
                madeForKids: aiMeta.madeForKids,
                contentTopic: aiMeta.contentTopic,
                analysisBadge: aiMeta.analysisBadge,
                summaryLine: aiMeta.summaryLine,
                status: 'ready',
              });
            });
          } catch (err: unknown) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              chunk.forEach((payloadItem) => {
                updateItem(payloadItem.id, {
                  status: 'stopped',
                  errorMessage: 'Upload stopped by user',
                });
              });
              break;
            }
            const message = err instanceof Error ? err.message : 'Batch AI analysis failed.';
            chunk.forEach((payloadItem) => {
              updateItem(payloadItem.id, {
                status: 'error',
                errorMessage: message,
              });
            });
          }
        }
      }

      if (stoppedRef.current) {
        if (pipelineAbortRef.current === pipelineController) {
          pipelineAbortRef.current = null;
        }
        setIsPipelineRunning(false);
        return;
      }

      // Build clear factual token-savings summary note
      const noteParts: string[] = [];
      if (templateHits > 0) noteParts.push(`${templateHits} via template (0 AI)`);
      if (cacheHits > 0) noteParts.push(`${cacheHits} from cache (0 AI)`);
      if (aiBatchCalls > 0) {
        noteParts.push(
          `${aiBatchCalls} bundled AI ${aiBatchCalls === 1 ? 'call' : 'calls'} (${totalFramesSent} ${totalFramesSent === 1 ? 'frame' : 'frames'} total)`
        );
      }
      if (rules.cadenceMode === 'fixed') {
        noteParts.push('Fixed schedule (0 AI)');
      }

      setBatch((prev) => ({
        ...prev,
        tokensSavedNote: noteParts.join(' • '),
      }));

      // Step 3: Schedule planning — ZERO AI calls when cadenceMode === 'fixed' or templateOnlyMode is active
      const analyzedVideos = queueRef.current.filter((v) => v.status === 'ready');
      if (analyzedVideos.length > 0 && !stoppedRef.current) {
        if (rules.cadenceMode === 'fixed' || rules.templateOnlyMode || !isAiConfigured) {
          const schedule = buildFixedIntervalSchedule({
            videoIds: analyzedVideos.map((v) => v.id),
            fixedIntervalHours: rules.fixedIntervalHours,
          });
          recordTokenEvent({
            batchId,
            step: 'fixed_schedule',
            detail: `${analyzedVideos.length} ${analyzedVideos.length === 1 ? 'video' : 'videos'} spaced every ${rules.fixedIntervalHours}h`,
            model: 'local',
            isAiCall: false,
            itemsProcessed: analyzedVideos.length,
          });
          setBatch((prev) => ({
            ...prev,
            cadenceSummary: schedule.cadenceSummary,
            scheduleRationale: schedule.rationale,
          }));
          const slotById = new Map(schedule.slots.map((s) => [s.id, s]));
          setQueueItems((prev) => {
            const updated = prev.map((v) => {
              const slot = slotById.get(v.id);
              if (!slot) return v;
              return {
                ...v,
                publishAtIso: slot.publishAtIso,
                displaySlot: slot.displaySlot,
              };
            });
            queueRef.current = updated;
            return updated;
          });
        } else {
          try {
            const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            const schedule = await planBatchScheduleWithAI(
              {
                videos: analyzedVideos.map((v) => ({
                  id: v.id,
                  filename: v.filename,
                  title: v.title,
                  durationSeconds: v.durationSeconds,
                  isShort: v.isShort,
                  contentTopic: v.contentTopic,
                  playlistName: v.playlistName,
                })),
                cadenceMode: 'ai',
                fixedIntervalHours: rules.fixedIntervalHours,
                defaultVisibility: rules.defaultVisibility,
                timezone,
                nowIso: new Date().toISOString(),
              },
              pipelineController.signal
            );

            recordTokenEvent({
              batchId,
              step: 'schedule_planning',
              detail: `${analyzedVideos.length} ${analyzedVideos.length === 1 ? 'video' : 'videos'} • ${schedule.cadenceSummary}`,
              model: schedule.model,
              isAiCall: true,
              itemsProcessed: analyzedVideos.length,
              usage: schedule.usage,
            });

            if (stoppedRef.current) {
              setIsPipelineRunning(false);
              return;
            }

            setBatch((prev) => ({
              ...prev,
              cadenceSummary: schedule.cadenceSummary,
              scheduleRationale: schedule.rationale,
            }));

            const slotById = new Map(schedule.slots.map((s) => [s.id, s]));
            setQueueItems((prev) => {
              const updated = prev.map((v) => {
                const slot = slotById.get(v.id);
                if (!slot) return v;
                return {
                  ...v,
                  publishAtIso: slot.publishAtIso,
                  displaySlot: slot.displaySlot,
                };
              });
              updated.sort((a, b) => {
                const oa = slotById.get(a.id)?.orderIndex ?? 999;
                const ob = slotById.get(b.id)?.orderIndex ?? 999;
                return oa - ob;
              });
              queueRef.current = updated;
              return updated;
            });
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              setIsPipelineRunning(false);
              return;
            }
            console.error('Schedule planning error:', err);
            const fallback = buildFixedIntervalSchedule({
              videoIds: analyzedVideos.map((v) => v.id),
              fixedIntervalHours: rules.fixedIntervalHours,
            });
            const slotById = new Map(fallback.slots.map((s) => [s.id, s]));
            analyzedVideos.forEach((v) => {
              const s = slotById.get(v.id);
              if (s) {
                updateItem(v.id, {
                  publishAtIso: s.publishAtIso,
                  displaySlot: s.displaySlot,
                });
              }
            });
          }
        }
      }

      if (pipelineAbortRef.current === pipelineController) {
        pipelineAbortRef.current = null;
      }

      if (stoppedRef.current) {
        setIsPipelineRunning(false);
        return;
      }

      // Step 4: If user chose immediate auto-upload, begin sequential YouTube resumable uploads
      if (autoUpload) {
        await runUploadLoop();
      } else {
        setIsPipelineRunning(false);
        setActiveView('review');
      }
    },
    [isAiConfigured, recordTokenEvent, rules, runUploadLoop, updateItem]
  );

  const handleRequestLaunchBatch = (autoUpload: boolean) => {
    if (stagedFiles.length === 0) return;

    if (!autoUpload) {
      void executeBatchPipeline(stagedFolderName, stagedFiles, false);
      return;
    }

    setConfirmState({
      title: `Upload ${stagedFiles.length} ${stagedFiles.length === 1 ? 'video' : 'videos'} to ${channel?.title || 'YouTube'}?`,
      description: rules.templateOnlyMode
        ? 'Your series template will generate titles, descriptions, and playlists locally (0 AI tokens), then upload directly to your YouTube channel.'
        : 'AutoTube will generate titles, descriptions, tags, playlists, and publish slots using your active token-saver mode, then upload directly to your YouTube channel.',
      items: stagedFiles.map((f) => f.file.name),
      confirmLabel: `Confirm & auto-upload (${stagedFiles.length})`,
      onConfirm: () => {
        const folder = stagedFolderName;
        const files = [...stagedFiles];
        setConfirmState(null);
        void executeBatchPipeline(folder, files, true);
      },
    });
  };

  const handleRequestUploadReady = () => {
    const ready = queueRef.current.filter((i) => i.status === 'ready');
    if (ready.length === 0) return;

    setConfirmState({
      title: `Upload ${ready.length} prepared ${ready.length === 1 ? 'video' : 'videos'} to YouTube?`,
      description: `Videos will be uploaded to ${channel?.title || 'your YouTube channel'} with their approved titles, descriptions, playlists, and scheduled publish slots.`,
      items: ready.map((v) => `${v.title} (${v.displaySlot || v.visibility})`),
      confirmLabel: `Confirm & upload (${ready.length})`,
      onConfirm: () => {
        setConfirmState(null);
        setActiveView('tracker');
        void runUploadLoop();
      },
    });
  };

  const handleTogglePause = () => {
    if (pausedRef.current) {
      pausedRef.current = false;
      stoppedRef.current = false;
      abortReasonRef.current = null;
      setIsPaused(false);
      void runUploadLoop();
    } else {
      pausedRef.current = true;
      abortReasonRef.current = 'pause';
      setIsPaused(true);
      activeAbortRef.current?.abort();
    }
  };

  const handleStopAllUploads = () => {
    const remainingCount = queueRef.current.filter(
      (i) => i.status !== 'scheduled' && i.status !== 'published' && i.status !== 'stopped'
    ).length;

    setConfirmState({
      title: 'Stop uploading this batch?',
      description:
        'This will immediately cancel any active upload, FFmpeg trim, or AI call and halt the remaining queue. Videos already scheduled on YouTube will stay intact, and you can resume stopped videos anytime.',
      items:
        remainingCount > 0
          ? [`${remainingCount} unfinished ${remainingCount === 1 ? 'video' : 'videos'} will be marked Stopped`]
          : undefined,
      confirmLabel: 'Stop uploading',
      destructive: true,
      onConfirm: () => {
        setConfirmState(null);
        stoppedRef.current = true;
        pausedRef.current = false;
        abortReasonRef.current = 'stop-all';
        setIsPaused(false);
        setIsPipelineRunning(false);
        pipelineAbortRef.current?.abort();
        activeAbortRef.current?.abort();
        setQueueItems((prev) => {
          const updated = prev.map((item) => {
            if (
              item.status === 'scheduled' ||
              item.status === 'published' ||
              item.status === 'error'
            ) {
              return item;
            }
            return {
              ...item,
              status: 'stopped' as const,
              uploadProgress: 0,
              bytesUploaded: 0,
              uploadSpeedBps: 0,
              errorMessage: 'Upload stopped by user',
            };
          });
          queueRef.current = updated;
          return updated;
        });
      },
    });
  };

  const handleStopSingleItem = (id: string) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return;
    if (item.status === 'uploading' || item.status === 'trimming') {
      abortReasonRef.current = 'stop-item';
      activeAbortRef.current?.abort();
    }
    updateItem(id, {
      status: 'stopped',
      uploadProgress: 0,
      bytesUploaded: 0,
      uploadSpeedBps: 0,
      errorMessage: 'Upload stopped by user',
    });
  };

  const handleResumeStoppedAll = () => {
    const stoppedList = queueRef.current.filter((i) => i.status === 'stopped');
    if (stoppedList.length === 0) return;

    setConfirmState({
      title: `Resume ${stoppedList.length} stopped ${stoppedList.length === 1 ? 'video' : 'videos'}?`,
      description: `Stopped videos will resume uploading to ${channel?.title || 'your YouTube channel'}. Any video stopped before metadata finished will be analyzed first.`,
      items: stoppedList.map((v) => v.title || v.filename),
      confirmLabel: `Resume & upload (${stoppedList.length})`,
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          stoppedRef.current = false;
          pausedRef.current = false;
          abortReasonRef.current = null;
          setIsPaused(false);
          setIsPipelineRunning(true);

          const needsMeta = stoppedList.filter((i) => !i.description && i.tags.length === 0);
          const hasMeta = stoppedList.filter((i) => Boolean(i.description || i.tags.length > 0));

          hasMeta.forEach((item) => {
            updateItem(item.id, { status: 'ready', errorMessage: undefined });
          });

          for (const item of needsMeta) {
            if (stoppedRef.current) break;
            updateItem(item.id, { status: 'analyzing', errorMessage: undefined });
            try {
              const frames =
                item.framesBase64.length > 0
                  ? item.framesBase64
                  : (
                      await extractVideoMetadataAndFrames(
                        item.file,
                        resolveFrameCountForFile(item.filename, rules.analysisDepth),
                        item.trimStartSeconds,
                        item.trimEndSeconds
                      )
                    ).framesBase64;
              const aiMeta = await analyzeVideoWithAI({
                filename: item.filename,
                folderName: batch.folderName || '/Local-Batch',
                durationSeconds: item.durationSeconds,
                width: item.width,
                height: item.height,
                fileSizeBytes: item.fileSizeBytes,
                isShort: item.isShort,
                framesBase64: frames,
                existingPlaylists: playlistsRef.current,
                defaultRules: rules,
              });
              recordTokenEvent({
                step: 'single_regenerate',
                detail: `${item.filename} (resumed analysis • ${frames.length}f)`,
                model: aiMeta.model,
                isAiCall: true,
                itemsProcessed: 1,
                framesSent: frames.length,
                usage: aiMeta.usage,
              });
              updateItem(item.id, {
                framesBase64: frames,
                title: aiMeta.title,
                description: aiMeta.description,
                tags: aiMeta.tags,
                playlistName: aiMeta.playlistName,
                isNewPlaylist: aiMeta.isNewPlaylist,
                categoryId: aiMeta.categoryId,
                madeForKids: aiMeta.madeForKids,
                analysisBadge: aiMeta.analysisBadge,
                summaryLine: aiMeta.summaryLine,
                status: 'ready',
              });
            } catch (err: unknown) {
              updateItem(item.id, {
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'Failed to analyze resumed video.',
              });
            }
          }

          if (!stoppedRef.current) {
            await runUploadLoop();
          } else {
            setIsPipelineRunning(false);
          }
        })();
      },
    });
  };

  const handleRetryItem = (id: string) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return;

    stoppedRef.current = false;
    pausedRef.current = false;
    abortReasonRef.current = null;
    setIsPaused(false);

    if (!item.description && item.tags.length === 0) {
      void (async () => {
        updateItem(id, { status: 'analyzing', errorMessage: undefined });
        try {
          const aiMeta = await analyzeVideoWithAI({
            filename: item.filename,
            folderName: batch.folderName,
            durationSeconds: item.durationSeconds,
            width: item.width,
            height: item.height,
            fileSizeBytes: item.fileSizeBytes,
            isShort: item.isShort,
            framesBase64: item.framesBase64,
            existingPlaylists: playlistsRef.current,
            defaultRules: rules,
          });
          recordTokenEvent({
            step: 'single_regenerate',
            detail: `${item.filename} (retry • ${item.framesBase64.length}f)`,
            model: aiMeta.model,
            isAiCall: true,
            itemsProcessed: 1,
            framesSent: item.framesBase64.length,
            usage: aiMeta.usage,
          });
          if (rules.enableLocalCache) {
            setCachedVideoMetadata(item.filename, item.fileSizeBytes, rules, {
              title: aiMeta.title,
              description: aiMeta.description,
              tags: aiMeta.tags,
              playlistName: aiMeta.playlistName,
              isNewPlaylist: aiMeta.isNewPlaylist,
              categoryId: aiMeta.categoryId,
              madeForKids: aiMeta.madeForKids,
              contentTopic: aiMeta.contentTopic,
              analysisBadge: aiMeta.analysisBadge,
              summaryLine: aiMeta.summaryLine,
            });
          }
          updateItem(id, {
            title: aiMeta.title,
            description: aiMeta.description,
            tags: aiMeta.tags,
            playlistName: aiMeta.playlistName,
            isNewPlaylist: aiMeta.isNewPlaylist,
            categoryId: aiMeta.categoryId,
            madeForKids: aiMeta.madeForKids,
            analysisBadge: aiMeta.analysisBadge,
            summaryLine: aiMeta.summaryLine,
            status: 'ready',
          });
          await uploadSingleItemToYouTube(id);
        } catch (err: unknown) {
          updateItem(id, {
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Retry failed.',
          });
        }
      })();
      return;
    }

    void uploadSingleItemToYouTube(id);
  };

  const handleApplyTemplateToItems = useCallback(
    (targetIds: string[]) => {
      if (targetIds.length === 0) return;
      const targetSet = new Set(targetIds);
      const targets = queueRef.current.filter((i) => targetSet.has(i.id));
      if (targets.length === 0) return;

      const schedule = buildFixedIntervalSchedule({
        videoIds: targets.map((t) => t.id),
        fixedIntervalHours: rules.fixedIntervalHours,
      });
      const slotById = new Map(schedule.slots.map((s) => [s.id, s]));

      targets.forEach((item, idx) => {
        const tpl = buildTemplateMetadata({
          filename: item.filename,
          folderName: batch.folderName || '/Local-Batch',
          index: idx,
          isShort: item.isShort,
          rules,
          existingPlaylists: playlistsRef.current,
        });
        const matchedPlaylist = playlistsRef.current.find(
          (p) => p.title.toLowerCase() === tpl.playlistName.toLowerCase()
        );
        const slot = slotById.get(item.id);

        updateItem(item.id, {
          title: tpl.title,
          description: tpl.description,
          tags: tpl.tags,
          playlistName: tpl.playlistName,
          playlistId: matchedPlaylist?.id,
          isNewPlaylist: matchedPlaylist ? false : tpl.isNewPlaylist,
          categoryId: tpl.categoryId,
          madeForKids: tpl.madeForKids,
          contentTopic: tpl.contentTopic,
          analysisBadge: tpl.analysisBadge,
          summaryLine: tpl.summaryLine,
          metadataSource: 'template',
          publishAtIso: item.publishAtIso || slot?.publishAtIso || '',
          displaySlot: item.displaySlot || slot?.displaySlot || '',
          errorMessage: undefined,
          status: 'ready',
        });
      });

      recordTokenEvent({
        step: 'template_metadata',
        detail: `${targets.length} ${targets.length === 1 ? 'video' : 'videos'} formatted with local series template`,
        model: 'local',
        isAiCall: false,
        itemsProcessed: targets.length,
      });
    },
    [batch.folderName, recordTokenEvent, rules, updateItem]
  );

  const handleSaveVideoMetadata = async (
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
  ) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return;

    const matchedPl = playlistsRef.current.find(
      (p) => p.title.toLowerCase() === updates.playlistName.toLowerCase()
    );

    const persistToCache = () => {
      if (!rules.enableLocalCache) return;
      setCachedVideoMetadata(item.filename, item.fileSizeBytes, rules, {
        title: updates.title,
        description: updates.description,
        tags: updates.tags,
        playlistName: updates.playlistName,
        isNewPlaylist: Boolean(updates.playlistName && !matchedPl),
        categoryId: item.categoryId,
        madeForKids: updates.madeForKids,
        contentTopic: item.contentTopic,
        analysisBadge: 'User-approved cache (0 tokens)',
        summaryLine: 'Saved from your reviewed metadata',
      });
    };

    if (item.youtubeVideoId) {
      await new Promise<void>((resolve, reject) => {
        setConfirmState({
          title: 'Update live YouTube video metadata?',
          description: `This will update the title, description, tags, and schedule for "${updates.title}" directly on your YouTube channel.`,
          confirmLabel: 'Confirm live update',
          onCancel: () => {
            setConfirmState(null);
            resolve();
          },
          onConfirm: async () => {
            setConfirmState(null);
            try {
              const token = getAccessToken();
              if (!token) throw new Error('Session expired. Please sign in again.');
              await updateVideoMetadata(token, item.youtubeVideoId!, {
                title: updates.title,
                description: updates.description,
                tags: updates.tags,
                categoryId: item.categoryId,
                visibility: updates.visibility,
                publishAtIso: updates.publishAtIso,
                madeForKids: updates.madeForKids,
              });
              persistToCache();
              updateItem(id, {
                ...updates,
                playlistId: matchedPl?.id,
                isNewPlaylist: Boolean(updates.playlistName && !matchedPl),
                metadataSource: 'edited',
                approved: true,
              });
              resolve();
            } catch (err) {
              reject(err);
            }
          },
        });
      });
      return;
    }

    persistToCache();
    updateItem(id, {
      ...updates,
      playlistId: matchedPl?.id,
      isNewPlaylist: Boolean(updates.playlistName && !matchedPl),
      metadataSource: 'edited',
      approved: true,
    });
  };

  const handleRegenerateVideo = async (id: string) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return;

    // Respect current analysis depth when regenerating full video (extract frames inside non-trimmed bounds)
    let frames = item.framesBase64;
    const desiredFrames = resolveFrameCountForFile(item.filename, rules.analysisDepth);
    if (desiredFrames > 0 && frames.length === 0) {
      const extracted = await extractVideoMetadataAndFrames(
        item.file,
        desiredFrames,
        item.trimStartSeconds,
        item.trimEndSeconds
      );
      frames = extracted.framesBase64;
      updateItem(id, { framesBase64: frames });
    }

    const aiMeta = await analyzeVideoWithAI({
      filename: item.filename,
      folderName: batch.folderName || '/Local-Batch',
      durationSeconds: item.durationSeconds,
      width: item.width,
      height: item.height,
      fileSizeBytes: item.fileSizeBytes,
      isShort: item.isShort,
      framesBase64: frames,
      existingPlaylists: playlistsRef.current,
      defaultRules: rules,
    });

    recordTokenEvent({
      step: 'single_regenerate',
      detail: `${item.filename} (${frames.length} ${frames.length === 1 ? 'frame' : 'frames'})`,
      model: aiMeta.model,
      isAiCall: true,
      itemsProcessed: 1,
      framesSent: frames.length,
      usage: aiMeta.usage,
    });

    const matchedPl = playlistsRef.current.find(
      (p) => p.title.toLowerCase() === aiMeta.playlistName.toLowerCase()
    );

    if (rules.enableLocalCache) {
      setCachedVideoMetadata(item.filename, item.fileSizeBytes, rules, {
        title: aiMeta.title,
        description: aiMeta.description,
        tags: aiMeta.tags,
        playlistName: aiMeta.playlistName,
        isNewPlaylist: matchedPl ? false : aiMeta.isNewPlaylist,
        categoryId: aiMeta.categoryId,
        madeForKids: aiMeta.madeForKids,
        contentTopic: aiMeta.contentTopic,
        analysisBadge: aiMeta.analysisBadge,
        summaryLine: aiMeta.summaryLine,
      });
    }

    updateItem(id, {
      title: aiMeta.title,
      description: aiMeta.description,
      tags: aiMeta.tags,
      playlistName: aiMeta.playlistName,
      playlistId: matchedPl?.id,
      isNewPlaylist: matchedPl ? false : aiMeta.isNewPlaylist,
      categoryId: aiMeta.categoryId,
      madeForKids: aiMeta.madeForKids,
      contentTopic: aiMeta.contentTopic,
      analysisBadge: aiMeta.analysisBadge,
      summaryLine: aiMeta.summaryLine,
      metadataSource: 'ai',
    });
  };

  const handleRegenerateField = async (
    id: string,
    field: RegeneratableField,
    draft: { title: string; description: string; tags: string[] }
  ) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return {};

    const result = await regenerateFieldWithAI({
      field,
      filename: item.filename,
      folderName: batch.folderName || '/Local-Batch',
      durationSeconds: item.durationSeconds,
      isShort: item.isShort,
      currentTitle: draft.title,
      currentDescription: draft.description,
      currentTags: draft.tags,
      contentTopic: item.contentTopic,
      defaultRules: rules,
    });

    recordTokenEvent({
      step: 'field_regenerate',
      detail: `${item.filename} • ${field} only (text-only)`,
      model: result.model,
      isAiCall: true,
      itemsProcessed: 1,
      framesSent: 0,
      usage: result.usage,
    });

    const nextTitle = field === 'title' && result.title ? result.title : draft.title;
    const nextDesc = field === 'description' && result.description ? result.description : draft.description;
    const nextTags = field === 'tags' && result.tags ? result.tags : draft.tags;

    updateItem(id, {
      title: nextTitle,
      description: nextDesc,
      tags: nextTags,
      analysisBadge: `Text-only ${field} refresh (0 frames)`,
    });

    if (rules.enableLocalCache) {
      setCachedVideoMetadata(item.filename, item.fileSizeBytes, rules, {
        title: nextTitle,
        description: nextDesc,
        tags: nextTags,
        playlistName: item.playlistName,
        isNewPlaylist: item.isNewPlaylist,
        categoryId: item.categoryId,
        madeForKids: item.madeForKids,
        contentTopic: item.contentTopic,
        analysisBadge: item.analysisBadge,
        summaryLine: item.summaryLine,
      });
    }

    return result;
  };

  const handleUpdateTrim = useCallback(
    (
      id: string,
      trim: {
        trimStartSeconds: number;
        trimEndSeconds: number;
        trimMode: TrimMode;
        trimNote?: string;
      }
    ) => {
      const item = queueRef.current.find((i) => i.id === id);
      if (!item) return;
      const bounds = clampTrimValues(
        item.durationSeconds,
        trim.trimStartSeconds,
        trim.trimEndSeconds
      );
      updateItem(id, {
        trimStartSeconds: bounds.trimStart,
        trimEndSeconds: bounds.trimEnd,
        trimMode: trim.trimMode,
        trimNote: trim.trimNote,
      });
    },
    [updateItem]
  );

  const handleDetectTrim = useCallback(async (id: string) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) {
      return { trimStartSeconds: 0, trimEndSeconds: 0, reason: 'Video not found.' };
    }
    const { durationSeconds, samples } = await extractBoundaryFramesForTrimDetection(item.file);
    if (samples.length === 0) {
      return {
        trimStartSeconds: 0,
        trimEndSeconds: 0,
        reason: 'Video is too short or unreadable in-browser for visual intro/outro detection.',
      };
    }
    const result = await detectVideoTrimWithAI({
      filename: item.filename,
      durationSeconds: durationSeconds || item.durationSeconds,
      samples,
    });
    recordTokenEvent({
      step: 'trim_detection',
      detail: `${item.filename} • ${samples.length} boundary frames (-${result.trimStartSeconds}s / -${result.trimEndSeconds}s)`,
      model: result.model,
      isAiCall: true,
      itemsProcessed: 1,
      framesSent: samples.length,
      usage: result.usage,
    });
    return result;
  }, [recordTokenEvent]);

  if (!isAuthenticated) {
    return (
      <GoogleSignInLanding
        onSignIn={handleGoogleSignIn}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-light-surface">
      <AppShellHeader
        activeView={activeView}
        onNavigate={setActiveView}
        channel={channel}
        queueCount={queueItems.length}
        totalTokens={tokenSessionSummary.totalTokens}
        totalAiCalls={tokenSessionSummary.totalAiCalls}
        onOpenTokensPanel={() => setIsTokensPanelOpen(true)}
      />

      {activeView === 'dropzone' && (
        <FolderDropzone
          channel={channel}
          rules={rules}
          aiConfigured={isAiConfigured}
          stagedFolderName={stagedFolderName}
          stagedFiles={stagedFiles}
          onSetStagedBatch={(folder, files) => {
            setStagedFolderName(folder);
            setStagedFiles(files);
          }}
          onRemoveStagedFile={(id) =>
            setStagedFiles((prev) => prev.filter((f) => f.id !== id))
          }
          onClearStaged={() => {
            setStagedFiles([]);
            setStagedFolderName('');
          }}
          onUpdateRules={handlePatchRules}
          onLaunchBatch={handleRequestLaunchBatch}
          onOpenRules={() => setActiveView('rules')}
        />
      )}

      {activeView === 'tracker' && (
        <UploadProgressTracker
          batch={batch}
          items={queueItems}
          rules={rules}
          tokenEvents={tokenEvents}
          isPaused={isPaused}
          isPipelineRunning={isPipelineRunning}
          onTogglePause={handleTogglePause}
          onStopAllUploads={handleStopAllUploads}
          onStopSingleItem={handleStopSingleItem}
          onResumeStoppedAll={handleResumeStoppedAll}
          onStartUploadingReady={handleRequestUploadReady}
          onRetryItem={handleRetryItem}
          onApplyTemplateToItem={(id) => handleApplyTemplateToItems([id])}
          onApplyTemplateToAllErrors={() =>
            handleApplyTemplateToItems(
              queueRef.current.filter((i) => i.status === 'error').map((i) => i.id)
            )
          }
          onInspectItem={(id) => {
            setSelectedReviewId(id);
            setActiveView('review');
          }}
          onOpenTokensPanel={() => setIsTokensPanelOpen(true)}
          onGoToDropzone={() => setActiveView('dropzone')}
          onGoToReview={() => setActiveView('review')}
        />
      )}

      {activeView === 'review' && (
        <AIMetadataReview
          batch={batch}
          items={queueItems}
          playlists={playlists}
          selectedId={selectedReviewId}
          onSelectId={setSelectedReviewId}
          onSaveVideo={handleSaveVideoMetadata}
          onRegenerateVideo={handleRegenerateVideo}
          onRegenerateField={handleRegenerateField}
          onUpdateTrim={handleUpdateTrim}
          onDetectTrim={handleDetectTrim}
          onApproveAllAndSync={() => {
            setQueueItems((prev) => prev.map((i) => ({ ...i, approved: true })));
            handleRequestUploadReady();
          }}
          onBackToTracker={() => setActiveView('tracker')}
          onGoToDropzone={() => setActiveView('dropzone')}
        />
      )}

      {activeView === 'rules' && (
        <DefaultRules
          rules={rules}
          channel={channel}
          playlists={playlists}
          onSaveRules={handleSaveRules}
          onRefreshPlaylists={async () => {
            const token = getAccessToken();
            if (!token) return;
            const pls = await fetchMyPlaylists(token);
            setPlaylists(pls);
          }}
          onDisconnect={handleDisconnect}
        />
      )}

      {/* Footer */}
      <footer className="w-full border-t border-light-outline-variant bg-light-surface-container-low mt-auto">
        <div className="max-w-[1200px] mx-auto px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <span className="font-body text-body-sm text-light-on-surface-variant">
            Connected to YouTube Data API v3 • Automatic upload &amp; playlist sync
          </span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant">
            AutoTube Studio
          </span>
        </div>
      </footer>

      <TokensDrawerPanel
        open={isTokensPanelOpen}
        onClose={() => setIsTokensPanelOpen(false)}
        events={tokenEvents}
        activeBatchId={batch.batchId}
        activeBatchName={batch.folderName}
        onClearHistory={handleClearTokenHistory}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        items={confirmState?.items}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        destructive={confirmState?.destructive}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => {
          if (confirmState?.onCancel) {
            confirmState.onCancel();
          } else {
            setConfirmState(null);
          }
        }}
      />
    </div>
  );
}
