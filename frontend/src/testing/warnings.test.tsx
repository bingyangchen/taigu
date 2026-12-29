import { configureStore } from "@reduxjs/toolkit";
import { render } from "@testing-library/react";
import { useEffect } from "react";
import { expect, onTestFinished, test, vi } from "vitest";

function WarnsOnUnmount(): null {
  useEffect(() => () => console.error("an error while unmounting"), []);
  return null;
}

test.fails("a console error fails its test", () => {
  console.error("an error");
});

test.fails("a console warning fails its test", () => {
  console.warn("a warning");
});

test.fails("a call to an API that jsdom lacks fails its test", () => {
  window.print();
});

test.fails("a warning printed while the page unmounts fails its test", () => {
  render(<WarnsOnUnmount />);
});

test.fails("a warning printed by the cleanup of a test fails that test", () => {
  onTestFinished(() => console.error("an error while cleaning up"));
});

test("a warning that the test expects does not fail it", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  console.error("an expected error");
  expect(consoleError).toHaveBeenCalledOnce();
});

test("a store does not warn that its state checks are slow", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
  configureStore({ reducer: () => 0 }).dispatch({ type: "test" });
  expect(consoleWarn).not.toHaveBeenCalled();
});
