/** "1 station", "3 stations". Pass `many` for an irregular plural. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * A title in the middle of a sentence: "Welcome toast" becomes "welcome toast",
 * while "Q&A" and "DJ set" keep the capitals that belong to the word.
 */
export function inSentence(title: string): string {
  const first = title.split(/\s+/, 1)[0] ?? "";
  if (/[A-Z]/.test(first.slice(1))) return title;
  return title.charAt(0).toLowerCase() + title.slice(1);
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "January" for a "2027-01-20" date; an empty string when the date is not one. */
export function monthName(date: string): string {
  const month = Number(date.slice(5, 7));
  return MONTH_NAMES[month - 1] ?? "";
}
