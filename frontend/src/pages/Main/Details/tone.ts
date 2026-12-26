import styles from "./tone.module.scss";

/**
 * Takes the value as shown, so one that is rounded to 0 stays neutral. Leave `color` out
 * of the classes used next to this one: which of the two wins depends on the order the
 * stylesheets load in.
 */
export function getToneClass(shownValue: number): string {
  if (shownValue > 0) return styles.up;
  return shownValue < 0 ? styles.down : styles.neutral;
}
