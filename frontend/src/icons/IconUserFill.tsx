import { asIcon } from "./IconLayout";

// Drawn for a circular frame: the frame crops the shoulders.
function IconUserFill() {
  return (
    <>
      <circle cx="12" cy="9.6" r="3.6" />
      <ellipse cx="12" cy="21.9" rx="6.9" ry="6" />
    </>
  );
}

export default asIcon(IconUserFill);
