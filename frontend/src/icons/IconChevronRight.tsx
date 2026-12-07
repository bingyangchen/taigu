import { asIcon } from "./IconLayout";

interface Props {
  // Centered in a button rather than trailing a row or text.
  centered?: boolean;
}

function IconChevronRight({ centered = false }: Props) {
  // A centered chevron looks off to the side its arms open toward, so a centered
  // glyph sits 1.5 units (1px at 16px) toward its point, as IconChevronLeft's does.
  return (
    <path
      transform={centered ? "translate(1.5 0)" : undefined}
      d="M7.412,24,6,22.588l9.881-9.881a1,1,0,0,0,0-1.414L6.017,1.431,7.431.017l9.862,9.862a3,3,0,0,1,0,4.242Z"
    />
  );
}

export default asIcon(IconChevronRight);
