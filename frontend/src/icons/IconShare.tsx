import { asIcon } from "./IconLayout";

/** The share button of Safari and Chrome on iOS: a box with an arrow out of its top. */
function IconShare() {
  return (
    <>
      <path d="M12,1a1,1,0,0,1,.707.293l4,4a1,1,0,1,1-1.414,1.414L13,4.414V15a1,1,0,0,1-2,0V4.414L8.707,6.707A1,1,0,0,1,7.293,5.293l4-4A1,1,0,0,1,12,1Z" />
      <path d="M6,9H8a1,1,0,0,1,0,2H6a1,1,0,0,0-1,1v8a1,1,0,0,0,1,1H18a1,1,0,0,0,1-1V12a1,1,0,0,0-1-1H16a1,1,0,0,1,0-2h2a3,3,0,0,1,3,3v8a3,3,0,0,1-3,3H6a3,3,0,0,1-3-3V12A3,3,0,0,1,6,9Z" />
    </>
  );
}

export default asIcon(IconShare);
