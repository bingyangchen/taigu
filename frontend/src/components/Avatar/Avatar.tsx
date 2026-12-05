import { useState } from "react";

import { IconUserFill } from "../../icons";
import Util from "../../utils/util";
import styles from "./Avatar.module.scss";

interface Props {
  url: string | null;
  className?: string;
}

export default function Avatar({ url, className = "" }: Props) {
  const imageUrl = Util.validateAndSanitizeUrl(url ?? "");

  // Keyed by URL, so a new URL gets its own attempt to load.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (imageUrl && imageUrl !== failedUrl) {
    return (
      <img
        className={`${styles.main} ${className}`}
        src={imageUrl}
        alt=""
        onError={() => setFailedUrl(imageUrl)}
      />
    );
  }

  // The default avatar when there is no avatar or it fails to load (ACCT-R9, ACCT-R15).
  return (
    <span
      className={`${styles.main} ${styles.default} ${className}`}
      role="presentation"
    >
      <IconUserFill sideLength="100%" />
    </span>
  );
}
