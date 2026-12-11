import { expect, test } from "@playwright/test";

test("full user journey: shorten, register, create custom link, redirect, analytics, 404/410", async ({
  page,
  request,
}) => {
  const unique = `${Date.now().toString(36)}`;
  const email = `e2e-${unique}@company.dev`;
  const alias = `e2e-${unique}`;

  // 1. Landing page anonymous shorten
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /short links with fast redirects/i }),
  ).toBeVisible();
  await page.getByLabel(/destination url/i).fill("https://docs.python.org/3/library/asyncio.html");
  await page.getByRole("button", { name: /shorten url/i }).click();
  await expect(page.getByRole("region", { name: /shortened link result/i })).toBeVisible();
  await expect(page.getByText(/stored in this browser only/i)).toBeVisible();

  // 2. Register a new account
  await page.goto("/register");
  await page.getByLabel(/^email$/i).fill(email);
  await page.getByLabel(/^password$/i).fill("strongpassword123");
  await page.getByLabel(/confirm password/i).fill("strongpassword123");
  await page
    .getByRole("main")
    .getByRole("button", { name: /create account/i })
    .click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: /^links$/i })).toBeVisible();

  // 3. Create a link with a custom alias in the dashboard drawer
  await page.getByRole("button", { name: /new link/i }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel(/destination url/i).fill("https://fastapi.tiangolo.com/");
  await drawer.getByLabel(/^title$/i).fill("FastAPI Docs");
  await drawer.getByLabel(/custom alias/i).fill(alias);
  await expect(drawer.getByText(new RegExp(`/${alias} is available`, "i"))).toBeVisible();
  await drawer.getByRole("button", { name: /^create link$/i }).click();

  await expect(page.getByRole("link", { name: `/${alias}` })).toBeVisible();

  // 4. Open the short link (verify 302 Location without leaving local network)
  const redirectRes = await request.get(`/${alias}`, {
    maxRedirects: 0,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
      Referer: "https://github.com/ziad7000/snip-url-shortener",
      "X-Vercel-IP-Country": "US",
    },
  });
  expect(redirectRes.status()).toBe(302);
  expect(redirectRes.headers()["location"]).toBe("https://fastapi.tiangolo.com/");

  // 5. Inspect analytics detail page and see the click recorded
  await page.getByRole("link", { name: `/${alias}` }).click();
  await expect(page).toHaveURL(new RegExp(`/links/${alias}$`));
  await expect(page.getByRole("heading", { name: "Clicks over time" })).toBeVisible();
  await expect(page.getByText("github.com")).toBeVisible();
  await expect(page.getByText("Chrome")).toBeVisible();

  // 6. Disable the link and wait for server confirmation before verifying browser 410 page
  await page.getByRole("button", { name: /^disable$/i }).click();
  await expect(page.getByText(`Disabled /${alias}.`)).toBeVisible();

  const expiredRes = await page.goto(`/${alias}`);
  expect(expiredRes?.status()).toBe(410);
  await expect(page.getByRole("heading", { name: /no longer active/i })).toBeVisible();

  // 7. Visit an unknown short code and verify browser 404 Not Found page renders
  const notFoundRes = await page.goto(`/missing-${unique}`);
  expect(notFoundRes?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: /no short link matches/i })).toBeVisible();
});
