import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const importPages = vi.fn<() => object>();

beforeEach(() => {
  vi.resetModules();
  vi.doMock("../pages/loggedInPages", () => importPages());
});

test("renders a page at once after the download", async () => {
  importPages.mockReturnValue({ Market: () => <p>市場頁</p> });
  const { hasLoggedInPagesDownloadFailed, loadLoggedInPages, LoggedInPage } =
    await import("./loggedInPage");

  await expect(loadLoggedInPages()).resolves.toBe(true);

  render(<LoggedInPage name="Market" />);
  expect(screen.getByText("市場頁")).toBeInTheDocument();
  expect(hasLoggedInPagesDownloadFailed()).toBe(false);
});

test("does not download again after a download fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  importPages.mockImplementation(() => {
    throw new Error("Failed to fetch dynamically imported module");
  });
  const { hasLoggedInPagesDownloadFailed, loadLoggedInPages } = await import(
    "./loggedInPage"
  );

  await expect(loadLoggedInPages()).resolves.toBe(false);
  importPages.mockReturnValue({});

  await expect(loadLoggedInPages()).resolves.toBe(false);
  expect(hasLoggedInPagesDownloadFailed()).toBe(true);
  expect(importPages).toHaveBeenCalledTimes(1);
});
