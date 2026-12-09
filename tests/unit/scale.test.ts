import { describe, expect, it } from "vitest";
import { clockOrigin, scaleTicks } from "@/components/kit/scale";

const majors = (ticks: ReturnType<typeof scaleTicks>) => ticks.filter((t) => t.major).map((t) => t.at);

describe("Measure graduations", () => {
  it("put the numerals of a day that starts at 17:05 on whole hours", () => {
    const origin = 17 * 60 + 5;
    const ticks = scaleTicks({ max: 300, origin, step: 15, majorEvery: 4 });
    // 18:00 to 22:00 are 55, 115, 175, 235 and 295 minutes into the tape.
    expect(majors(ticks)).toEqual([55, 115, 175, 235, 295]);
    for (const at of majors(ticks)) expect((origin + at) % 60).toBe(0);
    // Every graduation stays on a quarter hour of the clock.
    for (const t of ticks) expect((origin + t.at) % 15).toBe(0);
  });

  it("keep counting whole hours past midnight", () => {
    const origin = 22 * 60 + 40;
    const hours = majors(scaleTicks({ max: 200, origin, step: 15, majorEvery: 4 })).map((at) => ((origin + at) / 60) % 24);
    expect(hours).toEqual([23, 0, 1]);
  });

  it("read the start from a clock numeral and nothing else", () => {
    expect(clockOrigin("17:05")).toBe(1025);
    expect(clockOrigin("00:09")).toBe(9);
    expect(clockOrigin("USD 1,200")).toBeUndefined();
    expect(clockOrigin("24 min")).toBeUndefined();
  });

  it("put the numerals of a budget on round sums", () => {
    for (const budget of [600, 1100, 18000, 24000, 48000, 60000]) {
      const max = budget * 1.08;
      const nums = majors(scaleTicks({ max }));
      expect(nums.length, `budget ${budget}`).toBeGreaterThanOrEqual(3);
      const unit = Math.pow(10, Math.floor(Math.log10(nums[0])));
      // Each numeral is a whole number of 1, 2, 2.5 or 5 times a power of ten apart from zero.
      const gap = nums[0];
      expect([1, 2, 2.5, 5, 10].map((m) => m * unit)).toContain(gap);
      nums.forEach((n, i) => expect(n).toBeCloseTo(gap * (i + 1), 6));
    }
  });

  it("tell each numeral how much room it has to the hook and the limit line", () => {
    const ticks = scaleTicks({ max: 600, step: 15, majorEvery: 4, obstacles: [540, 480] });
    const at = (n: number) => ticks.find((t) => t.at === n)!;
    // The graduation on the limit has no room on its right: its numeral is hidden there.
    expect(at(540).roomRight).toBe(0);
    expect(at(480).roomRight).toBe(0);
    expect(at(420).roomRight).toBeCloseTo(60 / 600, 6);
    expect(at(420).roomLeft).toBe(9);
    expect(at(570).roomLeft).toBeCloseTo(30 / 600, 6);
  });
});
