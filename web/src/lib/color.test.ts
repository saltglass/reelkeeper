import { describe, expect, it } from "vitest";
import { accentPresets, buildCustomTheme, contrast, contrastChecks, hexToHsl, hsl } from "./color";

describe("colour maths", () => {
  it("converts between hex and hsl", () => {
    const [h, s, l] = hexToHsl("#8b5cf6");
    expect(hsl(h, s, l)).toBe("#8b5cf6");
    expect(hsl(0, 0, 100)).toBe("#ffffff");
  });

  it("computes WCAG contrast", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#777777")).toBe(1);
  });

  // Every suggested accent, on both bases, meets the same bar as the
  // built-in themes: 4.5:1 for text, 3:1 for the focus ring.
  for (const { name, hex } of accentPresets) {
    for (const base of ["dark", "light"] as const) {
      it(`${name} on ${base} passes every contrast check`, () => {
        const failing = contrastChecks(buildCustomTheme(hex, base), base).filter((c) => !c.pass);
        expect(failing).toEqual([]);
      });
    }
  }

  it("still builds a theme from an awkward accent", () => {
    const v = buildCustomTheme("#ffff00", "light");
    expect(v.primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrast(v["primary-foreground"], v.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it("colours the beam and the reel in the accent, as bright as the amber", () => {
    for (const base of ["dark", "light"] as const) {
      const amber = buildCustomTheme("#f0a04b", base);
      for (const { hex } of accentPresets) {
        const v = buildCustomTheme(hex, base);
        for (const name of ["beam-mid", "beam-far", "reel-glow", "reel-line"] as const) {
          const off = Math.abs(hexToHsl(v[name])[0] - hexToHsl(hex)[0]);
          expect(Math.min(off, 360 - off)).toBeLessThan(6);
          expect(contrast(v[name], amber[name])).toBeLessThan(1.05);
        }
      }
    }
  });
});
