import { Component, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router-dom";

import PageError from "./PageError";

interface Props {
  /** Whether an error replaces the whole screen, rather than one page in its layout. */
  isWholeScreen?: boolean;
}

/**
 * The element of a route whose pages PUB-R12 replaces with `PageError` when they throw
 * an error while rendering, until the user moves to another page.
 *
 * React Router's `errorElement` would drop the error on any change of the location,
 * even of its hash alone. A modal that throws also leaves its history entry, whose URL
 * differs only in the hash, so the page would come back without a word about the error.
 */
export default function PageErrorBoundary({ isWholeScreen = false }: Props) {
  const { pathname, search } = useLocation();
  return (
    <ErrorBoundary
      pageUrl={pathname + search}
      fallback={<PageError isWholeScreen={isWholeScreen} />}
    >
      <Outlet />
    </ErrorBoundary>
  );
}

interface ErrorBoundaryProps {
  /** The error stays on the screen until this changes. */
  pageUrl: string;
  fallback: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  pageUrl: string;
  hasError: boolean;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { pageUrl: this.props.pageUrl, hasError: false };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    { pageUrl }: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): ErrorBoundaryState | null {
    return pageUrl === state.pageUrl ? null : { pageUrl, hasError: false };
  }

  override render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}
