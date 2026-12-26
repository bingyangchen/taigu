import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const importPages = vi.fn<() => object>();

// Each test loads the module anew, as each document does.
beforeEach(() => {
  vi.resetModules();
  vi.doMock("../pages/loggedInPages", () => importPages());
});

test("renders a page at once after the download", async () => {
  importPages.mockReturnValue({ Market: () => <p>市場頁</p> });
  const { haveLoggedInPagesFailed, loadLoggedInPages, LoggedInPage } = await import(
    "./loggedInPage"
  );

  await expect(loadLoggedInPages()).resolves.toBe(true);

  render(<LoggedInPage name="Market" />);
  expect(screen.getByText("市場頁")).toBeInTheDocument();
  expect(haveLoggedInPagesFailed()).toBe(false);
});

test("does not download again after a download fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  importPages.mockImplementation(() => {
    throw new Error("Failed to fetch dynamically imported module");
  });
  const { haveLoggedInPagesFailed, loadLoggedInPages } = await import("./loggedInPage");

  await expect(loadLoggedInPages()).resolves.toBe(false);
  importPages.mockReturnValue({});

  await expect(loadLoggedInPages()).resolves.toBe(false);
  expect(haveLoggedInPagesFailed()).toBe(true);
  expect(importPages).toHaveBeenCalledTimes(1);
});
