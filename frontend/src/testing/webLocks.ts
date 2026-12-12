/**
 * Gives jsdom the Web Locks API that every browser Taigu supports has and the account
 * session code requires: a request waits until every earlier request for the same
 * name has settled. Only the exclusive mode that the app uses is covered.
 */
export function installWebLocks(): void {
  const nameToLastRequest = new Map<string, Promise<unknown>>();
  const request = <T>(
    name: string,
    callback: (lock: Lock) => Promise<T>,
  ): Promise<T> => {
    const previous = nameToLastRequest.get(name) ?? Promise.resolve();
    const result = previous.then(() => callback({ name, mode: "exclusive" }));
    nameToLastRequest.set(
      name,
      result.catch(() => {}),
    );
    return result;
  };
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
}
