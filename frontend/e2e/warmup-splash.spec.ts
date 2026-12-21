import { expect, test } from "@playwright/test";

test("shows branded WarmupSplash when /api/v1/ping is delayed and dismisses on 200 OK", async ({
  page,
}) => {
  await page.route("**/api/v1/ping", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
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

  // Once the delayed ping resolves with 200 OK, the splash exits and reveals the landing page.
  await expect(splash).toBeHidden({ timeout: 5_000 });
  await expect(
    page.getByRole("heading", { name: /short links with fast redirects/i }),
  ).toBeVisible();
});
