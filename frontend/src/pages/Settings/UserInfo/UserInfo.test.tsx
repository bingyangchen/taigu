import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MD5 from "crypto-js/md5";
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { renderApp } from "../../../testing/app";
import {
  type FetchStub,
  type RecordedRequest,
  type StubbedResponse,
  stubFetch,
} from "../../../testing/fetch";
import { getCurrentPath } from "../../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { Account } from "../../../types";

// A stand-in for the page a logged-out user lands on, which would send requests of
// its own.
vi.mock("../../Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));

const SAVED_AVATAR_URL = "https://example.com/saved-avatar.png";
const NEW_AVATAR_URL = "https://example.com/new-avatar.png";
const ACCOUNT: Account = { ...TEST_ACCOUNT, avatar_url: SAVED_AVATAR_URL };
const GRAVATAR_ADDRESS = `https://www.gravatar.com/avatar/${MD5(ACCOUNT.email).toString()}`;
const NAME_LENGTH_MESSAGE = "名字需為 1 到 64 個字。";
const CSRF_FAILED_MESSAGE = "無法完成操作，請重新整理後再試一次。";

/** The part of Node's `process` that a test uses; the frontend has no Node types. */
interface NodeProcess {
  on: (event: "unhandledRejection", listener: (reason: unknown) => void) => void;
  off: (event: "unhandledRejection", listener: (reason: unknown) => void) => void;
}

const user = userEvent.setup({ delay: null });
let backend: FetchStub;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  backend = stubFetch();
  stubLoginState(backend, ACCOUNT);
  backend.on("get", GRAVATAR_ADDRESS, { status: 404 });
  answerUpdate();
});

/** Saves the account as the backend does, and returns it as `account/me` will. */
function saveAccount(request: RecordedRequest): StubbedResponse {
  const { username, avatar_url } = request.body as Record<string, string>;
  const saved: Account = {
    ...ACCOUNT,
    username: username.trim(),
    avatar_url: avatar_url || null,
  };
  stubLoginState(backend, saved);
  return { body: saved };
}

/** Answers each `account/update` with what `responders` give in turn, then saves. */
function answerUpdate(...responders: StubbedResponse[]): void {
  const remaining = [...responders];
  backend.on("post", "account/update", (request) => {
    return remaining.shift() ?? saveAccount(request);
  });
}

async function openUserInfo(): Promise<void> {
  renderApp("/settings/user-info");
  expect(await screen.findByLabelText("名字")).toHaveValue(ACCOUNT.username);
}

const avatarField = (): HTMLElement => screen.getByLabelText("頭像位置");
const nameField = (): HTMLElement => screen.getByLabelText("名字");

async function replaceText(field: HTMLElement, value: string): Promise<void> {
  await user.clear(field);
  if (value) await user.type(field, value);
}

async function save(): Promise<void> {
  await user.click(screen.getByRole("button", { name: "儲存" }));
}

async function expectErrorToast(text: string): Promise<void> {
  const toastRoot = document.getElementById("toast-root") as HTMLElement;
  expect(await within(toastRoot).findByRole("alert")).toHaveTextContent(text);
}

/** The avatar on the settings page: an image, or the default icon without a `src`. */
function getSettingsAvatar(name: string): HTMLElement {
  const userInfoRow = screen.getByRole("button", { name });
  return within(userInfoRow.parentElement as HTMLElement).getByRole("presentation", {
    hidden: true,
  });
}

/** Waits for the settings page with the account that `name` and `avatarUrl` show. */
async function expectSettingsWith(
  name: string,
  avatarUrl: string | null,
): Promise<void> {
  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(await screen.findByRole("button", { name })).toBeInTheDocument();
  if (avatarUrl === null) expect(getSettingsAvatar(name)).not.toHaveAttribute("src");
  else expect(getSettingsAvatar(name)).toHaveAttribute("src", avatarUrl);
}

function getUpdateBodies(): unknown[] {
  return backend.requestsTo("post", "account/update").map((request) => request.body);
}

/** Still on the page with the input, nothing saved, and still logged in. */
function expectInputKept(name: string, avatarUrl: string): void {
  expect(getCurrentPath()).toBe("/settings/user-info");
  expect(nameField()).toHaveValue(name);
  expect(avatarField()).toHaveValue(avatarUrl);
  expect(screen.queryByText("歡迎頁")).toBeNull();
}

test("[ACCT-R9.2] saves a new avatar and shows it on the settings page", async () => {
  await openUserInfo();

  await replaceText(avatarField(), NEW_AVATAR_URL);
  await save();

  await expectSettingsWith(ACCOUNT.username, NEW_AVATAR_URL);
  expect(getUpdateBodies()).toEqual([
    { username: ACCOUNT.username, avatar_url: NEW_AVATAR_URL },
  ]);
});

test("[ACCT-R9.3] shows the default avatar on the settings page once the avatar is cleared", async () => {
  // The sidebar's and the bottom navigation bar's part is in Main.test.tsx.
  await openUserInfo();

  await replaceText(avatarField(), "");
  await save();

  await expectSettingsWith(ACCOUNT.username, null);
  expect(getUpdateBodies()).toEqual([{ username: ACCOUNT.username, avatar_url: "" }]);
});

test("[ACCT-R9.4] rejects an avatar location that is not an http or https URL", async () => {
  await openUserInfo();

  await replaceText(nameField(), "測試");
  await replaceText(avatarField(), "ftp://example.com/avatar.png");
  await save();

  await expectErrorToast("無效的頭像 URL，請檢查格式是否正確");
  expectInputKept("測試", "ftp://example.com/avatar.png");
  expect(getUpdateBodies()).toEqual([]);
});

test("[ACCT-R9.5] saves the name without its surrounding spaces", async () => {
  await openUserInfo();

  await replaceText(nameField(), " 小明 ");
  await save();

  await expectSettingsWith("小明", SAVED_AVATAR_URL);
  expect(getUpdateBodies()).toEqual([
    { username: "小明", avatar_url: SAVED_AVATAR_URL },
  ]);
});

describe("name length", () => {
  test("[ACCT-R9.6] rejects a name of only spaces and keeps the input", async () => {
    await openUserInfo();

    await replaceText(avatarField(), NEW_AVATAR_URL);
    await replaceText(nameField(), "   ");
    await save();

    await expectErrorToast(NAME_LENGTH_MESSAGE);
    expectInputKept("   ", NEW_AVATAR_URL);
    expect(getUpdateBodies()).toEqual([]);
  });

  // Counted in characters, so an emoji that takes two UTF-16 code units counts once.
  test.each(["字".repeat(65), "😀".repeat(65)])(
    "[ACCT-R9.7] rejects a name of 65 characters and keeps the input (%s)",
    async (name) => {
      await openUserInfo();

      fireEvent.change(nameField(), { target: { value: name } });
      await save();

      await expectErrorToast(NAME_LENGTH_MESSAGE);
      expectInputKept(name, SAVED_AVATAR_URL);
      expect(getUpdateBodies()).toEqual([]);
    },
  );

  test.each(["字", "😀".repeat(64)])(
    "[ACCT-R9.8] saves a name of 1 or 64 characters and shows it whole (%s)",
    async (name) => {
      await openUserInfo();

      fireEvent.change(nameField(), { target: { value: name } });
      await save();

      await expectSettingsWith(name, SAVED_AVATAR_URL);
      expect(getUpdateBodies()).toEqual([
        { username: name, avatar_url: SAVED_AVATAR_URL },
      ]);
    },
  );
});

describe("Gravatar", () => {
  const GRAVATAR_URL = `${GRAVATAR_ADDRESS}?d=404&s=128`;

  test("[ACCT-R10.1] puts the Gravatar avatar in the field and saves it only on save", async () => {
    backend.on("get", GRAVATAR_ADDRESS, {});
    await openUserInfo();

    await user.click(await screen.findByRole("button", { name: "使用 Gravatar 頭像" }));
    await user.click(await screen.findByRole("button", { name: "套用" }));
    // The sheet has closed once its history entry is gone.
    await waitFor(() => expect(window.location.hash).toBe(""));

    expect(avatarField()).toHaveValue(GRAVATAR_URL);
    const previewSources = [...document.querySelectorAll("img")].map((image) =>
      image.getAttribute("src"),
    );
    expect(previewSources).toEqual([GRAVATAR_URL]);
    expect(getUpdateBodies()).toEqual([]);

    await save();

    await expectSettingsWith(ACCOUNT.username, GRAVATAR_URL);
    expect(getUpdateBodies()).toEqual([
      { username: ACCOUNT.username, avatar_url: GRAVATAR_URL },
    ]);
  });

  test("[ACCT-R10.2] offers no Gravatar avatar when the Email has none", async () => {
    await openUserInfo();

    await waitFor(() =>
      expect(backend.requestsTo("get", GRAVATAR_ADDRESS)).toHaveLength(1),
    );
    // Lets the page read the answer.
    await act(async () => {});

    expect(screen.queryByRole("button", { name: "使用 Gravatar 頭像" })).toBeNull();
  });
});

describe("CSRF check", () => {
  const RECOVERABLE = { status: 403, body: { code: "CSRF_TOKEN_RECOVERABLE" } };
  const FAILED = { status: 403, body: { code: "CSRF_FAILED" } };
  let saveRejections: unknown[];

  beforeEach(() => {
    backend.on("get", "account/csrf-token", {});
    saveRejections = collectUnhandledRejections();
  });

  /**
   * The save button's handler leaves a failed save's rejection unhandled, which the
   * browser only logs, so the tests whose save fails take it here instead of failing
   * as Vitest fails on any unhandled rejection. A listener of the test's own keeps
   * Vitest from reporting them.
   */
  function collectUnhandledRejections(): unknown[] {
    const rejections: unknown[] = [];
    const nodeProcess = (globalThis as unknown as { process: NodeProcess }).process;
    const collect = (reason: unknown): void => {
      rejections.push(reason);
    };
    nodeProcess.on("unhandledRejection", collect);
    onTestFinished(() => {
      nodeProcess.off("unhandledRejection", collect);
    });
    return rejections;
  }

  async function saveNewName(): Promise<void> {
    await openUserInfo();
    await replaceText(nameField(), "新名字");
    await save();
  }

  async function expectSaveStopped(): Promise<void> {
    await expectErrorToast(CSRF_FAILED_MESSAGE);
    expectInputKept("新名字", SAVED_AVATAR_URL);
    await waitFor(() => expect(saveRejections).toHaveLength(1));
    // `unwrap()` rejects with the thunk's serialized error.
    expect(saveRejections[0]).toMatchObject({
      name: "ApiError",
      message: CSRF_FAILED_MESSAGE,
    });
  }

  test("[ACCT-R16.1, ACCT-R16.2] gets a new CSRF token and saves the name with one retry", async () => {
    answerUpdate(RECOVERABLE);

    await saveNewName();

    await expectSettingsWith("新名字", SAVED_AVATAR_URL);
    expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
    expect(getUpdateBodies()).toHaveLength(2);
  });

  test("[ACCT-R16.3] stops without a retry when the origin check fails", async () => {
    answerUpdate(FAILED);

    await saveNewName();

    await expectSaveStopped();
    expect(backend.requestsTo("get", "account/csrf-token")).toEqual([]);
    expect(getUpdateBodies()).toHaveLength(1);
  });

  test("[ACCT-R16.4] stops after one retry that fails the CSRF check again", async () => {
    answerUpdate(RECOVERABLE, RECOVERABLE);

    await saveNewName();

    await expectSaveStopped();
    expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
    expect(getUpdateBodies()).toHaveLength(2);
  });

  test("[ACCT-R16.5] stops without a retry when getting a new CSRF token fails to connect", async () => {
    answerUpdate(RECOVERABLE);
    backend.on("get", "account/csrf-token", "network-error");

    await saveNewName();

    await expectSaveStopped();
    expect(getUpdateBodies()).toHaveLength(1);
  });

  test.each([
    ["a CSRF failure", FAILED],
    // As an older backend answered, without a JSON body.
    [
      "an unknown reason",
      { status: 403, body: "Forbidden", headers: { "Content-Type": "text/html" } },
    ],
  ])("[ACCT-R16.9] stops without a retry for %s", async (_reason, response) => {
    answerUpdate(response);

    await saveNewName();

    await expectSaveStopped();
    expect(backend.requestsTo("get", "account/csrf-token")).toEqual([]);
    expect(getUpdateBodies()).toHaveLength(1);
  });
});
