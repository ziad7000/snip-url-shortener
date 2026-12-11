import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/ui";
import { AuthProvider } from "../auth/AuthContext";
import { DashboardPage } from "./DashboardPage";

function renderDashboard(initialEntry = "/dashboard") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/links/:code" element={<div>Detail page</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const sampleSummary = {
  total_links: 2,
  active_links: 2,
  total_clicks: 145,
  clicks_last_7_days: 42,
  clicks_prev_7_days: 30,
  change_pct: 40.0,
  top_links: [],
};

const sampleList = {
  items: [
    {
      id: 1,
      code: "fastapi-docs",
      short_url: "http://localhost:8000/fastapi-docs",
      target_url: "https://fastapi.tiangolo.com/tutorial/",
      title: "FastAPI Guide",
      user_id: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
      is_active: true,
      is_expired: false,
      click_count: 120,
    },
    {
      id: 2,
      code: "react19",
      short_url: "http://localhost:8000/react19",
      target_url: "https://react.dev/blog",
      title: "React Blog",
      user_id: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
      is_active: false,
      is_expired: false,
      click_count: 25,
    },
  ],
  total: 2,
  page: 1,
  page_size: 15,
  total_pages: 1,
};

describe("DashboardPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders summary metrics and links table and supports status filter", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/analytics/summary")) {
        return new Response(JSON.stringify(sampleSummary), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify(sampleList), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getAllByText("/fastapi-docs").length).toBeGreaterThan(0);
    });
    expect(screen.getByText("145")).toBeInTheDocument();
    expect(screen.getByText("+40% vs prev 7d")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by status/i), "active");

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([arg]) => String(arg).includes("status=active")),
      ).toBe(true);
    });
  });

  it("rolls back optimistic disable when PATCH fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/analytics/summary")) {
        return new Response(JSON.stringify(sampleSummary), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (init?.method === "PATCH") {
        return new Response(
          JSON.stringify({ error: { code: "SERVER_ERROR", message: "Update failed." } }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(sampleList), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDashboard();
    await waitFor(() => {
      expect(screen.getAllByLabelText("Actions for /fastapi-docs").length).toBeGreaterThan(0);
    });

    const actionBtn = screen.getAllByLabelText("Actions for /fastapi-docs")[0];
    if (!actionBtn) throw new Error("Missing action button");
    await user.click(actionBtn);
    await user.click(screen.getByRole("menuitem", { name: /disable link/i }));

    await waitFor(() => {
      expect(screen.getByText("Update failed.")).toBeInTheDocument();
    });
    // Row remains Active after rollback.
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0);
  });

  it("opens create drawer and runs debounced alias availability check", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/analytics/summary")) {
        return new Response(JSON.stringify(sampleSummary), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/links/check-alias")) {
        return new Response(
          JSON.stringify({ alias: "my-launch", available: true, reason: null }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(sampleList), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDashboard();
    await user.click(screen.getByRole("button", { name: /new link/i }));

    const aliasInput = screen.getByLabelText(/custom alias/i);
    await user.type(aliasInput, "my-launch");

    await waitFor(() => {
      expect(screen.getByText(/\/my-launch is available/i)).toBeInTheDocument();
    });
  });
});
