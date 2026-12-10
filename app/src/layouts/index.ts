// Registration point for layouts: add one import and one entry here to ship a new layout.
import { registerLayout } from "./registry";
import { mediaStation } from "./media-station";

export const LAYOUTS = [mediaStation];

let done = false;
export function registerBuiltInLayouts() {
  if (done) return;
  done = true;
  LAYOUTS.forEach(registerLayout);
}
