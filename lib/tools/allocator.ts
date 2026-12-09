import type { BudgetCategory } from "../domain";

export interface AllocationRequest {
  total: number;
  /** Relative weights; they do not have to add up to 100. */
  weights: Partial<Record<BudgetCategory, number>>;
  /** Minimum amounts that must be reserved before weights are applied. */
  floors?: Partial<Record<BudgetCategory, number>>;
  /** Maximum share of the total per category, 0..1. */
  caps?: Partial<Record<BudgetCategory, number>>;
}

export interface Allocation {
  amounts: Partial<Record<BudgetCategory, number>>;
  /** False when the floors alone need more money than the total. */
  feasible: boolean;
  /** How much money the floors were short by (0 when feasible). */
  shortfall: number;
}

/**
 * Budget allocator tool. Splits a whole-number total across categories so that
 * floors are met first, caps are respected, the rest follows the weights, and
 * the integer amounts add up to the total exactly (largest remainder rounding).
 */
export function allocate(req: AllocationRequest): Allocation {
  const total = Math.max(0, Math.round(req.total));
  const floors = req.floors ?? {};
  const caps = req.caps ?? {};
  const cats = Array.from(
    new Set([...Object.keys(req.weights), ...Object.keys(floors)] as BudgetCategory[]),
  ).filter((c) => (req.weights[c] ?? 0) > 0 || (floors[c] ?? 0) > 0);

  if (cats.length === 0) return { amounts: {}, feasible: total === 0, shortfall: 0 };

  const floorSum = cats.reduce((s, c) => s + Math.max(0, floors[c] ?? 0), 0);
  const raw: Partial<Record<BudgetCategory, number>> = {};
  let feasible = true;
  let shortfall = 0;

  if (floorSum > total) {
    feasible = false;
    shortfall = Math.ceil(floorSum - total);
    for (const c of cats) raw[c] = ((floors[c] ?? 0) / floorSum) * total;
  } else {
    for (const c of cats) raw[c] = Math.max(0, floors[c] ?? 0);
    let pool = total - floorSum;
    let open = cats.filter((c) => (req.weights[c] ?? 0) > 0);
    // Water-filling: hand out the pool by weight, freezing categories at their cap.
    for (let guard = 0; guard < 20 && pool > 1e-9 && open.length > 0; guard++) {
      const weightSum = open.reduce((s, c) => s + (req.weights[c] ?? 0), 0);
      const capped: BudgetCategory[] = [];
      let handed = 0;
      for (const c of open) {
        const want = (pool * (req.weights[c] ?? 0)) / weightSum;
        const capAmount = caps[c] !== undefined ? (caps[c] as number) * total : Infinity;
        const room = capAmount - (raw[c] ?? 0);
        if (want >= room) {
          raw[c] = (raw[c] ?? 0) + Math.max(0, room);
          handed += Math.max(0, room);
          capped.push(c);
        }
      }
      if (capped.length === 0) {
        for (const c of open) raw[c] = (raw[c] ?? 0) + (pool * (req.weights[c] ?? 0)) / weightSum;
        handed = pool;
      }
      pool -= handed;
      open = open.filter((c) => !capped.includes(c));
    }
    if (pool > 1e-9) {
      // Everything hit its cap: the remainder becomes contingency.
      raw.contingency = (raw.contingency ?? 0) + pool;
    }
  }

  return { amounts: roundExact(raw, total), feasible, shortfall };
}

/** Rounds amounts to integers whose sum equals `total` exactly. */
export function roundExact(raw: Partial<Record<BudgetCategory, number>>, total: number): Partial<Record<BudgetCategory, number>> {
  const cats = Object.keys(raw) as BudgetCategory[];
  const floored = cats.map((c) => ({ c, base: Math.floor(raw[c] ?? 0), frac: (raw[c] ?? 0) % 1 }));
  let remainder = total - floored.reduce((s, x) => s + x.base, 0);
  floored.sort((a, b) => b.frac - a.frac || cats.indexOf(a.c) - cats.indexOf(b.c));
  for (let i = 0; remainder > 0 && floored.length > 0; i = (i + 1) % floored.length, remainder--) floored[i].base += 1;
  for (let i = 0; remainder < 0 && floored.length > 0; i = (i + 1) % floored.length) {
    if (floored[i].base > 0) {
      floored[i].base -= 1;
      remainder++;
    }
  }
  const out: Partial<Record<BudgetCategory, number>> = {};
  for (const c of cats) out[c] = floored.find((x) => x.c === c)?.base ?? 0;
  return out;
}
