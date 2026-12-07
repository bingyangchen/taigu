import {
  memo,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";

import * as Icons from "../../icons";
import RoundButton from "../RoundButton/RoundButton";
import styles from "./PageHeader.module.scss";

// How far the page scrolls while the header's background fades in, in CSS px.
const BACKGROUND_FADE_DISTANCE = 48;

export type BackHandler = (event: MouseEvent<HTMLButtonElement>) => void;

type Leading =
  | {
      /** Where the back button goes, read out by screen readers and shown on hover. */
      backHint: string;
      onBack: BackHandler;
      leading?: never;
    }
  | {
      /** In place of the back button, such as the logo on a page with nowhere to go back to. */
      leading: ReactNode;
      backHint?: never;
      onBack?: never;
    };

type Props = Leading & {
  title: ReactNode;
  /** Right after the title, such as a live indicator. */
  titleAddon?: ReactNode;
  /** At the row's end; each one takes at least a 44px square. */
  actions?: ReactNode;
  /** For a page that moves focus to its title; the title takes focus only from code. */
  titleRef?: Ref<HTMLHeadingElement>;
  /**
   * The page's own large heading. The header shows its title only once this element
   * starts to slide under the header, and leaves the heading to screen readers.
   */
  titleRevealTargetRef?: RefObject<HTMLElement | null>;
  /**
   * The element whose scrolling fades in the header's background, for a header that is not
   * inside it; by default the nearest scrolling ancestor. Read on every scroll, so it
   * may be set after the header mounts.
   */
  scrollContainerRef?: RefObject<HTMLElement | null>;
  /**
   * In the wide layout, the row lines up with the page's content through
   * `--page-header-max-width` and `--page-header-gutter`. As the page scrolls under the
   * header, the header takes the page's background color, `--page-header-bg`: solid in
   * the narrow layout, frosted in the wide one.
   */
  className?: string;
};

/** A page's top row: a back button, the page's title, and the page's actions. */
function PageHeader({
  backHint,
  onBack,
  leading,
  title,
  titleAddon,
  actions,
  titleRef,
  titleRevealTargetRef,
  scrollContainerRef,
  className,
}: Props) {
  const headerRef = useRef<HTMLElement>(null);

  // Before the first paint, so a page opened partway down, or one whose title waits
  // for its heading, never flashes the wrong state.
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;

    // The nearest scrolling ancestor, which holds the scroll padding below.
    let attachedContainer: HTMLElement | null = null;
    const detachFromScrollContainer = (): void => {
      if (attachedContainer) attachedContainer.style.scrollPaddingTop = "";
      attachedContainer = null;
    };
    const attachToScrollContainer = (): void => {
      if (scrollContainerRef) return;
      const container = getScrollContainer(header);
      if (container === attachedContainer) return;
      detachFromScrollContainer();
      // An element that takes focus scrolls clear of the header, not under it.
      container.style.scrollPaddingTop = "var(--layout-page-header-outer-height)";
      attachedContainer = container;
    };
    const update = (): void => {
      const container = scrollContainerRef
        ? scrollContainerRef.current
        : attachedContainer;
      const scrollTop = Math.max(container?.scrollTop ?? 0, 0);
      // The heading renders after the header, so its ref is still empty on the first
      // run; the title waits for it then too.
      const target = titleRevealTargetRef?.current;
      // Reads before the writes below, so a scroll lays the page out once.
      const isTitleHidden =
        titleRevealTargetRef &&
        (!target ||
          target.getBoundingClientRect().top >= header.getBoundingClientRect().bottom);
      header.style.setProperty(
        "--background-progress",
        String(Math.min(scrollTop / BACKGROUND_FADE_DISTANCE, 1)),
      );
      header.toggleAttribute("data-title-hidden", Boolean(isTitleHidden));
    };

    // Scroll events do not bubble, but a capturing listener on the document hears the
    // scrolling element's, whichever element that is. Only one that can move the page
    // under the header matters, not a list or a chart scrolling inside the page.
    const handleScroll = (event: Event): void => {
      const { target } = event;
      if (scrollContainerRef) {
        if (target === scrollContainerRef.current) update();
        return;
      }
      const scroller = target === document ? document.scrollingElement : target;
      if (!(scroller instanceof HTMLElement) || !scroller.contains(header)) return;
      // The page may switch which ancestor scrolls after the header mounts, as the
      // narrow and the wide layout scroll different elements.
      if (scroller !== attachedContainer) attachToScrollContainer();
      update();
    };
    // A page that switches its scrolling element with the layout does so from a media
    // query listener, which runs after the resize event but before the next frame.
    let resizeFrame = 0;
    const handleResize = (): void => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        attachToScrollContainer();
        update();
      });
    };

    attachToScrollContainer();
    update();
    document.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(resizeFrame);
      detachFromScrollContainer();
    };
  }, [scrollContainerRef, titleRevealTargetRef]);

  return (
    <header
      ref={headerRef}
      className={[styles.main, className].filter(Boolean).join(" ")}
    >
      <div className={styles.row}>
        <div className={styles.leading}>
          {leading ?? (
            <RoundButton
              size="l"
              className={styles.back}
              hint_text={backHint}
              onClick={onBack}
            >
              <Icons.IconChevronLeft sideLength="16" />
            </RoundButton>
          )}
        </div>
        <div
          className={styles.title}
          aria-hidden={titleRevealTargetRef ? true : undefined}
        >
          <h1
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            className={styles.title_text}
          >
            {title}
          </h1>
          {titleAddon}
        </div>
        <div className={styles.actions}>{actions}</div>
      </div>
    </header>
  );
}

export default memo(PageHeader);

function getScrollContainer(element: HTMLElement): HTMLElement {
  // The body's overflow passes to the viewport, so the body itself never scrolls even
  // when its computed overflow says it does.
  for (
    let parent = element.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}
