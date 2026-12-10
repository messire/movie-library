// Registration point for themes: add one import and one entry here to ship a new theme.
import { registerTheme } from "./registry";
import { arctic } from "./arctic";

export const THEMES = [arctic];

let done = false;
export function registerBuiltInThemes() {
  if (done) return;
  done = true;
  THEMES.forEach(registerTheme);
}
