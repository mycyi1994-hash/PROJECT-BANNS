import { expect, it, vi } from "vitest";
import { loadCrew } from "../src/desk/crew";
import { layout, HEIGHT, WIDTH } from "../src/desk/floor/pixels";
it("keeps desk hit targets separate for every team size", () => {
  for (let i = 0; i <= 10; i++) {
    const desks = layout(
      Array.from({ length: i }, (_, index) => ({
        seat: 9 - index,
        id: String(index),
        name: "Name",
        role: "Role",
        face: 0,
        hair: 0,
        color: "#ffffff",
      })),
    );
    expect(desks.length).toBe(i);
    desks.forEach(({ x, y, width }, j) => {
      expect(x - width / 2).toBeGreaterThan(0);
      expect(x + width / 2).toBeLessThan(WIDTH);
      const top = y - (width * 118) / 174;
      expect(top).toBeGreaterThan(0);
      expect(y + 32).toBeLessThan(HEIGHT);
      for (const prev of desks.slice(0, j)) {
        // Desks in the same row are staggered. Include the label below each sprite.
        const horizontalGap = Math.abs(x - prev.x) - (width + prev.width) / 2;
        const prevTop = prev.y - (prev.width * 118) / 174;
        const verticalGap = Math.max(top - prev.y, prevTop - y) - 32;
        expect(Math.max(horizontalGap, verticalGap)).toBeGreaterThan(0);
      }
    });
  }
});
it("preserves older profiles, validates seats and ignores saved settings in server mode", () => {
  const seats = Array.from({ length: 10 }, (_, i) => 9 - i);
  const load = (a: unknown, b: unknown = 1) =>
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({ count: 6, seats: a, light: b, quiet: true }),
    });
  try {
    load(seats);
    expect(loadCrew(true)).toMatchObject({ count: 6, seats, light: 1, quiet: true });
    expect(loadCrew(false)).toEqual({ count: 5, overrides: {} });
    for (const invalid of [undefined, [], [...seats.slice(0, 9), 1], [...seats.slice(0, 9), -2], {}]) {
      load(invalid, 17);
      expect(loadCrew(true).seats).toBeUndefined();
      expect(loadCrew(true).light).toBe(0);
      expect(loadCrew(true).count).toBe(6);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
