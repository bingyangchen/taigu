import { memo, type ReactNode } from "react";

import * as Icons from "../../icons";
import RoundButton from "../RoundButton/RoundButton";
import styles from "./PageHeader.module.scss";

interface Props {
  title: ReactNode;
  /** What the back button does, read out by screen readers and shown on hover. */
  backHint: string;
  onBack: () => void;
  /** Right after the title, such as a live indicator. */
  titleAddon?: ReactNode;
  /** At the row's end; it wraps under the title when the row runs out of room. */
  aside?: ReactNode;
  className?: string;
}

/** A page's top row: a back button and the page's title, as tall as the app's header. */
function PageHeader({ title, backHint, onBack, titleAddon, aside, className }: Props) {
  return (
    <header className={[styles.main, className].filter(Boolean).join(" ")}>
      <RoundButton
        size="l"
        className={styles.back}
        hint_text={backHint}
        onClick={onBack}
      >
        <Icons.IconChevronLeft sideLength="16" />
      </RoundButton>
      <div className={styles.title}>
        <div className={styles.title_text}>
          <h1>{title}</h1>
          {titleAddon}
        </div>
        {aside}
      </div>
    </header>
  );
}

export default memo(PageHeader);
