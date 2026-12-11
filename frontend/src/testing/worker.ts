import { onTestFinished, TestRunner } from "vitest";

import type { ComputedTradeRecordState, TradeRecord } from "../types";

/** The app's workers, by the name of their module under `src/workers/`. */
export type AppWorkerName = "tradeRecordWorker" | "histogramChartWorker";

/** Makes a worker's reply to one message the page posts; it may return a promise. */
export type WorkerReplier = (message: unknown) => unknown;

type MessageHandler = (event: MessageEvent) => void;

const workerNameToModule: Record<AppWorkerName, () => Promise<unknown>> = {
  tradeRecordWorker: () => import("../workers/tradeRecordWorker"),
  histogramChartWorker: () => import("../workers/histogramChartWorker"),
};

const workerNameToHandler = new Map<AppWorkerName, Promise<MessageHandler>>();
let lastHandlerLoad: Promise<unknown> = Promise.resolve();

/**
 * The `onmessage` that a worker module sets when it loads. Since jsdom runs it on the
 * page, it sets the page's `onmessage`, so the handler is taken right after the
 * module's first import and the page's own `onmessage` is put back.
 */
async function loadWorkerHandler(name: AppWorkerName): Promise<MessageHandler> {
  const pageHandler = window.onmessage;
  window.onmessage = null;
  try {
    await workerNameToModule[name]();
    const handler = window.onmessage as MessageHandler | null;
    if (handler === null) {
      throw new Error(
        `${name} was imported before testing/worker.ts, which could not take its handler`,
      );
    }
    return handler;
  } finally {
    window.onmessage = pageHandler;
  }
}

function getWorkerHandler(name: AppWorkerName): Promise<MessageHandler> {
  let handler = workerNameToHandler.get(name);
  if (handler === undefined) {
    // One module at a time, since each sets the same `onmessage`.
    handler = lastHandlerLoad.then(() => loadWorkerHandler(name));
    lastHandlerLoad = handler.catch(() => undefined);
    workerNameToHandler.set(name, handler);
  }
  return handler;
}

/**
 * What the app's worker `name` posts for `message`, computed by the worker's own code
 * on the page, since jsdom has no Worker.
 */
export async function runAppWorker(
  name: AppWorkerName,
  message: unknown,
): Promise<unknown> {
  const handler = await getWorkerHandler(name);
  const pagePostMessage = window.postMessage;
  const replies: unknown[] = [];
  window.postMessage = (reply: unknown) => {
    replies.push(reply);
  };
  try {
    handler.call(window, new MessageEvent("message", { data: message }));
  } finally {
    window.postMessage = pagePostMessage;
  }
  if (replies.length !== 1) {
    throw new Error(`${name} posted ${replies.length} replies to one message`);
  }
  return replies[0];
}

/**
 * What the trade records worker posts for `tradeRecords`. Like LocalDatabase, it hands
 * the worker the records newest first, and within a day, the last added first.
 */
export async function computeTradeRecordState(
  tradeRecords: TradeRecord[],
): Promise<ComputedTradeRecordState> {
  const newestFirst = [...tradeRecords].sort(
    (a, b) => b.deal_time.localeCompare(a.deal_time) || b.id - a.id,
  );
  return (await runAppWorker(
    "tradeRecordWorker",
    newestFirst,
  )) as ComputedTradeRecordState;
}

function getWorkerName(url: string | URL): AppWorkerName {
  const name = (Object.keys(workerNameToModule) as AppWorkerName[]).find((candidate) =>
    String(url).includes(candidate),
  );
  if (name === undefined) throw new Error(`The worker stub knows no worker at ${url}`);
  return name;
}

function makeWorkerClass(
  replies: WorkerReplier | Partial<Record<AppWorkerName, WorkerReplier>>,
): typeof Worker {
  return class {
    public onmessage: ((event: { data: unknown }) => void) | null = null;
    private readonly reply: WorkerReplier;

    public constructor(url: string | URL) {
      const name = getWorkerName(url);
      this.reply =
        typeof replies === "function"
          ? replies
          : (replies[name] ?? ((message) => runAppWorker(name, message)));
    }

    public postMessage(message: unknown): void {
      queueMicrotask(() => {
        const reply = this.reply(message);
        if (reply instanceof Promise) {
          void reply.then((data) => this.onmessage?.({ data }));
        } else this.onmessage?.({ data: reply });
      });
    }

    public terminate(): void {}
  } as unknown as typeof Worker;
}

/** The `Worker` a test gets unless it calls `stubWorker`: the app's, or a `beforeAll` stub's. */
let fileWorker = makeWorkerClass({});

/**
 * For `setupTests.ts`: jsdom has no Worker, so every test runs the app's workers on
 * the page, as `stubWorker()` does.
 */
export function installAppWorkers(): void {
  globalThis.Worker = fileWorker;
}

/**
 * Replaces `Worker`, which jsdom lacks. Each worker the page starts answers every
 * message, on a later microtask, with:
 *
 * - `replies(message)`, when `replies` is a function, whichever worker it is;
 * - for a worker named in `replies` (`{ histogramChartWorker: () => [] }`), its
 *   function's reply, and for any other, what the app's own worker posts;
 * - without `replies`, what the app's own worker posts, as every test has by default.
 *
 * Called in a test or `beforeEach`, it lasts until the test ends; called in
 * `beforeAll`, until the file ends.
 */
export function stubWorker(
  replies: WorkerReplier | Partial<Record<AppWorkerName, WorkerReplier>> = {},
): void {
  const workerClass = makeWorkerClass(replies);
  globalThis.Worker = workerClass;
  if (TestRunner.getCurrentTest() === undefined) {
    fileWorker = workerClass;
    return;
  }
  onTestFinished(() => {
    globalThis.Worker = fileWorker;
  });
}
