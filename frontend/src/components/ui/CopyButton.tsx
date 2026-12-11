import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";
import styles from "./CopyButton.module.css";

export interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  onCopied?: () => void;
  className?: string;
}

export function CopyButton({
  value,
  label = "Copy link",
  copiedLabel = "Copied",
  variant = "secondary",
  size = "md",
  onCopied,
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const resetTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
    } catch {
      return;
    }

    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);

    setTransitioning(true);
    blurTimerRef.current = window.setTimeout(() => {
      setCopied(true);
      setTransitioning(false);
    }, 65);

    onCopied?.();

    resetTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1800);
  }, [value, onCopied]);

  return (
    <>
      <Button variant={variant} size={size} onClick={handleCopy} className={className}>
        <span className={`${styles.content} ${transitioning ? styles.transitioning : ""}`}>
          {copied ? (
            <Check size={15} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>{copied ? copiedLabel : label}</span>
        </span>
      </Button>
      <span className="sr-only" aria-live="polite">
        {copied ? `${value} copied to clipboard` : ""}
      </span>
    </>
  );
}
