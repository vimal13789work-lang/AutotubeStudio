import { useEffect, useState } from 'react';
import {
  DEFAULT_RULES,
  type AnalysisDepth,
  type DefaultRulesConfig,
  type TrimMode,
  type VideoVisibility,
  type YouTubeChannel,
  type YouTubePlaylist,
} from '../types/autotube';
import {
  buildTemplateMetadata,
  clearMetadataCache,
  getCacheEntryCount,
} from '../utils/tokenSaver';

interface DefaultRulesProps {
  rules: DefaultRulesConfig;
  channel: YouTubeChannel | null;
  playlists: YouTubePlaylist[];
  onSaveRules: (next: DefaultRulesConfig) => void;
  onRefreshPlaylists: () => Promise<void>;
  onDisconnect: () => void;
}

export function DefaultRules({
  rules,
  channel,
  playlists,
  onSaveRules,
  onRefreshPlaylists,
  onDisconnect,
}: DefaultRulesProps) {
  const [draft, setDraft] = useState<DefaultRulesConfig>(rules);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [isRefreshingPlaylists, setIsRefreshingPlaylists] = useState(false);
  const [cacheCount, setCacheCount] = useState<number>(() => getCacheEntryCount());

  useEffect(() => {
    setDraft(rules);
  }, [rules]);

  const templatePreview = buildTemplateMetadata({
    filename: 'episode_04_studio_setup.mp4',
    folderName: '/Podcast-Season-2',
    index: 3,
    isShort: false,
    rules: draft,
    existingPlaylists: playlists,
  });

  const handleResetToFullAI = () => {
    const reset: DefaultRulesConfig = { ...DEFAULT_RULES };
    setDraft(reset);
    onSaveRules(reset);
    setBannerMessage(
      'Reset to Smart Auto-Eco AI defaults. Blank fields are generated automatically from each video.'
    );
  };

  const handleSave = () => {
    onSaveRules(draft);
    setBannerMessage('Default rules and token-saving settings saved for future folder drops.');
  };

  const handleClearCache = () => {
    clearMetadataCache();
    setCacheCount(0);
    setBannerMessage('Local metadata cache cleared.');
  };

  const handleRefresh = async () => {
    setIsRefreshingPlaylists(true);
    try {
      await onRefreshPlaylists();
      setBannerMessage('Synced latest playlists from your YouTube channel.');
    } catch {
      setBannerMessage('Could not refresh playlists right now.');
    } finally {
      setIsRefreshingPlaylists(false);
    }
  };

  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-8 flex flex-col gap-8">
      {/* Page Header */}
      <section aria-labelledby="rules-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="inline-flex items-center gap-1.5 text-light-primary">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              tune
            </span>
            <span className="font-label text-label-sm uppercase tracking-wider">
              Autopilot Preferences
            </span>
          </div>
          <h1 id="rules-heading" className="font-headline text-headline-lg text-light-on-surface">
            Default rules &amp; token saver
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-prose">
            Configure optional title/description overrides, series templates, local metadata caching, and AI analysis depth to control token usage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={handleResetToFullAI}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              auto_awesome
            </span>
            <span>Reset to Auto-Eco</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              check
            </span>
            <span>Save default rules</span>
          </button>
        </div>
      </section>

      {/* Status Banner */}
      {bannerMessage && (
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 rounded-md bg-success-container text-on-success-container border border-light-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              check_circle
            </span>
            <span className="font-label text-label-lg">{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="font-label text-label-sm underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Main Column */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* Section 1: Token Saver & Series Templates */}
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6">
            <header className="flex items-start justify-between gap-4 pb-4 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1">
                <h2 className="font-title text-title-md text-light-on-surface">
                  AI Token Saver &amp; Series Templates
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Control how many video frames are sent to AI, reuse cached results, or use deterministic templates with zero AI calls.
                </p>
              </div>
              <span className="font-label text-label-sm text-success shrink-0">
                {draft.templateOnlyMode ? '0 AI tokens' : 'Batched prompts active'}
              </span>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="select-analysis-depth" className="font-label text-label-sm text-light-on-surface-variant">
                  Default AI analysis depth
                </label>
                <select
                  id="select-analysis-depth"
                  value={draft.analysisDepth}
                  disabled={draft.templateOnlyMode}
                  onChange={(e) => setDraft({ ...draft, analysisDepth: e.target.value as AnalysisDepth })}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary disabled:opacity-50"
                >
                  <option value="auto-eco">Smart Auto-Eco (0 frames for clear names, 1 for camera dumps)</option>
                  <option value="eco">Eco — Filename &amp; specs only (0 frames)</option>
                  <option value="balanced">Balanced — 1 midpoint frame per video</option>
                  <option value="deep">Deep — 4 keyframes per video</option>
                </select>
              </div>

              <div className="flex flex-col justify-between gap-2 p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.enableLocalCache}
                    onChange={(e) => setDraft({ ...draft, enableLocalCache: e.target.checked })}
                    className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                  />
                  <span className="flex flex-col">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Reuse local metadata cache
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {cacheCount} {cacheCount === 1 ? 'video' : 'videos'} saved locally
                    </span>
                  </span>
                </label>
                {cacheCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCache}
                    className="self-start font-label text-label-sm text-light-primary hover:underline cursor-pointer"
                  >
                    Clear cached metadata
                  </button>
                )}
              </div>
            </div>

            {/* Series Template Mode */}
            <div className="pt-4 border-t border-light-outline-variant flex flex-col gap-4">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.templateOnlyMode}
                  onChange={(e) => setDraft({ ...draft, templateOnlyMode: e.target.checked })}
                  className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-label text-label-lg text-light-on-surface">
                    Use series template without AI (0 AI tokens)
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Ideal for daily vlogs, podcasts, or gaming episodes where filenames already follow a pattern.
                  </span>
                </span>
              </label>

              <div className="grid grid-cols-1 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="title-template" className="font-label text-label-sm text-light-on-surface-variant">
                    Series title template
                  </label>
                  <input
                    id="title-template"
                    type="text"
                    value={draft.titleTemplate}
                    onChange={(e) => setDraft({ ...draft, titleTemplate: e.target.value })}
                    placeholder="{folder} — {clean_filename}"
                    className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-mono text-mono-md text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Variables: <span className="font-mono text-mono-sm text-light-on-surface">{'{folder}'}</span>,{' '}
                    <span className="font-mono text-mono-sm text-light-on-surface">{'{clean_filename}'}</span>,{' '}
                    <span className="font-mono text-mono-sm text-light-on-surface">{'{index}'}</span>,{' '}
                    <span className="font-mono text-mono-sm text-light-on-surface">{'{date}'}</span>
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="description-template" className="font-label text-label-sm text-light-on-surface-variant">
                    Series description template
                  </label>
                  <textarea
                    id="description-template"
                    rows={2}
                    value={draft.descriptionTemplate}
                    onChange={(e) => setDraft({ ...draft, descriptionTemplate: e.target.value })}
                    className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-mono text-mono-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                </div>

                <div className="rounded bg-light-surface-container-low border border-light-outline-variant px-4 py-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    Live preview (episode_04_studio_setup.mp4 in /Podcast-Season-2)
                  </span>
                  <span className="font-title text-title-md text-light-on-surface">
                    {templatePreview.title}
                  </span>
                </div>
              </div>
            </div>
          </article>

          {/* Section 2: Title & Metadata Defaults */}
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6">
            <header className="flex items-start justify-between gap-4 pb-4 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1">
                <h2 className="font-title text-title-md text-light-on-surface">
                  Title &amp; metadata defaults
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  When left empty, AI writes SEO titles, descriptions, and tags automatically.
                </p>
              </div>
              <span className="font-label text-label-sm text-success shrink-0">
                AI Fallback On
              </span>
            </header>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-title-prefix" className="font-label text-label-lg text-light-on-surface">
                  Default title prefix or override (optional)
                </label>
                <input
                  id="default-title-prefix"
                  type="text"
                  value={draft.titlePrefix}
                  onChange={(e) => setDraft({ ...draft, titlePrefix: e.target.value })}
                  placeholder="Leave blank for 100% AI-generated titles"
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Example: <span className="font-mono text-mono-sm text-light-on-surface">[Weekly Brief]</span> prepends to the AI title.
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-desc-footer" className="font-label text-label-lg text-light-on-surface">
                  Default description footer (optional)
                </label>
                <textarea
                  id="default-desc-footer"
                  rows={3}
                  value={draft.descriptionFooter}
                  onChange={(e) => setDraft({ ...draft, descriptionFooter: e.target.value })}
                  placeholder="Leave blank for AI-only description, or add channel links/disclaimers appended below AI summary..."
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-tags" className="font-label text-label-lg text-light-on-surface">
                  Always-include channel tags (optional)
                </label>
                <input
                  id="default-tags"
                  type="text"
                  value={draft.alwaysIncludeTags}
                  onChange={(e) => setDraft({ ...draft, alwaysIncludeTags: e.target.value })}
                  placeholder="Comma-separated tags merged with AI tags"
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-4 py-2.5 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>
            </div>
          </article>

          {/* Section 3: Scheduling & Upload Interval */}
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6">
            <header className="flex flex-col gap-1 pb-4 border-b border-light-outline-variant">
              <h2 className="font-title text-title-md text-light-on-surface">
                Upload time &amp; interval cadence
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Control how multiple videos from a single folder are spaced out on your YouTube schedule.
              </p>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" role="radiogroup" aria-label="Scheduling mode">
              <button
                type="button"
                aria-checked={draft.cadenceMode === 'ai'}
                onClick={() => setDraft({ ...draft, cadenceMode: 'ai' })}
                className={
                  draft.cadenceMode === 'ai'
                    ? 'text-left p-4 rounded border-2 border-light-primary bg-light-surface-container-lowest flex flex-col gap-1 transition-colors cursor-pointer'
                    : 'text-left p-4 rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-1 transition-colors hover:bg-light-surface-container cursor-pointer'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-md text-light-on-surface">AI Smart Cadence</span>
                  <span
                    className={`material-symbols-outlined text-[20px] ${
                      draft.cadenceMode === 'ai' ? 'text-light-primary' : 'text-light-on-surface-variant'
                    }`}
                    aria-hidden="true"
                  >
                    auto_awesome
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  AI picks peak audience hours and spaces batch uploads automatically.
                </p>
              </button>

              <button
                type="button"
                aria-checked={draft.cadenceMode === 'fixed'}
                onClick={() => setDraft({ ...draft, cadenceMode: 'fixed' })}
                className={
                  draft.cadenceMode === 'fixed'
                    ? 'text-left p-4 rounded border-2 border-light-primary bg-light-surface-container-lowest flex flex-col gap-1 transition-colors cursor-pointer'
                    : 'text-left p-4 rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-1 transition-colors hover:bg-light-surface-container cursor-pointer'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-md text-light-on-surface">Fixed Interval (0 AI)</span>
                  <span
                    className={`material-symbols-outlined text-[20px] ${
                      draft.cadenceMode === 'fixed' ? 'text-light-primary' : 'text-light-on-surface-variant'
                    }`}
                    aria-hidden="true"
                  >
                    schedule
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Publish every N hours locally with zero AI scheduling tokens.
                </p>
              </button>
            </div>

            {draft.cadenceMode === 'fixed' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-light-outline-variant">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="select-interval" className="font-label text-label-sm text-light-on-surface-variant">
                    Fixed upload interval
                  </label>
                  <select
                    id="select-interval"
                    value={draft.fixedIntervalHours}
                    onChange={(e) => setDraft({ ...draft, fixedIntervalHours: Number(e.target.value) })}
                    className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  >
                    <option value={1}>Every 1 hour</option>
                    <option value={2}>Every 2 hours</option>
                    <option value={4}>Every 4 hours</option>
                    <option value={6}>Every 6 hours</option>
                    <option value={24}>Once per day (24h)</option>
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-light-outline-variant">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-visibility" className="font-label text-label-sm text-light-on-surface-variant">
                  Default visibility
                </label>
                <select
                  id="default-visibility"
                  value={draft.defaultVisibility}
                  onChange={(e) => setDraft({ ...draft, defaultVisibility: e.target.value as VideoVisibility })}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                >
                  <option value="scheduled">Scheduled (Public at publish time)</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                  <option value="public">Public immediately</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-audience" className="font-label text-label-sm text-light-on-surface-variant">
                  Made for kids setting
                </label>
                <select
                  id="default-audience"
                  value={draft.madeForKids}
                  onChange={(e) => setDraft({ ...draft, madeForKids: e.target.value as 'no' | 'ai' })}
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                >
                  <option value="no">No, not made for kids (Default)</option>
                  <option value="ai">Let AI classify per video</option>
                </select>
              </div>
            </div>
          </article>
        </div>

        {/* Right Column: Playlist Routing & Account */}
        <aside className="lg:col-span-4 flex flex-col gap-6">
          {/* Playlist & Shorts Routing */}
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
            <header className="flex items-start justify-between gap-2 pb-3 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1">
                <h2 className="font-title text-title-md text-light-on-surface">
                  Playlist &amp; Shorts routing
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Automatic organization for incoming video folders.
                </p>
              </div>
              <button
                type="button"
                disabled={isRefreshingPlaylists}
                onClick={handleRefresh}
                title="Refresh channel playlists from YouTube"
                className="p-1.5 rounded-full text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  refresh
                </span>
              </button>
            </header>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoMatchPlaylists}
                onChange={(e) => setDraft({ ...draft, autoMatchPlaylists: e.target.checked })}
                className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-label text-label-lg text-light-on-surface">Auto-match playlists</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Routes each video to your closest existing YouTube playlist ({playlists.length} synced).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoTagShorts}
                onChange={(e) => setDraft({ ...draft, autoTagShorts: e.target.checked })}
                className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-label text-label-lg text-light-on-surface">Auto-tag #Shorts</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Detects 9:16 vertical videos under 60s automatically.
                </span>
              </span>
            </label>

            <div className="flex flex-col gap-1.5 pt-3 border-t border-light-outline-variant">
              <label htmlFor="fallback-playlist" className="font-label text-label-sm text-light-on-surface-variant">
                Fallback playlist (if no match)
              </label>
              <select
                id="fallback-playlist"
                value={draft.fallbackPlaylist}
                onChange={(e) => setDraft({ ...draft, fallbackPlaylist: e.target.value })}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              >
                <option value="ai-create">Let AI create a new playlist</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.title}>
                    {pl.title}
                  </option>
                ))}
                <option value="none">Do not assign playlist</option>
              </select>
            </div>
          </article>

          {/* Default Intro / Outro Trim */}
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
            <header className="flex flex-col gap-1 pb-3 border-b border-light-outline-variant">
              <h2 className="font-title text-title-md text-light-on-surface">
                Intro &amp; Outro Auto-Trim
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Automatically remove fixed-length intro ads or outro editor watermarks before upload (0 AI tokens).
              </p>
            </header>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="rules-trim-start" className="font-label text-label-sm text-light-on-surface-variant">
                  Trim start (sec)
                </label>
                <input
                  id="rules-trim-start"
                  type="number"
                  min={0}
                  max={300}
                  step={0.5}
                  value={draft.trimStartSeconds}
                  onChange={(e) =>
                    setDraft({ ...draft, trimStartSeconds: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="rules-trim-end" className="font-label text-label-sm text-light-on-surface-variant">
                  Trim end (sec)
                </label>
                <input
                  id="rules-trim-end"
                  type="number"
                  min={0}
                  max={300}
                  step={0.5}
                  value={draft.trimEndSeconds}
                  onChange={(e) =>
                    setDraft({ ...draft, trimEndSeconds: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none focus:border-light-primary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="rules-trim-mode" className="font-label text-label-sm text-light-on-surface-variant">
                Pre-upload cut mode
              </label>
              <select
                id="rules-trim-mode"
                value={draft.trimMode}
                onChange={(e) => setDraft({ ...draft, trimMode: e.target.value as TrimMode })}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary"
              >
                <option value="fast">Fast Cut — Lossless stream copy (1–2s)</option>
                <option value="exact">Exact Cut — Frame-accurate re-encode</option>
              </select>
            </div>

            <span className="font-body text-body-sm text-light-on-surface-variant">
              Short clips are automatically protected so at least 2 seconds always remain.
            </span>
          </article>

          {/* Connected Google Account */}
          <article className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Connected Google account
                </span>
                <span className="font-title text-title-md text-light-on-surface truncate">
                  {channel?.title || 'YouTube Channel'}
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                  {channel?.email || 'Connected'}
                </span>
                {channel?.videoCount && (
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    {Number(channel.videoCount).toLocaleString()} videos • {playlists.length} playlists
                  </span>
                )}
              </div>
              <span className="w-2.5 h-2.5 rounded-full bg-success shrink-0" aria-hidden="true" />
            </div>

            <button
              type="button"
              onClick={onDisconnect}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-light-surface-container-lowest text-light-error border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-error-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                logout
              </span>
              <span>Disconnect Google account</span>
            </button>
          </article>
        </aside>
      </div>
    </main>
  );
}
