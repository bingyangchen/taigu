import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Link } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import Modal from "../../components/Modal/Modal";
import TradeRecordEditor from "../../components/TradeRecordEditor/TradeRecordEditor";
import { TEST_ACCOUNT } from "../../testing/account";
import { openAdmin } from "../../testing/admin";
import { renderApp } from "../../testing/app";
import { stubAppBackend, waitForMainStartup } from "../../testing/mainStartup";
import { recordPageExits } from "../../testing/pageExit";
import { getCurrentLocation, getCurrentPath, pressBack } from "../../testing/router";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import { rememberReturnUrl } from "../../utils/returnUrl";
import { MODAL_HASH } from "../../utils/router";
import Dashboard from "../Main/Dashboard/Dashboard";
import Market from "../Main/Market/Market";
import Records from "../Main/Records/Records";

const { throwError } = vi.hoisted(() => ({
  throwError: (): never => {
    throw new Error("Cannot read properties of undefined");
  },
}));

vi.mock("../../components/TradeRecordEditor/TradeRecordEditor", () => ({
  default: function EditorThatFailsLater() {
    const [hasFailed, setHasFailed] = useState(false);
    if (hasFailed) throwError();
    return (
      <Modal title="新增交易紀錄" noFooter>
        <input aria-label="股數" />
        <button onClick={() => setHasFailed(true)}>輸入資料</button>
      </Modal>
    );
  },
}));

vi.mock("../../utils/returnUrl", { spy: true });

// Stand-ins for the pages; `Main` and `Settings`, which stay around them, are real.
vi.mock("../Admin/Subscriptions/Subscriptions", () => ({
  default: () => <p>訂閱頁</p>,
}));
vi.mock("../Admin/Usage/Usage", () => ({ default: throwError }));
vi.mock("../Login/Login", () => ({ default: throwError }));
vi.mock("../Main/Dashboard/Dashboard", () => ({ default: vi.fn() }));
vi.mock("../Main/Details/Details", () => ({
  default: function DetailsWithEditor() {
    const [isOpen, setIsOpen] = useState(false);
    return (
      <>
        <button onClick={() => setIsOpen(true)}>新增這檔股票的紀錄</button>
        {isOpen && <TradeRecordEditor hideModal={() => setIsOpen(false)} />}
      </>
    );
  },
}));
vi.mock("../Main/Market/Market", () => ({ default: vi.fn() }));
vi.mock("../Main/Records/Records", () => ({ default: vi.fn() }));
vi.mock("../Settings/DataControls/DataControls", () => ({ default: throwError }));
vi.mock("../Settings/Overview/Overview", () => ({ default: () => <p>設定頁</p> }));
vi.mock("../Welcome/Welcome", () => ({ default: () => <Link to="/login">登入</Link> }));

const user = userEvent.setup({ delay: null });

beforeEach(() => {
  mockViewport(DESKTOP);
  vi.mocked(Dashboard).mockImplementation(() => <p>儀表板</p>);
  vi.mocked(Market).mockImplementation(() => <p>市場頁</p>);
  vi.mocked(Records).mockImplementation(throwError);

  // React logs the errors that these pages throw.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function expectErrorScreen({ hasHomeLink = true, isUnderWindow = false } = {}) {
  // An open window hides the page under it from assistive technology.
  const hidden = isUnderWindow;

  expect(
    await screen.findByRole("heading", { level: 1, name: "頁面無法顯示", hidden }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      (_, element) =>
        element?.textContent ===
        "Taigu 發生錯誤，已儲存的資料不受影響。如果重新整理後還是無法顯示，請寄信到 taigu.tw@gmail.com。",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "taigu.tw@gmail.com", hidden }),
  ).toHaveAttribute("href", "mailto:taigu.tw@gmail.com");
  expect(screen.getByRole("button", { name: "重新整理", hidden })).toBeInTheDocument();
  expect(screen.queryAllByRole("link", { name: "返回首頁", hidden })).toHaveLength(
    hasHomeLink ? 1 : 0,
  );
}

test.each([
  ["narrow", PHONE_PORTRAIT],
  ["wide", DESKTOP],
])(
  "[PUB-R12.1] keeps the navigation around a page that fails in the %s layout",
  async (_, viewport) => {
    mockViewport(viewport);
    stubAppBackend({ loggedInAs: TEST_ACCOUNT });
    renderApp("/");
    expect(await screen.findByText("儀表板", { selector: "p" })).toBeInTheDocument();
    await waitForMainStartup();
    const mainMenu = within(screen.getByRole("navigation", { name: "主選單" }));

    await user.click(mainMenu.getByRole("link", { name: "歷史紀錄" }));

    await expectErrorScreen();
    expect(getCurrentPath()).toBe("/records");

    await user.click(mainMenu.getByRole("link", { name: "市場" }));

    expect(await screen.findByText("市場頁")).toBeInTheDocument();
    expect(getCurrentPath()).toBe("/market");
    expect(
      screen.queryByRole("heading", { name: "頁面無法顯示" }),
    ).not.toBeInTheDocument();
  },
);

test("[PUB-R12.2] keeps the settings header and its title around a page that fails", async () => {
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/settings/data-controls");
  await expectErrorScreen();
  expect(getCurrentPath()).toBe("/settings/data-controls");
  expect(screen.getByRole("heading", { name: "資料控制" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "回帳號與設定" }));

  expect(await screen.findByText("設定頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/settings");
});

test("[PUB-R12.3] replaces the whole screen when the login page fails", async () => {
  stubAppBackend({ loggedInAs: null });
  renderApp("/welcome");

  await user.click(await screen.findByRole("link", { name: "登入" }));

  await expectErrorScreen();
  expect(getCurrentPath()).toBe("/login");
  expect(screen.getByRole("main")).toHaveTextContent(
    /^頁面無法顯示Taigu 發生錯誤，已儲存的資料不受影響。如果重新整理後還是無法顯示，請寄信到 taigu\.tw@gmail\.com。返回首頁重新整理$/u,
  );

  await pressBack();

  expect(await screen.findByRole("link", { name: "登入" })).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/welcome");
});

test("replaces the whole screen when the login check before a page fails", async () => {
  vi.mocked(rememberReturnUrl).mockImplementationOnce(throwError);
  stubAppBackend({ loggedInAs: null });
  renderApp("/records");

  await expectErrorScreen();
  expect(getCurrentPath()).toBe("/records");
  expect(screen.queryByRole("navigation", { name: "主選單" })).not.toBeInTheDocument();
});

test("[PUB-R12.4] reloads the failed page with its parameters", async () => {
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/records?sid=2330");
  await expectErrorScreen();
  await waitForMainStartup();
  const pageExits = recordPageExits();

  await user.click(screen.getByRole("button", { name: "重新整理" }));

  expect(pageExits).toEqual([`${window.location.origin}/records?sid=2330`]);
});

test("[PUB-R12.5] offers only a reload when the dashboard fails", async () => {
  vi.mocked(Dashboard).mockImplementation(throwError);
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/");

  await expectErrorScreen({ hasHomeLink: false });
  await waitForMainStartup();
});

test("[PUB-R12.6] loads the app again when returning to the home page", async () => {
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/records");
  await expectErrorScreen();
  await waitForMainStartup();
  const pageExits = recordPageExits();

  await user.click(screen.getByRole("link", { name: "返回首頁" }));

  expect(pageExits).toEqual([`${window.location.origin}/`]);
});

/** Opens a window on the page at `path` and makes it throw an error. */
async function failInWindow(path: string, openButton: string | RegExp): Promise<void> {
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp(path);
  const button = await screen.findByRole("button", { name: openButton });
  await waitForMainStartup();
  await user.click(button);
  await waitFor(() => expect(getCurrentLocation().hash).toBe(MODAL_HASH));

  await user.click(screen.getByRole("button", { name: "輸入資料" }));

  // The window leaves its history entry only after the error has replaced it.
  await waitFor(() => expect(getCurrentLocation().hash).toBe(""));
}

test("[PUB-R12.7] replaces the whole screen when a window opened from the sidebar fails", async () => {
  await failInWindow("/market", /^新增/u);

  await expectErrorScreen();
  expect(getCurrentPath()).toBe("/market");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "主選單" })).not.toBeInTheDocument();
});

test("[PUB-R12.8] replaces the page when a window opened from it fails", async () => {
  await failInWindow("/market/2330", "新增這檔股票的紀錄");

  await expectErrorScreen();
  expect(getCurrentPath()).toBe("/market/2330");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "主選單" })).toBeInTheDocument();
});

test("[PUB-R12.9] shows the page again once the parameters that made it fail are gone", async () => {
  vi.mocked(Records).mockImplementation(() =>
    window.location.search ? throwError() : <p>歷史紀錄頁</p>,
  );
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/records?sid=2330");
  await expectErrorScreen();
  await waitForMainStartup();

  await user.click(screen.getByRole("link", { name: "歷史紀錄" }));

  expect(await screen.findByText("歷史紀錄頁")).toBeInTheDocument();
  expect(getCurrentLocation()).toMatchObject({ pathname: "/records", search: "" });
});

test("[PUB-R12.10] keeps the admin navigation around a page that fails", async () => {
  openAdmin("/admin/usage");
  await expectErrorScreen();
  const navigation = within(screen.getByRole("navigation", { name: "後台" }));

  await user.click(navigation.getByRole("link", { name: "訂閱" }));

  expect(await screen.findByText("訂閱頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/admin/subscriptions");
});

test("[PUB-R12.11] keeps a window opened from the sidebar when the page under it fails", async () => {
  let failPage = (): void => {};
  vi.mocked(Market).mockImplementation(function MarketThatFailsLater() {
    const [hasFailed, setHasFailed] = useState(false);
    failPage = () => setHasFailed(true);
    return hasFailed ? throwError() : <p>市場頁</p>;
  });
  stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/market");
  const addButton = await screen.findByRole("button", { name: /^新增/u });
  await waitForMainStartup();
  await user.click(addButton);
  await user.type(await screen.findByLabelText("股數"), "1000");

  act(failPage);

  await expectErrorScreen({ isUnderWindow: true });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(screen.getByLabelText("股數")).toHaveValue("1000");
  expect(screen.getByLabelText("主選單")).toBeInTheDocument();
});
