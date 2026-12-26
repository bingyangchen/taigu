import styles from "./tone.module.scss";

/**
 * The color of a rise or a gain, or of a fall or a loss. Takes the value as shown, so
 * one that is rounded to 0 stays neutral.
 */
export function getToneClass(shownValue: number): string {
  if (shownValue > 0) return styles.up;
  return shownValue < 0 ? styles.down : styles.neutral;
}
