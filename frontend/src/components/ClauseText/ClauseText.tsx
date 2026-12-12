import styles from "./ClauseText.module.scss";

/**
 * A sentence that wraps between its clauses, so no line starts with punctuation or
 * holds a lone character; a clause wider than the line still wraps inside itself.
 */
export default function ClauseText({ text }: { text: string }) {
  return text.split(/(?<=[，。；：])/u).map((clause, index) => (
    <span key={index} className={styles.clause}>
      {clause}
    </span>
  ));
}
