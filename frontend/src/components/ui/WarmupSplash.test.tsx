import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WARMUP_MESSAGES, WarmupSplash } from "./WarmupSplash";

describe("WarmupSplash", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("never renders when /api/v1/ping responds within 350ms (warm-start fast path)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<WarmupSplash delayMs={350} />);

    // Flush the fast ping promise before 350ms elapses.
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });

  it("shows branded splash after 350ms, cycles friendly messages, retries, and exits smoothly on 200 OK", async () => {
    let resolveSecondPing: ((res: Response) => void) | null = null;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            window.setTimeout(() => {
              resolve(new Response("starting", { status: 503 }));
            }, 500);
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecondPing = resolve;
          }),
      );

    render(<WarmupSplash delayMs={350} messageIntervalMs={2400} />);

    // Before 350ms, splash must stay hidden.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();

    // Past 350ms, branded splash appears with lockup and first message.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    const splash = screen.getByRole("status", { name: /preparing snip/i });
    expect(splash).toBeInTheDocument();
    expect(splash).toHaveTextContent(/snip/i);
    expect(splash).toHaveTextContent("by Ziad Islam");
    expect(splash).toHaveTextContent(WARMUP_MESSAGES[0]);
    expect(splash.textContent?.toLowerCase()).not.toMatch(
      /render|container|cold start|database|503/,
    );

    // Cycles through the remaining friendly messages every ~2.4s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(screen.getByText(WARMUP_MESSAGES[1])).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(screen.getByText(WARMUP_MESSAGES[2])).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(screen.getByText(WARMUP_MESSAGES[3])).toBeInTheDocument();

    // Backend wakes up -> splash enters exiting state and remains mounted through the 440ms CSS fade.
    await act(async () => {
      resolveSecondPing?.(
        new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      await Promise.resolve();
    });

    expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
      "data-state",
      "exiting",
    );

    // Still mounted mid-animation at 300ms (default exitDurationMs is 480ms).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
      "data-state",
      "exiting",
    );

    // Unmounts cleanly once the full 480ms buffer completes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });

  it("uses the 160ms reduced-motion exit window when prefers-reduced-motion is enabled", async () => {
    const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMediaMock);

    let resolvePing: ((res: Response) => void) | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePing = resolve;
        }),
    );

    try {
      render(<WarmupSplash delayMs={350} />);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(screen.getByRole("status", { name: /preparing snip/i })).toBeInTheDocument();

      await act(async () => {
        resolvePing?.(
          new Response(JSON.stringify({ status: "ok" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
        await Promise.resolve();
      });

      expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
        "data-state",
        "exiting",
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(120);
      });
      expect(screen.getByRole("status", { name: /preparing snip/i })).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("dismisses automatically after the 45s safety valve if backend stays unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    render(<WarmupSplash delayMs={350} maxWaitMs={45_000} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByRole("status", { name: /preparing snip/i })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000 + 500);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });
});
