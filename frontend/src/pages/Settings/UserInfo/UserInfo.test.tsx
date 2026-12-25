import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MD5 from "crypto-js/md5";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { store } from "../../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { getSettingsAvatar, getToasts } from "../../../testing/accountScreens";
import { renderApp } from "../../../testing/app";
import {
  type FetchStub,
  holdAnswer,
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
const AVATAR_FORMAT_MESSAGE = "頭像位置需為 http:// 或 https:// 開頭的網址。";
const CSRF_FAILED_MESSAGE = "無法完成操作，請重新整理後再試一次。";

const user = userEvent.setup({ delay: null });
let backend: FetchStub;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  backend = stubFetch();
  stubLoginState(backend, ACCOUNT);
  backend.on("get", GRAVATAR_ADDRESS, { status: 404 });
  answerUpdate();
});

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

/**
 * The avatar preview above the fields: the decorative image in the nearest element
 * around the avatar field that holds one. Images elsewhere on the page, such as the
 * navigation's avatar or the Gravatar dialog's, sit outside that element.
 */
function getAvatarPreview(): HTMLElement {
  for (
    let element = avatarField().parentElement;
    element;
    element = element.parentElement
  ) {
    const images = within(element).queryAllByRole("presentation", { hidden: true });
    if (images.length === 1) return images[0];
    if (images.length > 1) {
      throw new Error("More than one image around the avatar field");
    }
  }
  throw new Error("No avatar preview around the avatar field");
}

async function replaceText(field: HTMLElement, value: string): Promise<void> {
  await user.clear(field);
  if (value) await user.type(field, value);
}

async function save(): Promise<void> {
  await user.click(screen.getByRole("button", { name: "儲存" }));
}

async function expectErrorToast(text: string): Promise<void> {
  await waitFor(() => expect(getToasts()).toEqual([["alert", text]]));
}

function expectFieldError(field: HTMLElement, text: string): void {
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription(text);
}

function expectNoFieldError(field: HTMLElement): void {
  expect(field).toBeValid();
  expect(field).not.toHaveAccessibleDescription();
}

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

  expectFieldError(avatarField(), AVATAR_FORMAT_MESSAGE);
  expect(avatarField()).toHaveFocus();
  expectInputKept("測試", "ftp://example.com/avatar.png");
  expect(getUpdateBodies()).toEqual([]);
});

test("[ACCT-R9.10] rejects an avatar location over 2,048 characters", async () => {
  const longUrl = "https://example.com/".padEnd(2049, "a");
  await openUserInfo();

  await replaceText(nameField(), "測試");
  fireEvent.change(avatarField(), { target: { value: longUrl } });
  await save();

  expectFieldError(avatarField(), "頭像位置不能超過 2,048 個字。");
  expectInputKept("測試", longUrl);
  expect(getUpdateBodies()).toEqual([]);
});

test("[ACCT-R9.13] saves an avatar location of 2,048 characters as typed", async () => {
  const typedUrl = "https://example.com/".padEnd(2048, "圖");
  await openUserInfo();

  fireEvent.change(avatarField(), { target: { value: typedUrl } });
  await save();

  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(getUpdateBodies()).toEqual([
    { username: ACCOUNT.username, avatar_url: typedUrl },
  ]);
});

test("[ACCT-R9.11] shows an error at each field that breaks its limit", async () => {
  await openUserInfo();

  await replaceText(avatarField(), "avatar.png");
  await replaceText(nameField(), "");
  expectNoFieldError(avatarField());
  expectNoFieldError(nameField());
  await save();

  expectFieldError(avatarField(), AVATAR_FORMAT_MESSAGE);
  expectFieldError(nameField(), NAME_LENGTH_MESSAGE);
  expect(avatarField()).toHaveFocus();
  expect(getToasts()).toEqual([]);
  expectInputKept("", "avatar.png");
  expect(getUpdateBodies()).toEqual([]);

  await replaceText(avatarField(), NEW_AVATAR_URL);

  expectNoFieldError(avatarField());
  expectFieldError(nameField(), NAME_LENGTH_MESSAGE);
});

test("[ACCT-R9.5] saves the name and the avatar location without their surrounding spaces", async () => {
  await openUserInfo();

  await replaceText(nameField(), " 小明 ");
  await replaceText(avatarField(), ` ${NEW_AVATAR_URL} `);
  await save();

  await expectSettingsWith("小明", NEW_AVATAR_URL);
  expect(getUpdateBodies()).toEqual([{ username: "小明", avatar_url: NEW_AVATAR_URL }]);
});

test("[ACCT-R9.3] saves an avatar location of only spaces as blank", async () => {
  await openUserInfo();

  await replaceText(avatarField(), "  ");
  await save();

  await expectSettingsWith(ACCOUNT.username, null);
  expect(getUpdateBodies()).toEqual([{ username: ACCOUNT.username, avatar_url: "" }]);
});

test("shows the save button as busy only while it saves", async () => {
  await openUserInfo();
  const saveButton = screen.getByRole("button", { name: "儲存" });
  const answerRead = holdAnswer(backend, "get", "account/me");
  let reading: Promise<unknown> = Promise.resolve();
  act(() => {
    reading = store.dispatch(fetchAccountInfo());
  });
  expect(saveButton).not.toHaveAttribute("aria-busy");
  await answerRead({ body: ACCOUNT });
  await act(() => reading);

  const answerSave = holdAnswer(backend, "post", "account/update");
  await save();
  expect(saveButton).toHaveAttribute("aria-busy", "true");
  await save();
  await answerSave("network-error");
  await waitFor(() => expect(saveButton).not.toHaveAttribute("aria-busy"));
  expect(getUpdateBodies()).toHaveLength(1);
});

test("[ACCT-R9.12] keeps the input when the backend cannot be reached", async () => {
  backend.on("post", "account/update", "network-error");
  await openUserInfo();

  await replaceText(nameField(), "小明");
  await replaceText(avatarField(), NEW_AVATAR_URL);
  await save();

  await waitFor(() => expect(getToasts()).toEqual([["alert", expect.any(String)]]));
  expectInputKept("小明", NEW_AVATAR_URL);
});

describe("name length", () => {
  test("[ACCT-R9.6] rejects a name of only spaces and keeps the input", async () => {
    await openUserInfo();

    await replaceText(avatarField(), NEW_AVATAR_URL);
    await replaceText(nameField(), "   ");
    await save();

    expectFieldError(nameField(), NAME_LENGTH_MESSAGE);
    expect(nameField()).toHaveFocus();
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

      expectFieldError(nameField(), NAME_LENGTH_MESSAGE);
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
    const answerGravatar = holdAnswer(backend, "get", GRAVATAR_ADDRESS);
    await openUserInfo();

    // Read right after the answer, as ACCT-R10.2 checks the button's absence.
    await answerGravatar({});
    await user.click(screen.getByRole("button", { name: "使用 Gravatar 頭像" }));
    await user.click(await screen.findByRole("button", { name: "套用" }));
    // The sheet has closed once its history entry is gone.
    await waitFor(() => expect(window.location.hash).toBe(""));

    expect(avatarField()).toHaveValue(GRAVATAR_URL);
    expect(getAvatarPreview()).toHaveAttribute("src", GRAVATAR_URL);
    expect(getUpdateBodies()).toEqual([]);

    await save();

    await expectSettingsWith(ACCOUNT.username, GRAVATAR_URL);
    expect(getUpdateBodies()).toEqual([
      { username: ACCOUNT.username, avatar_url: GRAVATAR_URL },
    ]);
  });

  test("[ACCT-R10.2] offers no Gravatar avatar when the Email has none", async () => {
    const answerGravatar = holdAnswer(backend, "get", GRAVATAR_ADDRESS);
    await openUserInfo();

    await answerGravatar({ status: 404 });

    expect(screen.queryByRole("button", { name: "使用 Gravatar 頭像" })).toBeNull();
  });
});

describe("CSRF check", () => {
  const RECOVERABLE = { status: 403, body: { code: "CSRF_TOKEN_RECOVERABLE" } };
  const FAILED = { status: 403, body: { code: "CSRF_FAILED" } };

  beforeEach(() => {
    backend.on("get", "account/csrf-token", {});
  });

  async function saveNewName(): Promise<void> {
    await openUserInfo();
    await replaceText(nameField(), "新名字");
    await save();
  }

  async function expectSaveStopped(): Promise<void> {
    await expectErrorToast(CSRF_FAILED_MESSAGE);
    expectInputKept("新名字", SAVED_AVATAR_URL);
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
