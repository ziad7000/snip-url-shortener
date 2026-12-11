import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/ui";
import { AuthProvider } from "../auth/AuthContext";
import { LandingPage } from "./LandingPage";

function renderLanding() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter>
            <LandingPage />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("LandingPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates bad URLs with specific inline messages", async () => {
    const user = userEvent.setup();
    renderLanding();

    await user.click(screen.getByRole("button", { name: /shorten url/i }));
    expect(screen.getByText(/paste a url to shorten/i)).toBeInTheDocument();

    const input = screen.getByLabelText(/destination url/i);
    await user.type(input, "docs.python.org/3/");
    await user.click(screen.getByRole("button", { name: /shorten url/i }));
    expect(screen.getByText(/include http:\/\/ or https:\/\//i)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, "http://localhost:8000/test");
    await user.click(screen.getByRole("button", { name: /shorten url/i }));
    expect(screen.getByText(/localhost and loopback urls cannot be shortened/i)).toBeInTheDocument();
  });

  it("creates a short link, renders specimen, saves locally, and clears recent links", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 1,
          code: "x9K2mPq",
          short_url: "http://localhost:8000/x9K2mPq",
          target_url: "https://docs.python.org/3/library/asyncio.html",
          title: null,
          user_id: null,
          created_at: new Date().toISOString(),
          expires_at: null,
          is_active: true,
          is_expired: false,
          click_count: 0,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderLanding();
    const input = screen.getByLabelText(/destination url/i);
    await user.type(input, "https://docs.python.org/3/library/asyncio.html");
    await user.click(screen.getByRole("button", { name: /shorten url/i }));

    await waitFor(() => {
      expect(screen.getByRole("region", { name: /shortened link result/i })).toBeInTheDocument();
    });
    expect(screen.getByText("x9K2mPq")).toBeInTheDocument();
    expect(screen.getByText(/stored in this browser only/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /clear all/i }));
    expect(screen.queryByText(/stored in this browser only/i)).not.toBeInTheDocument();
  });

  it("shows a human rate-limit message with countdown on 429", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "RATE_LIMITED", message: "Rate limit exceeded." },
        }),
        {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "35" },
        },
      ),
    );

    renderLanding();
    await user.type(screen.getByLabelText(/destination url/i), "https://fastapi.tiangolo.com/");
    await user.click(screen.getByRole("button", { name: /shorten url/i }));

    await waitFor(() => {
      expect(screen.getByText(/rate limit reached for anonymous links/i)).toBeInTheDocument();
    });
    expect(screen.getByText("35s")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /shorten url/i })).toBeDisabled();
  });
});
