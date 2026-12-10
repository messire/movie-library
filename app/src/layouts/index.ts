// Registration point for layouts: add one import and one entry here to ship a new layout.
import { registerLayout } from "./registry";
import { mediaStation } from "./media-station";
import { cinema } from "./cinema";
import { archive } from "./archive";
import { showcase } from "./showcase";

export const LAYOUTS = [mediaStation, cinema, archive, showcase];

let done = false;
export function registerBuiltInLayouts() {
  if (done) return;
  done = true;
  LAYOUTS.forEach(registerLayout);
}
