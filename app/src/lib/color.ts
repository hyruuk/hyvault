// Theme colours for the graph and the theme cards: soft, equally light hues
// around the app's sage accent, in OKLCH so they look equally strong, with
// the red sector left out (no red in this app). Pure (no DOM).

/** Hue order: sage (the accent) first, then hues far from each other. No 0–50° / 345–360° (red). */
const HUES = [155, 245, 85, 300, 195, 120, 268, 62, 325, 175, 222, 102];

/** OKLCH → sRGB hex (gamut-clipped). L in [0, 1], C ≈ [0, 0.2], h in degrees. */
export function oklchToHex(L: number, C: number, h: number): string {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  const enc = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${lin.map(enc).join('')}`;
}

/** Colour of the i-th theme, for a light or dark page. */
export function themeColor(i: number, dark: boolean): string {
  const hue = HUES[i % HUES.length];
  // after a full turn of the hue list, a second ring slightly lighter
  const ring = Math.floor(i / HUES.length) % 2;
  return dark ? oklchToHex(0.76 - ring * 0.08, 0.075, hue) : oklchToHex(0.63 + ring * 0.08, 0.085, hue);
}

/** Theme id → colour, in the order the themes are listed. */
export function themePalette(ids: string[], dark: boolean): Map<string, string> {
  return new Map(ids.map((id, i) => [id, themeColor(i, dark)]));
}

/** Hex colour with an alpha, as rgba(). */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
