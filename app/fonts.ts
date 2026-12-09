import { Anybody, Schibsted_Grotesk } from "next/font/google";

/**
 * Two voices, see .vibemachina/DESIGN.md.
 * Anybody (condensed, heavy): the call-board voice for big figures, times and screen titles.
 * Schibsted Grotesk: everything people read and type.
 * Put `fontVariables` on <html> in app/layout.tsx.
 */
export const display = Anybody({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
  variable: "--font-display",
});

export const text = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--font-text",
});

export const fontVariables = `${display.variable} ${text.variable}`;
