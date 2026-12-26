import type { ReactElement } from "react";

type LoggedInPages = typeof import("../pages/loggedInPages");

let pages: LoggedInPages | null = null;
let download: Promise<boolean> | null = null;
let hasFailed = false;

// A failed download is not tried again: once a stylesheet fails to load, Vite takes it as
// loaded the next time, so the pages would draw without their styles.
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

export function hasLoggedInPagesDownloadFailed(): boolean {
  return hasFailed;
}

export function LoggedInPage({ name }: { name: keyof LoggedInPages }): ReactElement {
  if (pages === null) throw new Error(`${name} rendered before its code was loaded`);
  const Page = pages[name];
  return <Page />;
}
