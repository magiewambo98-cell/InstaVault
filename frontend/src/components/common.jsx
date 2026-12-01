import { useState } from 'react';
import { imageSrc } from '../lib/images';

/** Image that shows a clear placeholder instead of a broken icon. */
export function PostImage({ source, alt, ...rest }) {
  const [failedSource, setFailedSource] = useState(null);

  if (!source || failedSource === source) {
    return (
      <span className="image-placeholder">
        {source ? 'Image unavailable — fetch this post again' : 'No image'}
      </span>
    );
  }

  return (
    <img
      src={imageSrc(source)}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSource(source)}
      {...rest}
    />
  );
}

export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty-state">
      {icon && <span className="empty-icon" aria-hidden="true">{icon}</span>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function PageHeading({ eyebrow, title, children, aside }) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
      {aside}
    </div>
  );
}

export function StatusPill({ status }) {
  return (
    <span className={`status-pill status-${String(status).split(' ').pop().toLowerCase()}`}>
      {status}
    </span>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordField({ label, value, onChange, autoComplete, hint, ...rest }) {
  const [visible, setVisible] = useState(false);

  return (
    <label className="field">
      <span>{label}</span>
      <div className="password-input">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** Select listing the destination accounts, with a custom empty option. */
export function DestinationSelect({ value, onChange, accounts, emptyLabel, ...rest }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} {...rest}>
      <option value="">{emptyLabel}</option>
      {accounts.map((account) => (
        <option key={account.id} value={account.id}>
          @{account.username}
        </option>
      ))}
    </select>
  );
}
