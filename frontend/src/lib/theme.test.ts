import { beforeEach, describe, expect, it } from "vitest";
import { applyTheme, getInitialTheme } from "./theme";

describe("theme", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("defaults to dark and respects persisted preference", () => {
    expect(getInitialTheme()).toBe("dark");
    window.localStorage.setItem("snip_theme", "light");
    expect(getInitialTheme()).toBe("light");
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
