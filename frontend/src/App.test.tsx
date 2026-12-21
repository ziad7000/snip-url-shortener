import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

describe("App", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the shell brand and landing heading", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<App />);
    expect(screen.getByRole("link", { name: /snip home/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /short links with fast redirects/i }),
    ).toBeInTheDocument();
  });
});
