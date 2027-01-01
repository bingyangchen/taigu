// See「沒有新的備份時通知開發者」in docs/specs/architecture/backup.md.

// The secrets, set as docs/guides/operations.md describes.
export interface Env {
  B2_KEY_ID: string;
  B2_APPLICATION_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  TELEGRAM_BACKUP_TOPIC_ID: string;
}

interface B2Authorization {
  authorizationToken: string;
  // B2 returns the buckets that the key is restricted to, and this key has only one.
  apiInfo: { storageApi: { apiUrl: string; allowed: { buckets: [{ id: string }] } } };
}

interface B2FileNames {
  files: { action: string; uploadTimestamp: number }[];
}

// An hour more than the interval of BACKUP_TIMES in backup/schedule.sh.
const MAX_BACKUP_AGE_HOURS = 7;
const MS_PER_HOUR = 60 * 60 * 1000;
// The oldest version that accepts a key that the b2 command-line tool creates for a bucket.
const B2_API_PATH = "b2api/v4";
const B2_AUTHORIZE_URL = `https://api.backblazeb2.com/${B2_API_PATH}/b2_authorize_account`;
// The most that one b2_list_file_names call returns at no extra charge. Backups are hidden a day
// after their upload, so far fewer are listed.
const MAX_FILE_COUNT = 1000;
const REQUEST_TIMEOUT_MS = 30_000;

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const problem = await findProblem(env);
    if (problem !== null) await sendNotification(problem, env);
  },
};

async function findProblem(env: Env): Promise<string | null> {
  let latestUploadTime: number | null;
  try {
    latestUploadTime = await getLatestUploadTime(env);
  } catch (error) {
    return `Could not read the database backups on B2. ${String(error)}`;
  }
  if (
    latestUploadTime !== null &&
    Date.now() - latestUploadTime <= MAX_BACKUP_AGE_HOURS * MS_PER_HOUR
  ) {
    return null;
  }
  const latest =
    latestUploadTime === null
      ? "B2 lists no backup, so the latest one is more than a day old."
      : `The latest one was uploaded at ${formatTaiwanTime(latestUploadTime)}.`;
  return `No database backup was uploaded in the last ${MAX_BACKUP_AGE_HOURS} hours. ${latest}`;
}

async function getLatestUploadTime(env: Env): Promise<number | null> {
  const credentials = btoa(`${env.B2_KEY_ID}:${env.B2_APPLICATION_KEY}`);
  const { authorizationToken, apiInfo } = await requestB2<B2Authorization>(
    B2_AUTHORIZE_URL,
    `Basic ${credentials}`,
  );
  const { apiUrl, allowed } = apiInfo.storageApi;
  const bucketId = allowed.buckets[0].id;
  const query = new URLSearchParams({ bucketId, maxFileCount: String(MAX_FILE_COUNT) });
  const { files } = await requestB2<B2FileNames>(
    `${apiUrl}/${B2_API_PATH}/b2_list_file_names?${query}`,
    authorizationToken,
  );
  const uploadTimes = files
    .filter(({ action }) => action === "upload")
    .map(({ uploadTimestamp }) => uploadTimestamp);
  return uploadTimes.length > 0 ? Math.max(...uploadTimes) : null;
}

async function requestB2<T>(url: string, authorization: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`${new URL(url).pathname} returned HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
}

async function sendNotification(text: string, env: Env): Promise<void> {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        message_thread_id: Number(env.TELEGRAM_BACKUP_TOPIC_ID),
        text,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );
  // Cloudflare then shows the run as failed.
  if (!response.ok) throw new Error(`Telegram returned HTTP ${response.status}`);
}

function formatTaiwanTime(time: number): string {
  // Swedish writes dates as YYYY-MM-DD.
  return new Date(time).toLocaleString("sv-SE", { timeZone: "Asia/Taipei" });
}
