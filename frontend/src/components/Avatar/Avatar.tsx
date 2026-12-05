import { useState } from "react";

import Util from "../../utils/util";
import styles from "./Avatar.module.scss";

interface Props {
  url: string | null | undefined;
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
    <svg
      className={`${styles.main} ${styles.default} ${className}`}
      viewBox="0 0 40 40"
      fill="currentColor"
      role="presentation"
      aria-hidden="true"
    >
      <circle cx="20" cy="16" r="6" />
      <ellipse cx="20" cy="36.5" rx="11.5" ry="10" />
    </svg>
  );
}
