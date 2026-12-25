export function addItem<T extends { id: string | number }>(items: T[], item: T): T[] {
  // A list read before the create was answered may already hold the item.
  return items.some(({ id }) => id === item.id)
    ? items.map((other) => (other.id === item.id ? item : other))
    : [item, ...items];
}
