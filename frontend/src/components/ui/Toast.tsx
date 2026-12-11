/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import styles from "./Toast.module.css";

export interface ToastInput {
  message: string;
  tone?: "default" | "error";
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem extends ToastInput {
  id: string;
  remainingMs: number;
  startedAt: number;
}

interface ToastContextValue {
  notify: (input: ToastInput) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const pausedRef = useRef(false);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((input: ToastInput) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duration = input.durationMs ?? (input.onAction ? 6000 : 3500);
    setToasts((prev) => [
      ...prev.slice(-3),
      {
        ...input,
        id,
        remainingMs: duration,
        startedAt: Date.now(),
      },
    ]);
    return id;
  }, []);

  // Tick every 250ms while visible and not hovered so timers pause cleanly on hover or hidden tabs.
  useEffect(() => {
    if (toasts.length === 0) return;
    const interval = window.setInterval(() => {
      if (pausedRef.current || document.hidden) return;
      setToasts((prev) =>
        prev
          .map((item) => ({
            ...item,
            remainingMs: item.remainingMs - 250,
          }))
          .filter((item) => item.remainingMs > 0),
      );
    }, 250);
    return () => window.clearInterval(interval);
  }, [toasts.length]);

  return (
    <ToastContext.Provider value={{ notify, dismiss }}>
      {children}
      <div
        className={styles.viewport}
        aria-live="polite"
        aria-relevant="additions"
        onMouseEnter={() => {
          pausedRef.current = true;
        }}
        onMouseLeave={() => {
          pausedRef.current = false;
        }}
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            className={`${styles.toast} ${item.tone === "error" ? styles.error : ""}`}
          >
            <span className={styles.message}>{item.message}</span>
            <div className={styles.actions}>
              {item.actionLabel && item.onAction && (
                <button
                  type="button"
                  className={styles.undoBtn}
                  onClick={() => {
                    item.onAction?.();
                    dismiss(item.id);
                  }}
                >
                  {item.actionLabel}
                </button>
              )}
              <button
                type="button"
                className={styles.closeBtn}
                aria-label="Dismiss notification"
                onClick={() => dismiss(item.id)}
              >
                <X size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
