import type { ActiveView, YouTubeChannel } from '../types/autotube';
import { formatCompactTokens } from '../utils/tokenTracker';

interface AppShellHeaderProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  channel: YouTubeChannel | null;
  queueCount: number;
  totalTokens: number;
  totalAiCalls: number;
  onOpenTokensPanel: () => void;
}

export function AppShellHeader({
  activeView,
  onNavigate,
  channel,
  queueCount,
  totalTokens,
  totalAiCalls,
  onOpenTokensPanel,
}: AppShellHeaderProps) {
  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'tracker', label: queueCount > 0 ? `Upload Tracker (${queueCount})` : 'Upload Tracker' },
    { id: 'review', label: 'AI Metadata Review' },
    { id: 'rules', label: 'Default Rules' },
  ];

  return (
    <header className="w-full border-b border-light-outline-variant bg-light-surface sticky top-0 z-30">
      <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('dropzone')}
            className="inline-flex items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-9 h-9 rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                smart_display
              </span>
            </span>
            <span className="font-headline text-title-md text-light-on-surface">AutoTube</span>
          </button>

          <nav className="hidden md:flex items-center gap-2" aria-label="Workspace">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={
                    isActive
                      ? 'px-4 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-lg text-light-on-surface whitespace-nowrap shrink-0 cursor-pointer'
                      : 'px-3 py-1.5 rounded-full font-label text-label-lg text-light-on-surface-variant hover:text-light-on-surface transition-colors duration-120 whitespace-nowrap shrink-0 cursor-pointer'
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenTokensPanel}
            title="Inspect AI tokens consumed, call counts, and per-step breakdown"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant hover:bg-light-surface-container transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[17px] text-light-primary" aria-hidden="true">
              toll
            </span>
            <span className="font-label text-label-sm text-light-on-surface">Tokens</span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {formatCompactTokens(totalTokens)}
              {totalAiCalls > 0 ? ` (${totalAiCalls})` : ''}
            </span>
          </button>

          {channel && (
            <button
              type="button"
              onClick={() => onNavigate('rules')}
              title={`Connected to ${channel.title} (${channel.email})`}
              className="hidden sm:inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant hover:bg-light-surface-container transition-colors cursor-pointer max-w-[240px]"
            >
              <span className="w-2 h-2 rounded-full bg-success shrink-0" aria-hidden="true" />
              <span className="font-label text-label-sm text-light-on-surface truncate">
                {channel.title}
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface-variant truncate hidden xl:inline">
                {channel.email}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('dropzone')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-light-primary text-light-on-primary font-label text-label-lg transition-colors duration-120 hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              drive_folder_upload
            </span>
            <span>Drop folder</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        className="flex md:hidden items-center gap-1 px-6 pb-3 overflow-x-auto"
        aria-label="Mobile workspace navigation"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={
                isActive
                  ? 'px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface whitespace-nowrap shrink-0'
                  : 'px-3 py-1 rounded-full font-label text-label-sm text-light-on-surface-variant whitespace-nowrap shrink-0'
              }
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
