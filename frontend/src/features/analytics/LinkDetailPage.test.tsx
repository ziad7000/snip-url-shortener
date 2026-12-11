import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/ui";
import { AuthProvider } from "../auth/AuthContext";
import { LinkDetailPage } from "./LinkDetailPage";

function renderDetail(code = "gh-demo") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/links/${code}`]}>
            <Routes>
              <Route path="/links/:code" element={<LinkDetailPage />} />
              <Route path="/dashboard" element={<div>Dashboard</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const sampleLink = {
  id: 1,
  code: "gh-demo",
  short_url: "http://localhost:8000/gh-demo",
  target_url: "https://github.com/ziad7000/snip-url-shortener",
  title: "Portfolio Repo",
  user_id: 1,
  created_at: new Date().toISOString(),
  expires_at: null,
  is_active: true,
  is_expired: false,
  click_count: 14,
};

const sampleAnalytics = {
  code: "gh-demo",
  from_at: new Date(Date.now() - 7 * 86400_000).toISOString(),
  to_at: new Date().toISOString(),
  interval: "day",
  total_clicks: 14,
  all_time_clicks: 14,
  unique_visitors: 9,
  series: [
    { bucket: "2026-12-09T00:00:00Z", clicks: 4 },
    { bucket: "2026-12-10T00:00:00Z", clicks: 6 },
    { bucket: "2026-12-11T00:00:00Z", clicks: 4 },
  ],
  referrers: [{ label: "news.ycombinator.com", count: 10, percentage: 71.4 }],
  browsers: [{ label: "Chrome", count: 11, percentage: 78.6 }],
  operating_systems: [{ label: "Mac OS X", count: 8, percentage: 57.1 }],
  devices: [{ label: "Desktop", count: 12, percentage: 85.7 }],
  countries: [{ label: "US", count: 9, percentage: 64.3 }],
};

describe("LinkDetailPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders chart, breakdowns, and switches range to 24h hourly", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/analytics")) {
        return new Response(JSON.stringify(sampleAnalytics), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify(sampleLink), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDetail();

    await waitFor(() => {
      expect(screen.getByText("Clicks over time")).toBeInTheDocument();
    });
    expect(screen.getByText("news.ycombinator.com")).toBeInTheDocument();
    expect(screen.getByText("Chrome")).toBeInTheDocument();
    expect(screen.getByText("US")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "24h" }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([arg]) => String(arg).includes("interval=hour")),
      ).toBe(true);
    });
  });

  it("shows the empty state with short URL and copy action when there are 0 clicks", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/analytics")) {
        return new Response(
          JSON.stringify({
            ...sampleAnalytics,
            total_clicks: 0,
            all_time_clicks: 0,
            unique_visitors: 0,
            series: [],
            referrers: [],
            browsers: [],
            operating_systems: [],
            devices: [],
            countries: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ...sampleLink, click_count: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDetail();

    await waitFor(() => {
      expect(screen.getByText(/no clicks recorded yet/i)).toBeInTheDocument();
    });
    expect(screen.getByText("http://localhost:8000/gh-demo")).toBeInTheDocument();
  });
});
