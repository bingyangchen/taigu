const saveListeners = new Set<(savedEndpoint: string) => void>();

/** For `Api`: tells the reads that are under way that a save to `endpoint` succeeded. */
export function announceSave(endpoint: string): void {
  for (const listener of saveListeners) listener(endpoint);
}

/**
 * Reads data from the backend, and again when a save to one of `saveEndpoints`, or to an
 * endpoint below one, succeeded meanwhile. The backend may have read the data before that
 * save, and showing such an answer would take the user's change off the screen.
 */
export async function readLatest<T>(
  saveEndpoints: string[],
  read: () => Promise<T>,
): Promise<T> {
  let saveCount = 0;
  const countSave = (savedEndpoint: string): void => {
    const isRelated = saveEndpoints.some((endpoint) =>
      `${savedEndpoint}/`.startsWith(`${endpoint}/`),
    );
    if (isRelated) saveCount += 1;
  };
  saveListeners.add(countSave);
  try {
    for (;;) {
      const saveCountBefore = saveCount;
      const answer = await read();
      if (saveCount === saveCountBefore) return answer;
    }
  } finally {
    saveListeners.delete(countSave);
  }
}
