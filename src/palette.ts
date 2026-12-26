/**
 * The dashboard palette: one hue per harness and per model family, a light and
 * a dark value each. Pure data plus one lookup; the page reads it by key.
 *
 * Values and thresholds come from the approved design review (colour, batch 2):
 * `docs/plans/2026-12-25-dashboard-design-review-design.md`. A value may
 * change only with `tests/palette_test.ts` rerun; the thresholds never move.
 */

/** A colour as two hex values, one per colour scheme. */
export interface Tone {
  readonly light: string;
  readonly dark: string;
}

/** Card background, the surface every swatch and segment sits on. */
export const CARD: Tone = { light: "#ffffff", dark: "#1f1f1d" };

/** Hue per harness key (the `data-h` / `--h-*` names render.ts uses). */
export const HARNESS_COLORS: Readonly<Record<string, Tone>> = {
  claude: { light: "#B34700", dark: "#E8752A" },
  codex: { light: "#00785A", dark: "#19B489" },
  ollamapi: { light: "#1A5FB4", dark: "#5A95E6" },
  pi: { light: "#2F86B8", dark: "#7CC4EE" },
  cursor: { light: "#A8568A", dark: "#E39BC4" },
  dsf: { light: "#6B3A1F", dark: "#B0704A" },
  /** The single grey series every harness beyond the six joins. */
  other: { light: "#7D7D7D", dark: "#CBCBCB" },
};

/** Hue per model family, in the FAM_ORDER names. Unknown is hatched on the page. */
export const FAMILY_COLORS: Readonly<Record<string, Tone>> = {
  Anthropic: { light: "#D97757", dark: "#E7977A" },
  OpenAI: { light: "#0D8A6C", dark: "#0E9470" },
  "Open-weight": { light: "#4463E0", dark: "#8BA0FF" },
  Google: { light: "#B8860B", dark: "#F2B705" },
  Unknown: { light: "#a8a6a0", dark: "#8c8984" },
  Unattributed: { light: "#64748b", dark: "#94a3b8" },
};

/** The fixed order an unnamed harness takes its hue in: first free wins. */
const FREE_ORDER: readonly string[] = ["cursor", "dsf", "pi", "ollamapi", "codex", "claude"];

/**
 * Named harness hues not in `used`, in the fixed order. A harness outside the
 * six takes the first; when the list is empty it joins the Other series.
 */
export function freeHarnessHues(used: readonly string[]): string[] {
  const taken: ReadonlySet<string> = new Set(used);
  return FREE_ORDER.filter((key: string): boolean => !taken.has(key));
}
