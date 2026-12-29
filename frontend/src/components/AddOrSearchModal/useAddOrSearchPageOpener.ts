import { useNavigate } from "react-router-dom";

import { type AddOrSearchModalName, makeAddOrSearchPath } from "./addOrSearchPath";

/** Opens the page in every layout; `useAddOrSearchOpener` opens a modal in the wide one. */
export function useAddOrSearchPageOpener(
  defaultSid?: string,
): (name: AddOrSearchModalName, options?: { replace?: boolean }) => void {
  const navigate = useNavigate();
  return (name, { replace } = {}) => {
    if (name === "search") {
      // The search page focuses its field, and iOS opens the keyboard only if that
      // happens while the tap is handled; see 「螢幕鍵盤」 in
      // docs/specs/architecture/frontend-ui.md.
      navigate(makeAddOrSearchPath(name), { replace, flushSync: true });
      return;
    }
    navigate(makeAddOrSearchPath(name, defaultSid), { replace });
  };
}
