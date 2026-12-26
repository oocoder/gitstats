/**
 * Colour thresholds from the design review (colour, batch 2). The values may
 * change only with this file rerun; the numbers below do not move.
 *
 * Vision deficiency is simulated with the Machado, Oliveira & Fernandes 2009
 * matrices at severity 1.0 (full dichromacy), applied to linear sRGB.
 */
import { assert, assertEquals } from "jsr:@std/assert@^1";
import { CARD, FAMILY_COLORS, freeHarnessHues, HARNESS_COLORS } from "../src/palette.ts";
import type { Tone } from "../src/palette.ts";

// Thresholds (CIELAB CIE76 delta E, and WCAG contrast ratio).
const HARNESS_MIN_CVD = 12;
const HARNESS_MIN_NORMAL = 25;
const FAMILY_MIN_CVD = 9;
const FAMILY_MIN_NORMAL = 25;
const OTHER_MIN = 10;
const CONTRAST_MIN = 3;

type Triplet = readonly [number, number, number];
type Matrix3 = readonly [Triplet, Triplet, Triplet];

const DEUTERANOPIA: Matrix3 = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const PROTANOPIA: Matrix3 = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786187, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const TRITANOPIA: Matrix3 = [
  [1.255528, -0.076749, -0.178779],
  [-0.078411, 0.930809, 0.147602],
  [0.004733, 0.691367, 0.3039],
];
/** Normal vision is the identity. */
const IDENTITY: Matrix3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const SIMULATIONS: Readonly<Record<string, Matrix3>> = {
  normal: IDENTITY,
  deuteranopia: DEUTERANOPIA,
  protanopia: PROTANOPIA,
  tritanopia: TRITANOPIA,
};
const CVD_NAMES: readonly string[] = ["deuteranopia", "protanopia", "tritanopia"];

const THEMES: readonly (keyof Tone)[] = ["light", "dark"];
const HARNESS_KEYS: readonly string[] = ["claude", "codex", "ollamapi", "pi", "cursor", "dsf"];
const FAMILY_KEYS: readonly string[] = [
  "Anthropic",
  "OpenAI",
  "Open-weight",
  "Google",
  "Unknown",
  "Unattributed",
];
/**
 * Keys the pair-distance check skips. Unknown is a hatched pattern (its hue
 * carries no meaning on its own) and Unattributed is a neutral that is always
 * labelled, so neither needs to sit a minimum distance from its neighbours;
 * they still fall under every other check that applies to them.
 */
const FAMILY_PAIR_KEYS: readonly string[] = ["Anthropic", "OpenAI", "Open-weight", "Google"];

// --- Colour math ------------------------------------------------------------

function hexToRgb(hex: string): Triplet {
  const n: number = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** sRGB channel (0-1) to linear. */
function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear channel (0-1) to sRGB. */
function toSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

const clamp01 = (c: number): number => Math.min(1, Math.max(0, c));

function multiply(m: Matrix3, v: Triplet): Triplet {
  const row = (r: Triplet): number => r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
  return [row(m[0]), row(m[1]), row(m[2])];
}

/** A colour as a dichromat of the given kind sees it, back in sRGB. */
function simulate(rgb: Triplet, m: Matrix3): Triplet {
  const lin: Triplet = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])];
  const out: Triplet = multiply(m, lin);
  return [toSrgb(clamp01(out[0])), toSrgb(clamp01(out[1])), toSrgb(clamp01(out[2]))];
}

/** Linear sRGB to CIE XYZ (D65), scaled so Y is 0-1. */
function xyz(lin: Triplet): Triplet {
  return [
    0.4124564 * lin[0] + 0.3575761 * lin[1] + 0.1804375 * lin[2],
    0.2126729 * lin[0] + 0.7151522 * lin[1] + 0.072175 * lin[2],
    0.0193339 * lin[0] + 0.119192 * lin[1] + 0.9503041 * lin[2],
  ];
}

// D65 reference white, Y scaled to 100.
const WHITE: Triplet = [0.95047, 1, 1.08883];

function labChannel(t: number): number {
  return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
}

function xyzToLab(v: Triplet): Triplet {
  const fx: number = labChannel(v[0] / WHITE[0]);
  const fy: number = labChannel(v[1] / WHITE[1]);
  const fz: number = labChannel(v[2] / WHITE[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference. */
function deltaE(a: Triplet, b: Triplet): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

/** sRGB (0-1) to CIELAB. */
function lab(rgb: Triplet): Triplet {
  return xyzToLab(xyz([toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]));
}

/** WCAG relative luminance of a hex colour. */
function luminance(hex: string): number {
  const rgb: Triplet = hexToRgb(hex);
  const lin: Triplet = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])];
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** WCAG contrast ratio of two hex colours (1 to 21). */
function contrast(a: string, b: string): number {
  const la: number = luminance(a);
  const lb: number = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// --- Checks -----------------------------------------------------------------

/** Distance of two hex colours under one vision, as Lab delta E. */
function dist(sim: string, a: string, b: string): number {
  const m: Matrix3 = SIMULATIONS[sim];
  return deltaE(lab(simulate(hexToRgb(a), m)), lab(simulate(hexToRgb(b), m)));
}

function color(
  palette: Readonly<Record<string, Tone>>,
  theme: keyof Tone,
  key: string,
): string {
  const tone: Tone = palette[key];
  assert(tone, `missing colour for ${key}`);
  return tone[theme];
}

/** Every unordered pair of `keys` is at least `min` apart under `sim`. */
function pairs(
  label: string,
  palette: Readonly<Record<string, Tone>>,
  keys: readonly string[],
  sim: string,
  min: number,
): string[] {
  const failures: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      for (const theme of THEMES) {
        const d: number = dist(
          sim,
          color(palette, theme, keys[i]),
          color(palette, theme, keys[j]),
        );
        if (d < min) {
          failures.push(
            `${label} ${keys[i]} / ${keys[j]} ${theme} ${sim}: ${d.toFixed(1)} < ${min}`,
          );
        }
      }
    }
  }
  return failures;
}

/** `key` is at least `min` from every harness hue. */
function fromHarnesses(
  label: string,
  palette: Readonly<Record<string, Tone>>,
  key: string,
  sim: string,
  min: number,
): string[] {
  const failures: string[] = [];
  for (const h of HARNESS_KEYS) {
    for (const theme of THEMES) {
      const d: number = dist(
        sim,
        color(palette, theme, key),
        color(HARNESS_COLORS, theme, h),
      );
      if (d < min) {
        failures.push(
          `${label} ${key} / ${h} ${theme} ${sim}: ${d.toFixed(1)} < ${min}`,
        );
      }
    }
  }
  return failures;
}

Deno.test("harness hues stay apart in every vision", () => {
  const failures: string[] = [];
  for (const sim of CVD_NAMES) {
    failures.push(...pairs("harness", HARNESS_COLORS, HARNESS_KEYS, sim, HARNESS_MIN_CVD));
  }
  failures.push(...pairs("harness", HARNESS_COLORS, HARNESS_KEYS, "normal", HARNESS_MIN_NORMAL));
  assertEquals(failures, []);
});

Deno.test("family hues stay apart in every vision", () => {
  const failures: string[] = [];
  for (const sim of CVD_NAMES) {
    failures.push(...pairs("family", FAMILY_COLORS, FAMILY_PAIR_KEYS, sim, FAMILY_MIN_CVD));
  }
  failures.push(
    ...pairs("family", FAMILY_COLORS, FAMILY_PAIR_KEYS, "normal", FAMILY_MIN_NORMAL),
  );
  assertEquals(failures, []);
});

Deno.test("Other is apart from every harness hue", () => {
  const failures: string[] = [];
  for (const sim of Object.keys(SIMULATIONS)) {
    failures.push(...fromHarnesses("other", HARNESS_COLORS, "other", sim, OTHER_MIN));
  }
  assertEquals(failures, []);
});

Deno.test("every colour except Unknown meets 3:1 against the card", () => {
  const failures: string[] = [];
  for (const theme of THEMES) {
    const card: string = CARD[theme];
    for (const key of Object.keys(HARNESS_COLORS)) {
      const ratio: number = contrast(color(HARNESS_COLORS, theme, key), card);
      if (ratio < CONTRAST_MIN) {
        failures.push(`harness ${key} ${theme}: ${ratio.toFixed(2)} < ${CONTRAST_MIN}`);
      }
    }
    for (const key of FAMILY_KEYS) {
      if (key === "Unknown") continue;
      const ratio: number = contrast(color(FAMILY_COLORS, theme, key), card);
      if (ratio < CONTRAST_MIN) {
        failures.push(`family ${key} ${theme}: ${ratio.toFixed(2)} < ${CONTRAST_MIN}`);
      }
    }
  }
  assertEquals(failures, []);
});

Deno.test("freeHarnessHues keeps the fixed order and skips used keys", () => {
  assertEquals(freeHarnessHues([]), ["cursor", "dsf", "pi", "ollamapi", "codex", "claude"]);
  assertEquals(
    freeHarnessHues(["cursor", "ollamapi"]),
    ["dsf", "pi", "codex", "claude"],
  );
  assertEquals(freeHarnessHues(["codex", "dsf", "claude", "pi", "cursor", "ollamapi"]), []);
  // Unknown keys are ignored, and duplicates change nothing.
  assertEquals(freeHarnessHues(["x", "pensi", "pi", "pi"]), [
    "cursor",
    "dsf",
    "ollamapi",
    "codex",
    "claude",
  ]);
});
