/** Finds a row by the letters it starts with, as they are typed. */

/** A pause longer than this, in ms, starts a new word. */
const PAUSE = 700;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export class TypeAhead {
  private word = "";
  private last = -Infinity;

  /** Whether a key puts a letter down. */
  static writes({ key, ctrlKey, metaKey, altKey }: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
    return !ctrlKey && !metaKey && !altKey && Array.from(key).length === 1;
  }

  /** Whether a space now would be part of a word. */
  isTyping(now: number): boolean {
    return this.word !== "" && now - this.last < PAUSE;
  }

  /** The row that `key` leads to from the row `from`, or -1. The same letter again and again goes through all that start with it. */
  find(key: string, rows: readonly string[], from: number, now: number): number {
    this.word = this.isTyping(now) ? this.word + plain(key) : plain(key);
    this.last = now;
    const { word } = this;
    const isOneLetter = Array.from(word).every((letter) => letter === word[0]);
    const wanted = isOneLetter ? word[0] : word;
    // A longer word may still be the row it is on.
    const start = isOneLetter ? from + 1 : Math.max(from, 0);
    for (let i = 0; i < rows.length; i++) {
      const at = (start + i) % rows.length;
      if (plain(rows[at]).startsWith(wanted)) return at;
    }
    return -1;
  }
}
