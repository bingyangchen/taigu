import React, { useEffect, useRef } from "react";

import styles from "./InfiniteScrollSentinel.module.scss";

// Loads the next page before the reader reaches the end of the list.
const PRELOAD_MARGIN = "360px 0px";

interface Props {
  hasMore: boolean;
  onLoadMore: () => void;
}

export default function InfiniteScrollSentinel({
  hasMore,
  onLoadMore,
}: Props): React.ReactElement | null {
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinelElement = sentinelRef.current;
    if (!hasMore || !sentinelElement) return;

    if (!("IntersectionObserver" in window)) {
      onLoadMore();
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) onLoadMore();
      },
      { rootMargin: PRELOAD_MARGIN, threshold: 0 },
    );

    observer.observe(sentinelElement);
    return () => observer.disconnect();
  }, [hasMore, onLoadMore]);

  if (!hasMore) return null;

  return <div ref={sentinelRef} className={styles.sentinel} />;
}
