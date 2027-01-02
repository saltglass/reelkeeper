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

  it("colours the beam and the reel in the accent, strong enough to see", () => {
    for (const base of ["dark", "light"] as const) {
      for (const { hex } of accentPresets) {
        const v = buildCustomTheme(hex, base);
        const [hue, strength] = hexToHsl(hex);
        for (const name of ["beam-near", "beam-mid", "beam-far", "reel-glow"] as const) {
          const [h, s] = hexToHsl(v[name]);
          const off = Math.abs(h - hue);
          expect(Math.min(off, 360 - off)).toBeLessThan(6);
          expect(s).toBeGreaterThan(Math.max(45, strength) - 6);
        }
        // Page text sits straight on the beam (styles/background.css).
        const ink = base === "dark" ? "#000000" : "#ffffff";
        expect(contrast(v["beam-mid"], ink)).toBeLessThan(base === "dark" ? 12.1 : 2.5);
      }
    }
  });
});
