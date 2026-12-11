import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import styles from "./Field.module.css";

export interface FieldProps {
  id: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}

export function Field({ id, label, optional, hint, error, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {optional && <span className={styles.optional}>Optional</span>}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError, mono, className = "", ...rest },
  ref,
) {
  const classes = [
    styles.control,
    hasError ? styles.controlError : "",
    mono ? styles.mono : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <input ref={ref} className={classes} aria-invalid={hasError || undefined} {...rest} />;
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError, className = "", children, ...rest },
  ref,
) {
  const classes = [
    styles.control,
    styles.select,
    hasError ? styles.controlError : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <select ref={ref} className={classes} aria-invalid={hasError || undefined} {...rest}>
      {children}
    </select>
  );
});
