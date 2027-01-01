import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import worker, { type Env } from "./index";

const NOW = Date.parse("2027-01-01T09:00:00+08:00");
const HOUR = 60 * 60 * 1000;
const ENV: Env = {
  B2_KEY_ID: "key-id",
  B2_APPLICATION_KEY: "application-key",
  TELEGRAM_BOT_TOKEN: "bot-token",
  TELEGRAM_CHAT_ID: "42",
  TELEGRAM_BACKUP_TOPIC_ID: "7",
};
const AUTHORIZATION = {
  authorizationToken: "session-token",
  apiInfo: {
    storageApi: {
      apiUrl: "https://api004.example",
      allowed: { buckets: [{ id: "bucket-id" }] },
    },
  },
};

type Handler = () => Response | Promise<Response>;

interface Responses {
  authorize: Handler;
  list: Handler;
  telegram: Handler;
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function respond(responses: Partial<Responses>): void {
  const { authorize, list, telegram }: Responses = {
    authorize: () => Response.json(AUTHORIZATION),
    list: () => Response.json({ files: [] }),
    telegram: () => Response.json({ ok: true }),
    ...responses,
  };
  fetchMock.mockImplementation(async (input) => {
    const { hostname, pathname } = new URL(String(input));
    if (hostname === "api.telegram.org") return telegram();
    return pathname.endsWith("/b2_authorize_account") ? authorize() : list();
  });
}

function listBackups(...agesInHours: number[]): Handler {
  const files = agesInHours.map((age) => ({
    action: "upload",
    uploadTimestamp: NOW - age * HOUR,
  }));
  return () => Response.json({ files });
}

function getNotifications(): { url: string; body: Record<string, unknown> }[] {
  return fetchMock.mock.calls
    .map(([input, init]) => ({ url: String(input), body: init?.body }))
    .filter(({ url }) => url.startsWith("https://api.telegram.org/"))
    .map(({ url, body }) => ({ url, body: JSON.parse(String(body)) }));
}

describe("scheduled", () => {
  test("sends nothing when a backup was uploaded in the last 7 hours", async () => {
    respond({ list: listBackups(18.5, 6.5, 12.5) });
    await worker.scheduled(null, ENV);
    expect(getNotifications()).toEqual([]);
  });

  test("lists the files of the bucket that the key is restricted to", async () => {
    respond({ list: listBackups(1) });
    await worker.scheduled(null, ENV);
    const [authorizeCall, listCall] = fetchMock.mock.calls;
    expect(authorizeCall[1]?.headers).toEqual({
      Authorization: `Basic ${btoa("key-id:application-key")}`,
    });
    const url = new URL(String(listCall[0]));
    expect(url.origin).toBe("https://api004.example");
    expect(url.searchParams.get("bucketId")).toBe("bucket-id");
    expect(listCall[1]?.headers).toEqual({ Authorization: "session-token" });
  });

  test("notifies when the latest backup is older than 7 hours", async () => {
    respond({ list: listBackups(18.5, 12.5) });
    await worker.scheduled(null, ENV);
    expect(getNotifications()).toEqual([
      {
        url: "https://api.telegram.org/botbot-token/sendMessage",
        body: {
          chat_id: "42",
          message_thread_id: 7,
          text: "No database backup was uploaded in the last 7 hours. The latest one was uploaded at 2026-12-31 20:30:00.",
        },
      },
    ]);
  });

  test("notifies when every backup is hidden", async () => {
    respond({ list: listBackups() });
    await worker.scheduled(null, ENV);
    expect(getNotifications()[0].body.text).toMatch(
      /^No database backup .* B2 lists no backup/,
    );
  });

  test("does not take other listed entries for backups", async () => {
    respond({
      list: () =>
        Response.json({ files: [{ action: "start", uploadTimestamp: NOW - HOUR }] }),
    });
    await worker.scheduled(null, ENV);
    expect(getNotifications()).toHaveLength(1);
  });

  test.each<[string, Partial<Responses>, string]>([
    [
      "refuses the key",
      { authorize: () => new Response(null, { status: 401 }) },
      "b2_authorize_account returned HTTP 401",
    ],
    [
      "fails to list the files",
      { list: () => new Response(null, { status: 503 }) },
      "b2_list_file_names returned HTTP 503",
    ],
    [
      "cannot be reached",
      { authorize: () => Promise.reject(new Error("Network connection lost.")) },
      "Network connection lost.",
    ],
  ])("notifies when B2 %s", async (_, responses, reason) => {
    respond(responses);
    await worker.scheduled(null, ENV);
    const notifications = getNotifications();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].body.text).toContain("Could not read the database backups");
    expect(notifications[0].body.text).toContain(reason);
  });

  test("fails the run when Telegram refuses the notification", async () => {
    respond({ telegram: () => new Response(null, { status: 403 }) });
    await expect(worker.scheduled(null, ENV)).rejects.toThrow(
      "Telegram returned HTTP 403",
    );
  });
});
