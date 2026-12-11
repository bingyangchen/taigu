import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

let staleClicks = 0;

// The body waits past its 50 ms timeout and then clicks whatever 「送出」 is on the
// page, which would be the next test's button if the next test ran.
test.fails(
  "a test times out while it waits",
  async () => {
    const startedAt = Date.now();
    await waitFor(() => expect(Date.now() - startedAt).toBeGreaterThan(200));
    await userEvent.click(screen.getByRole("button", { name: "送出" }));
  },
  50,
);

test("the file's later tests are skipped, so the stale body cannot touch them", async () => {
  render(<button onClick={() => (staleClicks += 1)}>送出</button>);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(staleClicks).toBe(0);
  throw new Error("A test ran after an earlier test of its file timed out");
});
