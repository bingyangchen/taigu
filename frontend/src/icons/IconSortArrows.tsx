import { asIcon } from "./IconLayout";

/** An up and a down triangle; a sorted column's header darkens the one it sorts by. */
function IconSortArrows() {
  return (
    <>
      <path data-sort-arrow="asc" d="M12 3l6 7H6z" />
      <path data-sort-arrow="desc" d="M12 21l-6-7h12z" />
    </>
  );
}

export default asIcon(IconSortArrows);
