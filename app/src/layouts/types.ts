import type { ComponentType } from "react";

/**
 * A layout arranges the shared semantic slots (navigation, toolbar, library content, inspector,
 * downloads content, download summary/dock, settings, status) into a workspace. It owns
 * structure only: no colors, fonts or decorations (those are the theme's), and no feature state
 * or commands (those are the controllers').
 */
export interface LayoutDefinition {
  /** Stable id: stored in preferences and set as `data-layout` on <html>. */
  id: string;
  name: string;
  description: string;
  /** Schematic picture for the picker; drawn with current tokens, so it fits any theme. */
  Preview: ComponentType;
  /** The workspace. Renders slots from `slots/`, never views of its own. */
  Component: ComponentType;
}
