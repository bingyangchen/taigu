import React from "react";

import * as Icons from "../../icons";
import styles from "./NoticeText.module.scss";

export type Notice = { tone: "error" | "warning"; text: string };

/**
 * - `field`: under a form field.
 * - `inline`: inside a line of text, without a box.
 * - `page`: on its own for a whole page or panel, boxed whatever its tone.
 */
type Placement = "field" | "inline" | "page";

export default function NoticeText({
  notice,
  placement = "field",
  id,
  role,
  className = "",
}: {
  notice: Notice;
  placement?: Placement;
  id?: string;
  role?: React.AriaRole;
  className?: string;
}): React.ReactElement {
  const Tag = placement === "inline" ? "span" : "p";
  return (
    <Tag
      id={id}
      role={role}
      className={[styles.main, styles[notice.tone], styles[placement], className]
        .filter(Boolean)
        .join(" ")}
    >
      <Icons.IconExclamation sideLength={placement === "page" ? "16" : "14"} />
      <span>{notice.text}</span>
    </Tag>
  );
}
