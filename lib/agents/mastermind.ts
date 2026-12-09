import type { Brief, Decision, EventInput, ItemId, PlanContext, WorkItem } from "../domain";
import { buildContext, money, venueLeadDays } from "../context";
import { CATEGORY_LABEL, MIN_CONTINGENCY, PROFILES } from "../profiles";
import { formatDay } from "../tools/dates";

export type RoleKey = "lead" | "logistics" | "program" | "finance";

/** Who owns what. Small private events have a host and a helper; big ones get leads. */
export function assignRoles(input: EventInput): Record<RoleKey, string> {
  const big = input.guests > 120 || input.eventType === "conference";
  const mid = input.guests > 40;
  if (big) return { lead: "Event lead", logistics: "Logistics lead", program: "Program lead", finance: "Finance lead" };
  if (mid) return { lead: "Host", logistics: "Co-host", program: "Co-host", finance: "Host" };
  return { lead: "Host", logistics: "Helper", program: "Helper", finance: "Host" };
}

const PACE_TEXT: Record<PlanContext["pace"], string> = {
  comfortable: "there is enough time for the usual booking order",
  tight: "the timeline is tight, so bookings go out in the first weeks",
  rushed: "this is a rushed timeline: long bookings will be compressed and marked rush",
  "last-minute": "this is last minute: everything happens this week, and some vendors may be unavailable",
};

/** Mastermind reads the brief, derives shared numbers and writes the task graph. */
export function planBrief(input: EventInput, today: string): Brief {
  const ctx = buildContext(input, today);
  const profile = PROFILES[input.eventType];
  const roles = assignRoles(input);
  const cur = input.currency;
  const decisions: Decision[] = [];

  decisions.push({
    id: "pace",
    topic: "Timeline",
    text: `${ctx.daysLeft} day${ctx.daysLeft === 1 ? "" : "s"} until ${formatDay(input.date)}. A ${profile.noun} usually books its venue about ${venueLeadDays(input)} days ahead, so ${PACE_TEXT[ctx.pace]}.`,
  });
  decisions.push({
    id: "money",
    topic: "Budget per guest",
    text:
      `${money(ctx.perGuest, cur)} per guest. ` +
      (!ctx.essentialsFit
        ? `Food and a venue for a ${profile.noun} start at about ${money(ctx.essentialPerGuest, cur)} per guest, and the plan also needs a contingency, so something has to give.`
        : ctx.budgetTier === "lean"
          ? `That is lean for a ${profile.noun}. Food comes first; favors, decor and photo shrink if money runs short.`
          : ctx.budgetTier === "generous"
            ? `That is generous for a ${profile.noun}, so the plan keeps a larger contingency and better vendors.`
            : `That is a typical budget for a ${profile.noun}.`),
  });
  if (input.guests > 120) {
    decisions.push({
      id: "size",
      topic: "Crowd size",
      text: `${input.guests} guests is a big crowd: the plan adds staff, guest transport and a registration desk.`,
    });
  } else if (input.guests <= 20) {
    decisions.push({ id: "size", topic: "Crowd size", text: `${input.guests} guests is an intimate group: one host and one helper can run it.` });
  }
  if (input.constraints.dietary)
    decisions.push({ id: "dietary", topic: "Dietary needs", text: "Dietary needs are collected with RSVPs and dishes are labelled on the day." });
  if (input.constraints.accessibility)
    decisions.push({
      id: "access",
      topic: "Accessibility",
      text: "The venue must be step-free; the plan adds seating, a staffed entrance and an interpreter budget.",
    });
  if (input.constraints.kids)
    decisions.push({ id: "kids", topic: "Kids", text: "Kids get their own corner with a host, running alongside the adult program." });
  if (input.constraints.outdoor)
    decisions.push({ id: "outdoor", topic: "Outdoors", text: "Outdoor plans need a tent or indoor backup and a weather call before setup." });
  if (input.cancelledVendor) {
    decisions.push({
      id: "cancel",
      topic: "Vendor cancelled",
      text: `${CATEGORY_LABEL[input.cancelledVendor]} cancelled. Finding a replacement is the most urgent task and contingency goes up to 10% for rush fees.`,
    });
  }
  if (input.acceptLeanBudget)
    decisions.push({ id: "lean", topic: "Your decision", text: "You chose to keep the budget as it is. The plan goes lean and keeps the risks visible." });
  if (input.acceptShortNotice)
    decisions.push({
      id: "shortNotice",
      topic: "Your decision",
      text: "You chose to keep the date. Bookings are squeezed into the days that are left and marked rush.",
    });
  if (input.notes) decisions.push({ id: "notes", topic: "Your notes", text: input.notes });

  const minFood = Math.ceil(ctx.cateringBand.min * input.guests);
  const items: WorkItem[] = [
    {
      id: "budget",
      title: "Budget split",
      owner: "workhorse",
      executor: "tools",
      tool: "Budget allocator",
      inputs: ["budget", "currency", "guests", "constraints"],
      dependsOn: [],
      acceptance: [
        `Lines add up to exactly ${money(input.budget, cur)}`,
        "No category above its ceiling (venue 45%, food 55%, others 25%)",
        `Food and drinks at least ${money(minFood, cur)} (${money(ctx.cateringBand.min, cur)} per guest)`,
        `Contingency at least ${Math.round((input.cancelledVendor ? 0.1 : MIN_CONTINGENCY) * 100)}%`,
      ],
      instructions: `Split ${money(input.budget, cur)} for ${input.guests} guests across the categories a ${profile.noun} needs.`,
      state: "queued",
    },
    {
      id: "schedule",
      title: "Run of show",
      owner: "workhorse",
      executor: "tools",
      tool: "Schedule builder",
      inputs: ["eventType", "startTime", "constraints"],
      dependsOn: [],
      acceptance: [
        "Blocks in time order with no overlaps",
        "A meal block when food is paid for",
        ...(input.constraints.kids ? ["A kids' block alongside the program"] : []),
        ...(input.constraints.outdoor ? ["A weather call before setup"] : []),
        "Finishes before midnight",
      ],
      instructions: `Plan the day from setup to wrap-up, starting guests at ${input.startTime}.`,
      state: "queued",
    },
    {
      id: "checklist",
      title: "Checklist",
      owner: "workhorse",
      executor: "tools",
      tool: "Lead-time calculator",
      inputs: ["date", "budget split", "constraints"],
      dependsOn: ["budget"],
      acceptance: [
        "Every paid budget line has a task that books it",
        `No deadline before today (${formatDay(today)}) or on the event day`,
        "Every task has one owner",
        ...(input.constraints.dietary ? ["Dietary needs reach the caterer"] : []),
      ],
      instructions: `Turn the budget into bookings with deadlines, owned by ${Array.from(new Set(Object.values(roles))).join(", ")}.`,
      state: "queued",
    },
  ];

  const summary = `${profile.label} for ${input.guests} guests on ${formatDay(input.date)}${input.city ? ` in ${input.city}` : ""} with ${money(input.budget, cur)}. Budget and schedule run in parallel; the checklist waits for the budget because every paid line needs a booking task.`;

  return { summary, roles: Array.from(new Set(Object.values(roles))), decisions, items, context: ctx };
}

/** Topological waves: items whose dependencies are already produced. */
export function waves(items: WorkItem[]): ItemId[][] {
  const done = new Set<ItemId>();
  const left = items.map((i) => i.id);
  const out: ItemId[][] = [];
  while (left.length > 0) {
    const wave = left.filter((id) => items.find((i) => i.id === id)!.dependsOn.every((d) => done.has(d) || !left.includes(d)));
    if (wave.length === 0) throw new Error("Task graph has a cycle");
    out.push(wave);
    for (const id of wave) {
      done.add(id);
      left.splice(left.indexOf(id), 1);
    }
  }
  return out;
}

export type Curveball =
  | { kind: "budgetCut"; percent: number }
  | { kind: "addGuests"; count: number }
  | { kind: "rain" }
  | { kind: "dateEarlier"; days: number }
  | { kind: "vendorCancel"; category: "venue" | "catering" | "photo" | "entertainment" | "av" }
  | { kind: "decision"; patch: Partial<Pick<EventInput, "budget" | "guests" | "date" | "acceptLeanBudget" | "acceptShortNotice">>; label: string };

/** Which work items a change touches. Untouched items are carried over as they are. */
export function affectedItems(c: Curveball): ItemId[] {
  switch (c.kind) {
    case "budgetCut":
    case "addGuests":
    case "vendorCancel":
      return ["budget", "checklist"];
    case "rain":
      return ["budget", "schedule", "checklist"];
    case "dateEarlier":
      return ["checklist"];
    case "decision":
      return c.patch.date || (c.patch.acceptShortNotice && Object.keys(c.patch).length === 1) ? ["checklist"] : ["budget", "checklist"];
  }
}
