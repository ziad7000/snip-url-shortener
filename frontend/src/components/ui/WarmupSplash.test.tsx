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

  it("renders immediately on frame 0 and holds for minVisibleMs (800ms) on warm starts before exiting", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<WarmupSplash />);

    // Visible on the very first commit with zero homepage flash.
    const splash = screen.getByRole("status", { name: /preparing snip/i });
    expect(splash).toBeInTheDocument();
    expect(splash).toHaveAttribute("data-state", "visible");
    expect(splash).toHaveTextContent(/snip/i);
    expect(splash).toHaveTextContent("by Ziad Islam");
    expect(splash).toHaveTextContent(WARMUP_MESSAGES[0]);

    // Even after a fast 200 OK ping, stays visible until minVisibleMs (800ms) elapses.
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
      "data-state",
      "visible",
    );

    // At 800ms, transitions cleanly to exiting.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
      "data-state",
      "exiting",
    );

    // Remains mounted mid-exit animation (default exitDurationMs is 480ms).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
      "data-state",
      "exiting",
    );

    // Unmounts cleanly once the exit animation finishes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });

  it("cycles friendly messages during a cold start, retries after 503, and exits immediately once 200 OK arrives", async () => {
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

    render(<WarmupSplash messageIntervalMs={2400} />);

    const splash = screen.getByRole("status", { name: /preparing snip/i });
    expect(splash).toHaveAttribute("data-state", "visible");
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

    // Backend wakes up after > 800ms -> enters exiting immediately without extra delay.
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

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });

  it("skips minVisibleMs and uses the 160ms exit window under prefers-reduced-motion", async () => {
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
      render(<WarmupSplash />);

      expect(screen.getByRole("status", { name: /preparing snip/i })).toHaveAttribute(
        "data-state",
        "visible",
      );

      await act(async () => {
        resolvePing?.(
          new Response(JSON.stringify({ status: "ok" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
        await Promise.resolve();
      });

      // Exits immediately (0ms minVisibleMs under reduced motion).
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

    render(<WarmupSplash maxWaitMs={45_000} />);

    expect(screen.getByRole("status", { name: /preparing snip/i })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000 + 500);
    });
    expect(screen.queryByRole("status", { name: /preparing snip/i })).not.toBeInTheDocument();
  });
});
