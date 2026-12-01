/** Stack of short messages in the corner; visible above dialogs too. */
export default function Toasts({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div
          className={`notice notice-${toast.type} toast`}
          role={toast.type === 'error' ? 'alert' : 'status'}
          key={toast.id}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
