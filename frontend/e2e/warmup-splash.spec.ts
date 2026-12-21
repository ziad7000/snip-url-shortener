import { expect, test } from "@playwright/test";

test("shows branded WarmupSplash when /api/v1/ping is delayed and fades out smoothly on 200 OK", async ({
  page,
}) => {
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
  await expect(splash).toContainText("by Ziad Islam");
  await expect(splash).toContainText("Sharpening your links...");

  const splashText = (await splash.textContent())?.toLowerCase() ?? "";
  expect(splashText).not.toMatch(/render|container|cold start|database|503|502/);

  // Wait for the 220ms enter animation to finish so the overlay starts solidly visible.
  await page.waitForTimeout(260);

  // Sample computed opacity on every animation frame while data-state="exiting" is active.
  const exitSamplesPromise = page.evaluate(() => {
    return new Promise<number[]>((resolve) => {
      const samples: number[] = [];
      const startedAt = performance.now();

      const tick = () => {
        const el = document.querySelector<HTMLElement>('[role="status"][aria-label="Preparing Snip"]');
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
        if (performance.now() - startedAt > 3000) {
          resolve(samples);
          return;
        }
        window.requestAnimationFrame(tick);
      };

      window.requestAnimationFrame(tick);
    });
  });

  // Release /api/v1/ping -> splash transitions to data-state="exiting" and animates opacity down.
  releasePing?.();

  await expect(splash).toBeHidden({ timeout: 5_000 });
  const exitOpacities = await exitSamplesPromise;

  expect(exitOpacities.length).toBeGreaterThanOrEqual(2);
  expect(Math.min(...exitOpacities)).toBeLessThan(0.9);

  await expect(
    page.getByRole("heading", { name: /short links with fast redirects/i }),
  ).toBeVisible();
});
