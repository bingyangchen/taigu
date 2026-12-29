/// <reference types="vitest/jsdom" />
/* global jsdom -- the jsdom instance that Vitest's jsdom environment exposes */
import { beforeEach, onTestFinished } from "vitest";

/**
 * Fails every test that prints a warning: a `console.error`, a `console.warn`, or an
 * error of jsdom's, such as a call to an API it does not implement. A test that expects
 * one mocks the console method, as `vi.spyOn(console, "error").mockImplementation(…)`.
 */
export function failOnWarnings(): void {
  let warnings: string[] = [];
  for (const level of ["error", "warn"] as const) {
    const print = console[level];
    console[level] = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
      print(...args);
    };
  }

  // jsdom prints its errors to the console of Node.js, not to the test's.
  if (typeof window !== "undefined") {
    jsdom.virtualConsole.on("jsdomError", (error: Error) => {
      warnings.push(error.message);
    });
  }

  // Vitest runs these callbacks after every `afterEach`, the one registered first last,
  // so this one also sees the warnings that the test's cleanup prints.
  beforeEach(() => {
    onTestFinished(() => {
      const printed = warnings;
      warnings = [];
      if (printed.length > 0) {
        throw new Error(`The test printed warnings:\n${printed.join("\n")}`);
      }
    });
  });
}
