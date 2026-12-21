import { useEffect, useRef, useState } from "react";
import { resolveApiUrl } from "../../lib/api";
import styles from "./WarmupSplash.module.css";

export const WARMUP_MESSAGES = [
  "Sharpening your links...",
  "Warming up your workspace...",
  "Preparing live analytics...",
  "Almost ready...",
] as const;

const BACKOFF_STEPS_MS = [800, 1200, 1800, 2500] as const;
const ATTEMPT_TIMEOUT_MS = 10_000;
const REDUCED_MOTION_EXIT_MS = 160;

export interface WarmupSplashProps {
  /** Optional delay before revealing the splash. Defaults to 0 so it renders immediately on frame 0. */
  delayMs?: number;
  /** Minimum visible duration on warm starts to prevent jarring flickers (0 under reduced motion). */
  minVisibleMs?: number;
  /** Maximum hold duration so users are never trapped if the service is unavailable. */
  maxWaitMs?: number;
  /** Interval for cycling friendly status messages while visible. */
  messageIntervalMs?: number;
  /** Exit animation duration before unmounting the overlay. */
  exitDurationMs?: number;
  /** Override ping endpoint (primarily for testing). */
  pingUrl?: string;
}

type SplashPhase = "pending" | "visible" | "exiting" | "done";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function WarmupSplash({
  delayMs = 0,
  minVisibleMs = 800,
  maxWaitMs = 45_000,
  messageIntervalMs = 2_400,
  exitDurationMs = 480,
  pingUrl,
}: WarmupSplashProps) {
  const initialPhase: SplashPhase = delayMs <= 0 ? "visible" : "pending";
  const [phase, setPhase] = useState<SplashPhase>(initialPhase);
  const [messageIndex, setMessageIndex] = useState(0);
  const phaseRef = useRef<SplashPhase>(initialPhase);

  const setPhaseSync = (next: SplashPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => {
    let active = true;
    const targetUrl = pingUrl ?? resolveApiUrl("/api/v1/ping");
    let showTimer: number | null = null;
    let minVisibleTimer: number | null = null;
    let exitTimer: number | null = null;
    let retryTimer: number | null = null;
    let currentAbort: AbortController | null = null;
    let finishedRequested = false;
    let shownAt: number | null = phaseRef.current === "visible" ? Date.now() : null;

    const startExit = () => {
      if (!active) return;
      if (phaseRef.current === "done" || phaseRef.current === "exiting") return;

      if (phaseRef.current === "pending") {
        setPhaseSync("done");
        return;
      }

      setPhaseSync("exiting");
      const waitMs = prefersReducedMotion() ? REDUCED_MOTION_EXIT_MS : exitDurationMs;
      exitTimer = window.setTimeout(() => {
        if (active) setPhaseSync("done");
      }, waitMs);
    };

    const finish = () => {
      if (!active || finishedRequested) return;
      finishedRequested = true;

      if (phaseRef.current === "pending") {
        setPhaseSync("done");
        return;
      }

      const effectiveMinMs = prefersReducedMotion() ? 0 : minVisibleMs;
      const elapsed = shownAt !== null ? Date.now() - shownAt : effectiveMinMs;
      const remaining = Math.max(0, effectiveMinMs - elapsed);

      if (remaining === 0) {
        startExit();
      } else {
        minVisibleTimer = window.setTimeout(() => {
          startExit();
        }, remaining);
      }
    };

    if (delayMs > 0) {
      showTimer = window.setTimeout(() => {
        if (active && !finishedRequested && phaseRef.current === "pending") {
          shownAt = Date.now();
          setPhaseSync("visible");
        }
      }, delayMs);
    }

    const safetyTimer = window.setTimeout(() => {
      finish();
    }, maxWaitMs);

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        retryTimer = window.setTimeout(resolve, ms);
      });

    const isFinished = () =>
      !active || finishedRequested || phaseRef.current === "done" || phaseRef.current === "exiting";

    const probeLoop = async () => {
      let attempt = 0;
      while (!isFinished()) {
        const controller = new AbortController();
        currentAbort = controller;
        const attemptTimer = window.setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);

        try {
          const response = await fetch(targetUrl, {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          });
          window.clearTimeout(attemptTimer);
          if (response.ok) {
            finish();
            return;
          }
        } catch {
          window.clearTimeout(attemptTimer);
        }

        if (isFinished()) {
          return;
        }

        const backoffMs =
          BACKOFF_STEPS_MS[Math.min(attempt, BACKOFF_STEPS_MS.length - 1)] ?? 2500;
        attempt += 1;
        await sleep(backoffMs);
      }
    };

    void probeLoop();

    return () => {
      active = false;
      if (showTimer !== null) window.clearTimeout(showTimer);
      window.clearTimeout(safetyTimer);
      if (minVisibleTimer !== null) window.clearTimeout(minVisibleTimer);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      currentAbort?.abort();
    };
  }, [delayMs, exitDurationMs, maxWaitMs, minVisibleMs, pingUrl]);

  useEffect(() => {
    if (phase !== "visible") return;
    const id = window.setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % WARMUP_MESSAGES.length);
    }, messageIntervalMs);
    return () => window.clearInterval(id);
  }, [phase, messageIntervalMs]);

  if (phase === "pending" || phase === "done") {
    return null;
  }

  const currentMessage = WARMUP_MESSAGES[messageIndex] ?? WARMUP_MESSAGES[0];

  return (
    <div
      className={styles.overlay}
      data-state={phase}
      role="status"
      aria-live="polite"
      aria-busy={phase === "visible"}
      aria-label="Preparing Snip"
    >
      <div className={styles.card}>
        <div className={styles.lockup}>
          <span className={styles.wordmark}>
            <span>snip</span>
            <span className={styles.slash} aria-hidden="true">
              /
            </span>
          </span>
          <span className={styles.byline}>by Ziad Islam</span>
        </div>

        <div className={styles.progressTrack} aria-hidden="true">
          <span className={styles.progressBar} />
        </div>

        <div className={styles.messageWrap}>
          <p key={currentMessage} className={styles.message}>
            {currentMessage}
          </p>
        </div>
      </div>
    </div>
  );
}
