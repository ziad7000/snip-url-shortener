import { useId, useRef, useState, type ReactNode } from "react";
import styles from "./Tooltip.module.css";

let lastTooltipClosedAt = 0;
const INITIAL_DELAY_MS = 350;
const WARM_WINDOW_MS = 400;

export interface TooltipProps {
  content: string;
  children: ReactNode;
}

export function Tooltip({ content, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const [instant, setInstant] = useState(false);
  const timerRef = useRef<number | null>(null);
  const id = useId();

  const handleOpen = () => {
    const isWarm = Date.now() - lastTooltipClosedAt < WARM_WINDOW_MS;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    if (isWarm) {
      setInstant(true);
      setVisible(true);
    } else {
      setInstant(false);
      timerRef.current = window.setTimeout(() => {
        setVisible(true);
      }, INITIAL_DELAY_MS);
    }
  };

  const handleClose = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    if (visible) {
      lastTooltipClosedAt = Date.now();
    }
    setVisible(false);
  };

  return (
    <span
      className={styles.wrapper}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
      aria-describedby={visible ? id : undefined}
    >
      {children}
      {visible && (
        <span
          id={id}
          role="tooltip"
          className={styles.bubble}
          data-instant={instant ? "true" : undefined}
        >
          {content}
        </span>
      )}
    </span>
  );
}
