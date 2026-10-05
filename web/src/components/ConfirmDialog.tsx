import { t } from "../i18n";
// A branded stand-in for window.confirm() - the OS's plain native dialog
// was the one remaining spot where a destructive action broke out of the
// app's own visual design entirely. Callers own their own "is this open"
// state (see ChapterChat.tsx's handleLeave, AdminMeetings.tsx's
// handleDeleteSelected) rather than this component managing it, since the
// action to run on confirm differs per call site.
export function ConfirmDialog({
  open,
  message,
  confirmLabel = t("common.confirm"),
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={message}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="modal-message">{message}</p>
        <div className="modal-actions">
          <button className="btn outline" type="button" onClick={onCancel} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button
            className={danger ? "btn danger" : "btn"}
            type="button"
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
