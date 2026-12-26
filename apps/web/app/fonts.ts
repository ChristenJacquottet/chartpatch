import localFont from "next/font/local";

/**
 * Brand fonts, self-hosted Latin subsets (SIL OFL 1.1; licenses sit beside the files). Geist is
 * loaded separately: Geist Mono for code everywhere, Geist Sans only where blocks are previewed
 * in the neutral shadcn theme (app/preview/layout.tsx).
 */
const display = localFont({
  src: "../fonts/DelaGothicOne-latin.woff2",
  weight: "400",
  variable: "--font-dela",
  fallback: ["Arial Black", "sans-serif"],
});
const text = localFont({
  src: "../fonts/InstrumentSans-latin.woff2",
  weight: "400 700",
  variable: "--font-instrument",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
/** What the model sees. Used only on the home page, so it is not preloaded. */
const pixel = localFont({
  src: "../fonts/PixelifySans-latin.woff2",
  weight: "700",
  variable: "--font-pixelify",
  preload: false,
  fallback: ["ui-monospace", "monospace"],
});

export const brandFonts = `${display.variable} ${text.variable} ${pixel.variable}`;
