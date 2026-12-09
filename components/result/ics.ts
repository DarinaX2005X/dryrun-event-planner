/** One event read back from an iCalendar file. */
export interface IcsEvent {
  uid: string;
  summary: string;
  /** YYYY-MM-DD for all-day entries, YYYY-MM-DDTHH:MM for timed ones. */
  start: string;
  end: string;
  allDay: boolean;
}

const unescape = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

function readDate(raw: string): { value: string; allDay: boolean } {
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}Z?)?$/);
  if (!m) throw new Error(`Not an iCalendar date: ${raw}`);
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  return m[4] ? { value: `${day}T${m[4]}:${m[5]}`, allDay: false } : { value: day, allDay: true };
}

/** Reads the VEVENTs of a calendar file (RFC 5545 line unfolding, escaped text). */
export function parseIcs(text: string): IcsEvent[] {
  const lines = text.replace(/\r\n[ \t]/g, "").split(/\r?\n/);
  if (lines[0] !== "BEGIN:VCALENDAR") throw new Error("Not a calendar file");
  const out: IcsEvent[] = [];
  let cur: Partial<IcsEvent> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = {};
    else if (line === "END:VEVENT" && cur) {
      out.push(cur as IcsEvent);
      cur = null;
    } else if (cur) {
      const colon = line.indexOf(":");
      const [name] = line.slice(0, colon).split(";");
      const value = line.slice(colon + 1);
      if (name === "UID") cur.uid = value;
      if (name === "SUMMARY") cur.summary = unescape(value);
      if (name === "DTSTART" || name === "DTEND") {
        const d = readDate(value);
        if (name === "DTSTART") {
          cur.start = d.value;
          cur.allDay = d.allDay;
        } else cur.end = d.value;
      }
    }
  }
  return out;
}
