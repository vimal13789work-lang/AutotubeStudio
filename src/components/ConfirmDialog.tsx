interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  items,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-light-on-surface/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-lg flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span
            className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 ${
              destructive
                ? 'bg-light-error-container text-light-on-error-container'
                : 'bg-light-surface-variant text-light-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {destructive ? 'warning' : 'cloud_upload'}
            </span>
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2
              id="confirm-dialog-title"
              className="font-headline text-title-md text-light-on-surface"
            >
              {title}
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
              {description}
            </p>
          </div>
        </div>

        {items && items.length > 0 && (
          <div className="max-h-48 overflow-y-auto rounded bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-1.5">
            {items.map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                className="flex items-center gap-2 font-mono text-mono-sm text-light-on-surface"
              >
                <span className="material-symbols-outlined text-[15px] text-light-primary shrink-0" aria-hidden="true">
                  movie
                </span>
                <span className="truncate">{item}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-light-outline-variant">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg hover:bg-light-surface-container-low transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full font-label text-label-lg transition-colors cursor-pointer ${
              destructive
                ? 'bg-light-error text-light-on-error hover:opacity-90'
                : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
            }`}
          >
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
