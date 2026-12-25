/**
 * Puts a created item first, or in place of the item with its `id`: a list read before
 * the create is answered may already hold it.
 */
export function addItem<T extends { id: string | number }>(items: T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((other) => (other.id === item.id ? item : other))
    : [item, ...items];
}
