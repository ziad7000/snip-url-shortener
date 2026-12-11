import { render, screen } from "@testing-library/react";
import { App } from "./App";

describe("App", () => {
  it("renders the shell brand and landing heading", () => {
    render(<App />);
    expect(screen.getByRole("link", { name: /snip home/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /short links with fast redirects/i }),
    ).toBeInTheDocument();
  });
});
