/**
 * Reads a whole list from the backend to replace the stored one, and reads it again when
 * the stored one changed meanwhile. The answer may come from before a save that succeeded
 * during the read, and storing it would take that save off the screen.
 */
export async function readWholeList<T>(
  read: () => Promise<T>,
  getStoredList: () => unknown,
): Promise<T> {
  const storedList = getStoredList();
  const answer = await read();
  return getStoredList() === storedList
    ? answer
    : await readWholeList(read, getStoredList);
}

/**
 * Puts a created item first, or in place of the item with its `id`: a list read before
 * the create is answered may already hold it.
 */
export function addItem<T extends { id: string | number }>(items: T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((other) => (other.id === item.id ? item : other))
    : [item, ...items];
}
