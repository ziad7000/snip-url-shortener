import { beforeEach, describe, expect, it } from "vitest";
import { applyTheme, getInitialTheme } from "./theme";

describe("theme", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("defaults to light and respects persisted preference", () => {
    expect(getInitialTheme()).toBe("light");
    window.localStorage.setItem("snip_theme", "dark");
    expect(getInitialTheme()).toBe("dark");
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
