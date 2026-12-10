// Registration point for themes: add one import and one entry here to ship a new theme.
// Only completed themes are listed; the set is fixed by issue #8.
import { registerTheme } from "./registry";
import { arctic } from "./arctic";
import { midnightCinema } from "./midnight-cinema";
import { noir } from "./noir";
import { cyberpunk } from "./cyberpunk";
import { synthwave } from "./synthwave";
import { retroVhs } from "./retro-vhs";
import { rpg } from "./rpg";
import { ronin } from "./ronin";
import { corsair } from "./corsair";
import { solarpunk } from "./solarpunk";

export const THEMES = [arctic, midnightCinema, noir, cyberpunk, synthwave, retroVhs, rpg, ronin, corsair, solarpunk];

let done = false;
export function registerBuiltInThemes() {
  if (done) return;
  done = true;
  THEMES.forEach(registerTheme);
}
