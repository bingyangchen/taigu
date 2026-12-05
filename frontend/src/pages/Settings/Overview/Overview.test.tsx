import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

import { store } from "../../../redux/store";
import {
  ANDROID_CHROME,
  IPAD_CHROME,
  IPAD_SAFARI,
  IPHONE_CHROME,
  IPHONE_FIREFOX,
  IPHONE_INSTAGRAM,
  IPHONE_SAFARI,
  IPHONE_SAFARI_DESKTOP_MODE,
  openInBrowser,
  sendInstallPromptEvent,
} from "../../../testing/appInstall";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import {
  listenForInstallPrompt,
  turnOffInstallPrompt,
} from "../../../utils/appInstall";
import Overview from "./Overview";

vi.mock("../../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { sendRequest: vi.fn() },
}));

const user = userEvent.setup({ delay: null });

beforeAll(() => {
  listenForInstallPrompt();
});

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
});

function renderSettings(): void {
  const router = createMemoryRouter([{ path: "/settings", element: <Overview /> }], {
    initialEntries: ["/settings"],
  });
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
}

function queryInstallRow(): HTMLElement | null {
  return screen.queryByText("安裝 Taigu");
}

/**
 * A settings row takes clicks on the layer in front of its content, and acts once its
 * ripple ends.
 */
async function clickInstallRow(): Promise<void> {
  const layer = screen.getByText("安裝 Taigu").parentElement?.previousElementSibling;
  if (!layer) throw new Error("The install row has no click layer");
  await user.click(layer);
}

async function getFirstStep(): Promise<HTMLElement> {
  const guide = await screen.findByRole("dialog", { name: "加入主畫面" });
  return within(guide).getAllByRole("listitem")[0];
}

test("[INSTALL-R1.2] shows the Safari steps on the iPhone", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderSettings();

  await clickInstallRow();

  const guide = await screen.findByRole("dialog", { name: "加入主畫面" });
  expect(guide).toHaveTextContent("在 Safari 照著做");
  const firstStep = await getFirstStep();
  expect(firstStep).toHaveTextContent("點網址列旁的");
  expect(within(firstStep).getByRole("img", { name: "⋯" })).toBeInTheDocument();
});

test("[INSTALL-R1.3] shows the Safari steps on the iPad", async () => {
  openInBrowser(IPAD_SAFARI);
  renderSettings();

  await clickInstallRow();

  const guide = await screen.findByRole("dialog", { name: "加入主畫面" });
  expect(guide).toHaveTextContent("在 Safari 照著做");
  expect(await getFirstStep()).toHaveTextContent("點右上角的「分享」");
});

test("[INSTALL-R1.4] shows the Chrome steps on the iPhone", async () => {
  openInBrowser(IPHONE_CHROME);
  renderSettings();

  await clickInstallRow();

  const guide = await screen.findByRole("dialog", { name: "加入主畫面" });
  expect(guide).toHaveTextContent("在 Chrome 照著做");
});

test("[INSTALL-R1.5] has no install row where Taigu offers no install", () => {
  openInBrowser(IPHONE_FIREFOX);
  renderSettings();

  expect(screen.getByText("隱私權政策")).toBeInTheDocument();
  expect(queryInstallRow()).not.toBeInTheDocument();
});

test("[INSTALL-R4.1] installs from the settings page after 「不再顯示」", async () => {
  openInBrowser(ANDROID_CHROME);
  turnOffInstallPrompt();
  const prompt = sendInstallPromptEvent();
  renderSettings();

  await clickInstallRow();

  await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
});

test("[INSTALL-R4.2] has no install row in the PWA", () => {
  mockViewport({ ...PHONE_PORTRAIT, isPWA: true });
  openInBrowser(IPHONE_SAFARI);
  renderSettings();

  expect(screen.getByText("隱私權政策")).toBeInTheDocument();
  expect(queryInstallRow()).not.toBeInTheDocument();
});

test("hides the install row once the user installs Taigu from Chrome's dialog", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent("accepted");
  renderSettings();

  await clickInstallRow();

  await waitFor(() => expect(queryInstallRow()).not.toBeInTheDocument());
});

test("keeps the install row when Chrome sends the event again after a cancel", async () => {
  openInBrowser(ANDROID_CHROME);
  const prompt = sendInstallPromptEvent();
  renderSettings();

  await clickInstallRow();
  await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
  // Chrome sends beforeinstallprompt again once the user cancels its install dialog.
  const nextPrompt = sendInstallPromptEvent();
  await clickInstallRow();

  await waitFor(() => expect(nextPrompt).toHaveBeenCalledOnce());
  expect(queryInstallRow()).toBeInTheDocument();
});

test("hides the install row after a cancel when Chrome sends no new event", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderSettings();

  await clickInstallRow();

  // The row stays while the dialog is open, and leaves once no new event comes.
  expect(queryInstallRow()).toBeInTheDocument();
  await waitFor(() => expect(queryInstallRow()).not.toBeInTheDocument(), {
    timeout: 3000,
  });
});

test("[INSTALL-R1.7] has no install row in Chrome on the iPad", () => {
  openInBrowser(IPAD_CHROME);
  renderSettings();

  expect(screen.getByText("隱私權政策")).toBeInTheDocument();
  expect(queryInstallRow()).not.toBeInTheDocument();
});

test("hides the install row when Chrome no longer takes the saved event", async () => {
  openInBrowser(ANDROID_CHROME);
  const prompt = sendInstallPromptEvent();
  prompt.mockRejectedValueOnce(new DOMException("Already used", "InvalidStateError"));
  renderSettings();

  await clickInstallRow();

  await waitFor(() => expect(queryInstallRow()).not.toBeInTheDocument());
});

test("shows the iPhone's Safari steps when Safari asks for the desktop site", async () => {
  openInBrowser(IPHONE_SAFARI_DESKTOP_MODE);
  renderSettings();

  await clickInstallRow();

  expect(await getFirstStep()).toHaveTextContent("點網址列旁的");
});

test("has no install row in Instagram's browser", () => {
  openInBrowser(IPHONE_INSTAGRAM);
  renderSettings();

  expect(screen.getByText("隱私權政策")).toBeInTheDocument();
  expect(queryInstallRow()).not.toBeInTheDocument();
});
