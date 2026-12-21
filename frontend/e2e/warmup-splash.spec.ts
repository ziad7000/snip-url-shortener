import { expect, test } from "@playwright/test";

test("shows branded WarmupSplash from frame 0 at opacity 1 and fades out smoothly once /api/v1/ping succeeds", async ({
  page,
}) => {
  // Record the first React commit into #root so we can prove the splash is present
  // immediately at opacity 1 with zero homepage flash beforehand.
  await page.addInitScript(() => {
    const state = {
      firstCommitHadSplash: false,
      firstCommitOpacity: null as number | null,
      recorded: false,
    };
    (window as unknown as Record<string, unknown>).__snipSplashProbe = state;

    const observe = () => {
      const root = document.getElementById("root");
      if (!root) {
        window.requestAnimationFrame(observe);
        return;
      }
      const observer = new MutationObserver(() => {
        if (state.recorded || root.childElementCount === 0) return;
        const splashEl = root.querySelector<HTMLElement>(
          '[role="status"][aria-label="Preparing Snip"]',
        );
        state.firstCommitHadSplash = Boolean(splashEl);
        state.firstCommitOpacity = splashEl
          ? Number.parseFloat(window.getComputedStyle(splashEl).opacity)
          : null;
        state.recorded = true;
        observer.disconnect();
      });
      observer.observe(root, { childList: true, subtree: true });
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", observe, { once: true });
    } else {
      observe();
    }
  });

  let releasePing: (() => void) | null = null;
  const pingGate = new Promise<void>((resolve) => {
    releasePing = resolve;
  });

  await page.route("**/api/v1/ping", async (route) => {
    await pingGate;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "ok" }),
    });
  });

  await page.goto("/");

  const splash = page.getByRole("status", { name: /preparing snip/i });
  await expect(splash).toBeVisible();
  await expect(splash).toHaveAttribute("data-state", "visible");
  await expect(splash).toContainText("by Ziad Islam");
  await expect(splash).toContainText("Sharpening your links...");

  // Prove the splash rendered on the very first React commit at opacity 1 (zero flash).
  const initialProbe = await page.evaluate(
    () =>
      (window as unknown as Record<string, unknown>).__snipSplashProbe as {
        firstCommitHadSplash: boolean;
        firstCommitOpacity: number | null;
        recorded: boolean;
      },
  );
  expect(initialProbe.recorded).toBe(true);
  expect(initialProbe.firstCommitHadSplash).toBe(true);
  expect(initialProbe.firstCommitOpacity).toBe(1);

  const splashText = (await splash.textContent())?.toLowerCase() ?? "";
  expect(splashText).not.toMatch(/render|container|cold start|database|503|502/);

  // Sample computed opacity on every animation frame while data-state="exiting" is active.
  const exitSamplesPromise = page.evaluate(() => {
    return new Promise<number[]>((resolve) => {
      const samples: number[] = [];
      const startedAt = performance.now();

      const tick = () => {
        const el = document.querySelector<HTMLElement>(
          '[role="status"][aria-label="Preparing Snip"]',
        );
        if (!el) {
          resolve(samples);
          return;
        }
        if (el.getAttribute("data-state") === "exiting") {
          const opacity = Number.parseFloat(window.getComputedStyle(el).opacity);
          if (!Number.isNaN(opacity)) {
            samples.push(opacity);
          }
        }
        if (performance.now() - startedAt > 4000) {
          resolve(samples);
          return;
        }
        window.requestAnimationFrame(tick);
      };

      window.requestAnimationFrame(tick);
    });
  });

  // Release /api/v1/ping -> after minVisibleMs (800ms), splash transitions to exiting and fades out.
  releasePing?.();

  await expect(splash).toBeHidden({ timeout: 5_000 });
  const exitOpacities = await exitSamplesPromise;

  expect(exitOpacities.length).toBeGreaterThanOrEqual(2);
  expect(Math.min(...exitOpacities)).toBeLessThan(0.9);

  await expect(
    page.getByRole("heading", { name: /short links with fast redirects/i }),
  ).toBeVisible();
});
