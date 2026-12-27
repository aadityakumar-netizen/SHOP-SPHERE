import React from 'react';

export function BrandLogo({ tone = 'light', size = 'md', className = '' }) {
  return (
    <span className={`ss-logo ss-logo--${tone} ss-logo--${size} ${className}`}>
      <img src="/shopsphere-mark.svg" alt="" width="48" height="48" />
      <span className="ss-wordmark">Shop<span>Sphere</span></span>
    </span>
  );
}

export function Button({ variant = 'primary', size = 'md', className = '', type = 'button', ...props }) {
  return <button type={type} className={`ss-button ss-button--${variant} ss-button--${size} ${className}`} {...props} />;
}

export function Surface({ as: Component = 'div', className = '', ...props }) {
  return <Component className={`ss-surface ${className}`} {...props} />;
}

export function Badge({ tone = 'brand', className = '', ...props }) {
  return <span className={`ss-badge ss-badge--${tone} ${className}`} {...props} />;
}

export function Field({ id, label, hint, error, className = '', ...props }) {
  const descriptionId = error || hint ? `${id}-description` : undefined;
  return (
    <div className={`ss-field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className="ss-input" aria-invalid={error ? true : undefined}
        aria-describedby={descriptionId} {...props} />
      {descriptionId && <p id={descriptionId} className={error ? 'ss-field-error' : 'ss-field-hint'}>{error || hint}</p>}
    </div>
  );
}
