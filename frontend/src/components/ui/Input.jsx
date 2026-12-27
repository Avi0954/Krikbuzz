import { forwardRef } from "react";

const fieldBase =
  "w-full rounded-md border bg-surface px-3.5 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

export const Input = forwardRef(function Input(
  { label, error, hint, id, className = "", ...props },
  ref
) {
  const inputId = id || props.name;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium uppercase tracking-wider text-muted"
        >
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        className={`${fieldBase} h-11 ${
          error ? "border-danger" : "border-line hover:border-muted/50"
        } ${className}`}
        {...props}
      />
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
});

export const Textarea = forwardRef(function Textarea(
  { label, error, hint, id, rows = 3, className = "", ...props },
  ref
) {
  const fieldId = id || props.name;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={fieldId}
          className="block text-xs font-medium uppercase tracking-wider text-muted"
        >
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={fieldId}
        rows={rows}
        className={`${fieldBase} py-2.5 ${
          error ? "border-danger" : "border-line hover:border-muted/50"
        } ${className}`}
        {...props}
      />
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
});

export const Select = forwardRef(function Select(
  { label, error, id, children, className = "", ...props },
  ref
) {
  const fieldId = id || props.name;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={fieldId}
          className="block text-xs font-medium uppercase tracking-wider text-muted"
        >
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={fieldId}
        className={`${fieldBase} h-11 ${
          error ? "border-danger" : "border-line hover:border-muted/50"
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
});

export default Input;
