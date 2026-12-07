import { asIcon } from "./IconLayout";

function IconChevronLeft() {
  // A centered chevron looks off to the side its arms open toward, so the glyph sits
  // 1.5 units (1px at 16px) toward its point to look centered in its box. Every
  // left chevron sits centered in a button; see IconChevronRight's centered.
  return (
    <path
      transform="translate(-1.5 0)"
      d="M16.752,23.994,6.879,14.121a3,3,0,0,1,0-4.242L16.746.012,18.16,1.426,8.293,11.293a1,1,0,0,0,0,1.414l9.873,9.873Z"
    />
  );
}

export default asIcon(IconChevronLeft);
