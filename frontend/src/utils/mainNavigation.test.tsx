import { describe, expect, it } from "vitest";

import { getMainTabAriaCurrent } from "./mainNavigation";

describe("getMainTabAriaCurrent", () => {
  it("marks the tab's own page, with or without a trailing slash", () => {
    expect(getMainTabAriaCurrent("/records", "/records")).toBe("page");
    expect(getMainTabAriaCurrent("/records/", "/records")).toBe("page");
    expect(getMainTabAriaCurrent("/", "/")).toBe("page");
  });

  it("marks a subpage's tab as the current section, not the current page", () => {
    expect(getMainTabAriaCurrent("/market/holding/2330", "/market")).toBe("true");
    expect(getMainTabAriaCurrent("/handling-fee", "/")).toBe("true");
  });

  it("leaves other tabs unmarked", () => {
    expect(getMainTabAriaCurrent("/market", "/records")).toBeUndefined();
    expect(getMainTabAriaCurrent("/market", "/")).toBeUndefined();
  });
});
