// Native dialogs. Only feature controllers use these: presentation never talks to the platform.
import { ask, open } from "@tauri-apps/plugin-dialog";

export interface ConfirmOptions {
  title: string;
  okLabel?: string;
  cancelLabel?: string;
}

export const confirmWarning = (message: string, o: ConfirmOptions) => ask(message, { ...o, kind: "warning" });

export async function pickFolder(defaultPath?: string): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, defaultPath });
  return typeof picked === "string" ? picked : null;
}

export async function pickTorrentFiles(): Promise<string[]> {
  const picked = await open({ multiple: true, filters: [{ name: "Торрент", extensions: ["torrent"] }] });
  return typeof picked === "string" ? [picked] : (picked ?? []);
}

export async function pickImage(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    filters: [{ name: "Изображение", extensions: ["jpg", "jpeg", "png", "webp", "gif", "bmp"] }],
  });
  return typeof picked === "string" ? picked : null;
}

export async function pickProgram(): Promise<string | null> {
  const picked = await open({ multiple: false, filters: [{ name: "Программа", extensions: ["exe", "*"] }] });
  return typeof picked === "string" ? picked : null;
}
