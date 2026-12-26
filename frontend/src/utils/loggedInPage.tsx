import type { ReactElement } from "react";

type LoggedInPages = typeof import("../pages/loggedInPages");

let pages: LoggedInPages | null = null;
let download: Promise<boolean> | null = null;
let hasFailed = false;

/**
 * Downloads the pages behind the login check, once per document, and resolves to
 * whether they are ready. A failed download stays failed until the document loads
 * again (ACCT-R18). Another `import()` could not be trusted: when a stylesheet fails to
 * load, Vite leaves its `<link>` in the head and takes it as loaded the next time, so
 * the pages would draw without their styles.
 */
export function loadLoggedInPages(): Promise<boolean> {
  download ??= import("../pages/loggedInPages").then(
    (module) => {
      pages = module;
      return true;
    },
    (error) => {
      console.error("Could not load the pages behind the login check:", error);
      hasFailed = true;
      return false;
    },
  );
  return download;
}

/** Whether only loading the document again can get the pages. */
export function haveLoggedInPagesFailed(): boolean {
  return hasFailed;
}

/**
 * A page behind the login check. The check lets the router draw it only after
 * `loadLoggedInPages`, so it renders at once instead of suspending.
 */
export function LoggedInPage({ name }: { name: keyof LoggedInPages }): ReactElement {
  if (pages === null) throw new Error(`${name} rendered before its code was loaded`);
  const Page = pages[name];
  return <Page />;
}
