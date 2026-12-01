import { useEffect, useState } from 'react';

/** Confirm or single-field prompt dialog. Opened through useUi(). */
export default function Dialog({
  kind,
  title,
  message,
  details = [],
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  label,
  initialValue = '',
  placeholder = '',
  optional = false,
  validate,
  onClose,
}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const cancelled = kind === 'prompt' ? null : false;

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose(cancelled);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, cancelled]);

  const submit = (event) => {
    event.preventDefault();
    if (kind !== 'prompt') return onClose(true);

    const clean = value.trim();
    if (!clean && !optional) return setError('This field is required.');

    const problem = validate?.(clean);
    if (problem) return setError(problem);
    return onClose(clean);
  };

  return (
    <div
      className="modal-backdrop dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose(cancelled);
      }}
    >
      <form
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onSubmit={submit}
      >
        <h2 id="dialog-title">{title}</h2>
        {message && <p>{message}</p>}

        {details.length > 0 && (
          <ul>
            {details.map((line) => <li key={line}>{line}</li>)}
          </ul>
        )}

        {kind === 'prompt' && (
          <label className="field">
            <span>{label}</span>
            <input
              autoFocus
              value={value}
              placeholder={placeholder}
              onChange={(event) => {
                setValue(event.target.value);
                setError('');
              }}
            />
            {error && <small className="field-error">{error}</small>}
          </label>
        )}

        <div className="dialog-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={() => onClose(cancelled)}
          >
            {cancelLabel}
          </button>
          <button
            className={`button ${danger ? 'button-danger' : 'button-primary'}`}
            type="submit"
            autoFocus={kind !== 'prompt'}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
