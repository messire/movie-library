import { invoke } from "@tauri-apps/api/core";

export interface VideoItem {
  path: string;
  fileName: string;
  extension: string;
  size: number;
  sizeText: string;
}

export function scanFolder(path: string): Promise<VideoItem[]> {
  return invoke<VideoItem[]>("scan_folder", { path });
}
