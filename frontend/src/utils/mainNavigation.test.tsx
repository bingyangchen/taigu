import { describe, expect, it } from "vitest";

import { isMainTabActive } from "./mainNavigation";

describe("isMainTabActive", () => {
  it("highlights the tab of its own page, with or without a trailing slash", () => {
    expect(isMainTabActive("/records", "/records")).toBe(true);
    expect(isMainTabActive("/records/", "/records")).toBe(true);
    expect(isMainTabActive("/", "/")).toBe(true);
  });

  it("highlights the tab that a subpage belongs to", () => {
    expect(isMainTabActive("/market/holding/2330", "/market")).toBe(true);
    expect(isMainTabActive("/handling-fee", "/")).toBe(true);
  });

  it("leaves other tabs alone", () => {
    expect(isMainTabActive("/market", "/records")).toBe(false);
    expect(isMainTabActive("/market", "/")).toBe(false);
  });
});
