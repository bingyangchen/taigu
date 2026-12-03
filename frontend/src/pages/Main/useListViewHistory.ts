import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

import { getViewHistory, type ListView, type ViewHistoryEntry } from "./viewHistory";

type SavedViewField = Exclude<keyof ViewHistoryEntry, "position">;

/** Returns the view saved in `field` for the history entry this page opens on. */
export function useSavedView<F extends SavedViewField>(
  field: F,
): ViewHistoryEntry[F] | undefined {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [savedView] = useState(
    () => getViewHistory().get(location, navigationType)?.[field],
  );
  return savedView;
}

/**
 * Saves `view` in `field` for each history entry the page leaves while it stays
 * mounted, and for the last entry when it unmounts, so that going back restores it.
 */
export function useViewSaving<F extends SavedViewField>(
  field: F,
  view: NonNullable<ViewHistoryEntry[F]>,
): void {
  const location = useLocation();
  const [viewHistory] = useState(getViewHistory);
  const lastCommitRef = useRef({ location, view });

  useLayoutEffect(() => {
    const previous = lastCommitRef.current;
    lastCommitRef.current = { location, view };
    if (previous.location.key !== location.key) {
      viewHistory.save(previous.location, { [field]: previous.view });
    }
  });

  useLayoutEffect(
    () => () => {
      const last = lastCommitRef.current;
      viewHistory.save(last.location, { [field]: last.view });
    },
    [field, viewHistory],
  );
}

/** Returns the list view saved for the history entry this page opens on. */
export function useSavedListView(): ListView | undefined {
  return useSavedView("list");
}

/**
 * Saves `listView` for each history entry the page leaves while it stays mounted,
 * and for the last entry when it unmounts, so that going back restores the list.
 */
export function useListViewSaving(listView: ListView): void {
  useViewSaving("list", listView);
}
