import { useState } from 'react';

interface GoogleSignInLandingProps {
  onSignIn: () => Promise<void>;
  isSigningIn: boolean;
  authError: string | null;
}

export function GoogleSignInLanding({
  onSignIn,
  isSigningIn,
  authError,
}: GoogleSignInLandingProps) {
  const [previewMode, setPreviewMode] = useState<'ai' | 'raw'>('ai');

  return (
    <div className="min-h-screen flex flex-col bg-light-surface">
      {/* Top Navigation */}
      <header className="w-full border-b border-light-outline-variant bg-light-surface">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="inline-flex items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary rounded whitespace-nowrap shrink-0"
          >
            <span className="w-9 h-9 rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                smart_display
              </span>
            </span>
            <span className="font-headline text-title-md text-light-on-surface">AutoTube</span>
          </a>

          <nav className="hidden md:flex items-center gap-6" aria-label="Primary">
            <a
              href="#autopilot-preview"
              className="font-label text-label-lg text-light-on-surface-variant hover:text-light-on-surface transition-colors whitespace-nowrap shrink-0"
            >
              Live preview
            </a>
            <a
              href="#workflow"
              className="font-label text-label-lg text-light-on-surface-variant hover:text-light-on-surface transition-colors whitespace-nowrap shrink-0"
            >
              How it works
            </a>
            <a
              href="#oauth-trust"
              className="font-label text-label-lg text-light-on-surface-variant hover:text-light-on-surface transition-colors whitespace-nowrap shrink-0"
            >
              Google OAuth
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={onSignIn}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg transition-colors hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{isSigningIn ? 'Connecting...' : 'Sign in'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 w-full">
        {/* Editorial Top Hero */}
        <section className="max-w-[1200px] mx-auto px-6 pt-12 pb-8">
          <div className="max-w-3xl mx-auto text-center flex flex-col items-center gap-6">
            <div className="inline-flex items-center gap-1.5 px-4 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant">
              <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                auto_awesome
              </span>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Zero-config YouTube bulk publishing
              </span>
            </div>

            <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
              Drop a folder. AI handles the rest.
            </h1>

            <p className="font-body text-body-lg text-light-on-surface-variant text-pretty max-w-prose">
              Sign in with your Google account, upload an entire folder of videos at once, and let AI decide titles, metadata, playlists, and staggered publish intervals automatically.
            </p>

            {/* Primary Google Sign-In Gate */}
            <div className="flex flex-col items-center gap-2 pt-1 w-full sm:w-auto">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={onSignIn}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-4 px-8 py-3.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary shadow-sm disabled:opacity-70 cursor-pointer"
              >
                <span
                  className="w-6 h-6 rounded-full bg-light-surface-container-lowest inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      fill="#4285F4"
                    />
                    <path
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      fill="#34A853"
                    />
                    <path
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      fill="#FBBC05"
                    />
                    <path
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      fill="#EA4335"
                    />
                  </svg>
                </span>
                <span>{isSigningIn ? 'Signing in with Google...' : 'Continue with Google'}</span>
              </button>

              {authError && (
                <div
                  role="alert"
                  className="mt-2 max-w-md px-4 py-2.5 rounded bg-light-error-container text-light-on-error-container font-body text-body-sm flex items-start gap-2 text-left"
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                    error
                  </span>
                  <span>{authError}</span>
                </div>
              )}

              <p className="font-body text-body-sm text-light-on-surface-variant">
                Connects directly to your YouTube channel via Google OAuth 2.0. Optional default title &amp; meta rules supported.
              </p>
            </div>
          </div>
        </section>

        {/* Interactive Queue Preview */}
        <section id="autopilot-preview" className="max-w-[1200px] mx-auto px-6 pb-12">
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 md:p-8 shadow-sm flex flex-col gap-6">
            <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-light-outline-variant">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
                    folder_open
                  </span>
                  <h2 className="font-title text-title-md text-light-on-surface">
                    Sample batch: /Client-Exports-Dec
                  </h2>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  3 videos detected — AI inspects video frames &amp; duration to assign titles, tags, playlists, and 2h upload intervals.
                </p>
              </div>

              <div
                className="flex items-center gap-1 bg-light-surface-container-low p-1 rounded-full border border-light-outline-variant self-start md:self-auto"
                role="group"
                aria-label="Preview mode"
              >
                <button
                  type="button"
                  aria-pressed={previewMode === 'ai'}
                  onClick={() => setPreviewMode('ai')}
                  className={
                    previewMode === 'ai'
                      ? 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-accent text-on-accent font-label text-label-sm transition-colors cursor-pointer'
                      : 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm transition-colors hover:bg-light-surface-container cursor-pointer'
                  }
                >
                  <span>AI Scheduled Queue</span>
                </button>
                <button
                  type="button"
                  aria-pressed={previewMode === 'raw'}
                  onClick={() => setPreviewMode('raw')}
                  className={
                    previewMode === 'raw'
                      ? 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-accent text-on-accent font-label text-label-sm transition-colors cursor-pointer'
                      : 'inline-flex items-center gap-1 px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm transition-colors hover:bg-light-surface-container cursor-pointer'
                  }
                >
                  <span>Raw Folder</span>
                </button>
              </div>
            </header>

            {previewMode === 'ai' ? (
              <div className="grid grid-cols-1 gap-4">
                <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-5 flex flex-col gap-1">
                    <div className="flex items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      <span>agency_q4_recap.mp4</span>
                      <span>• 14:22</span>
                    </div>
                    <h3 className="font-title text-title-md text-light-on-surface">
                      Q4 Creative Benchmarks: What Actually Converted
                    </h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      AI title + description + 12 SEO tags generated from video content
                    </p>
                  </div>
                  <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface">
                      <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                        playlist_add_check
                      </span>
                      <span>Agency Playbooks</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        auto_awesome
                      </span>
                      <span>Auto-Metadata</span>
                    </span>
                  </div>
                  <div className="lg:col-span-3 flex lg:justify-end">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant text-light-on-surface-variant font-mono text-mono-sm tabular-nums">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        schedule
                      </span>
                      <span>Today, 4:00 PM</span>
                    </span>
                  </div>
                </div>

                <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-5 flex flex-col gap-1">
                    <div className="flex items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      <span>client_onboarding_v2.mov</span>
                      <span>• 08:45</span>
                    </div>
                    <h3 className="font-title text-title-md text-light-on-surface">
                      Client Onboarding Checklist in 8 Minutes
                    </h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Default prefix applied + AI chapters &amp; keywords added
                    </p>
                  </div>
                  <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface">
                      <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                        playlist_add_check
                      </span>
                      <span>Client SOPs</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        tune
                      </span>
                      <span>Default + AI</span>
                    </span>
                  </div>
                  <div className="lg:col-span-3 flex lg:justify-end">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant text-light-on-surface-variant font-mono text-mono-sm tabular-nums">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        schedule
                      </span>
                      <span>Today, 6:00 PM (+2h)</span>
                    </span>
                  </div>
                </div>

                <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-5 flex flex-col gap-1">
                    <div className="flex items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      <span>shorts_hook_08.mp4</span>
                      <span>• 00:54</span>
                    </div>
                    <h3 className="font-title text-title-md text-light-on-surface">
                      3 Hooks That Doubled Retention This Week #Shorts
                    </h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Vertical 9:16 detected — auto-tagged for Shorts shelf
                    </p>
                  </div>
                  <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface">
                      <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                        playlist_add_check
                      </span>
                      <span>Weekly Shorts</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        auto_awesome
                      </span>
                      <span>Auto-Metadata</span>
                    </span>
                  </div>
                  <div className="lg:col-span-3 flex lg:justify-end">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant text-light-on-surface-variant font-mono text-mono-sm tabular-nums">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        schedule
                      </span>
                      <span>Tomorrow, 9:00 AM</span>
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {[
                  { name: 'agency_q4_recap.mp4', size: '1.42 GB', res: '1920x1080' },
                  { name: 'client_onboarding_v2.mov', size: '890 MB', res: '3840x2160' },
                  { name: 'shorts_hook_08.mp4', size: '64 MB', res: '1080x1920' },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-4">
                      <span className="material-symbols-outlined text-[20px] text-light-on-surface-variant" aria-hidden="true">
                        movie
                      </span>
                      <span className="font-mono text-mono-md text-light-on-surface">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-4 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      <span>{item.size}</span>
                      <span>{item.res}</span>
                      <span>No metadata</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>

        {/* 3-Step Strip */}
        <section id="workflow" className="max-w-[1200px] mx-auto px-6 pb-12">
          <div className="border-t border-light-outline-variant pt-8 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-light-primary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  passkey
                </span>
                <span className="font-label text-label-sm uppercase tracking-wider">Step 1</span>
              </div>
              <h3 className="font-title text-title-md text-light-on-surface">
                Sign in with your channel
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
                Authenticate with the Google account tied to your target YouTube channel or Brand Account.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-light-primary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  drive_folder_upload
                </span>
                <span className="font-label text-label-sm uppercase tracking-wider">Step 2</span>
              </div>
              <h3 className="font-title text-title-md text-light-on-surface">
                Drop a folder of videos
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
                Select multiple raw exports at once. Set optional default title or description rules—or leave them blank for full AI.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-light-primary">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  schedule_send
                </span>
                <span className="font-label text-label-sm uppercase tracking-wider">Step 3</span>
              </div>
              <h3 className="font-title text-title-md text-light-on-surface">
                Autopilot uploads &amp; schedules
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
                AI writes content-aware metadata, routes each video to the right playlist, and spaces publish times automatically.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer id="oauth-trust" className="w-full border-t border-light-outline-variant bg-light-surface-container-low">
        <div className="max-w-[1200px] mx-auto px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
              verified_user
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Uses official YouTube Data API v3 upload &amp; playlist scopes. Revoke access anytime in Google Account settings.
            </span>
          </div>
          <span className="font-mono text-mono-sm text-light-on-surface-variant">AutoTube Studio</span>
        </div>
      </footer>
    </div>
  );
}
