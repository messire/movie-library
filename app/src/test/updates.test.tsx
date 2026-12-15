// Update channels (Stable / Preview): switching, checks, upgrade and the way back to stable.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { describe, expect, it } from "vitest";
import { compareVersions, installMockBackend, offerUpdate, type MockBackend } from "../demo/mockBackend";
import { registerBuiltInLayouts } from "../layouts";
import { App } from "../shell/App";
import { prepareApp } from "../shell/boot";
import { registerBuiltInThemes } from "../themes";
import { memoryStore } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

async function renderWith(setup: (b: MockBackend) => void) {
  const backend = installMockBackend("demo");
  setup(backend);
  const props = await prepareApp(memoryStore());
  render(<App {...props} />);
  return backend;
}

const navigation = () => screen.getByRole("navigation", { name: "Разделы" });
const settingsButton = () => within(navigation()).getByRole("button", { name: /Настройки/ });
const updates = () => screen.getByRole("region", { name: "Обновления" });
const channel = (name: "Stable" | "Preview") =>
  fireEvent.click(within(within(updates()).getByRole("radiogroup", { name: "Канал обновлений" })).getByRole("radio", { name }));
const checkedChannel = () =>
  within(within(updates()).getByRole("radiogroup", { name: "Канал обновлений" })).getByRole("radio", { checked: true }).textContent;

async function openSettings() {
  fireEvent.click(settingsButton());
  await within(updates()).findByText(/Установлена версия/);
}

describe("update channels", () => {
  it("uses Stable by default and says when there is nothing newer", async () => {
    const backend = await renderWith(() => {});
    await openSettings();
    expect(checkedChannel()).toBe("Stable");
    expect(within(updates()).getByText("1.0.0")).toBeTruthy();
    fireEvent.click(within(updates()).getByRole("button", { name: "Проверить обновления" }));
    await within(updates()).findByText(/Обновлений нет/);
    expect(backend.count("check_for_update")).toBe(1);
  });

  it("switching to Preview saves the channel, checks it and offers the preview build", async () => {
    const backend = await renderWith(() => {});
    await openSettings();
    channel("Preview");
    await within(updates()).findByText("Доступна версия 1.1.0-preview.1");
    expect(backend.calls.find((c) => c.cmd === "set_update_settings")!.args).toEqual({
      settings: { channel: "preview", autoCheck: true },
    });
    expect(backend.updates.channel).toBe("preview");
    // the navigation marks settings while an update waits
    expect(within(settingsButton()).getByText("1")).toBeTruthy();
    fireEvent.click(within(updates()).getByRole("button", { name: "Установить 1.1.0-preview.1" }));
    await waitFor(() => expect(backend.count("install_update")).toBe(1));
    // an upgrade needs no confirmation
    expect(backend.count("dialog:confirm")).toBe(0);
    expect(within(updates()).getByRole("progressbar", { name: "Загрузка обновления" })).toBeTruthy();
  });

  it("a preview build switched back to Stable is offered the stable release, after a confirmation", async () => {
    const backend = await renderWith((b) => {
      b.updates.channel = "preview";
      b.updates.currentVersion = "1.1.0-preview.1";
    });
    await openSettings();
    expect(checkedChannel()).toBe("Preview");
    channel("Stable");
    await within(updates()).findByText("Можно вернуться на стабильную версию 1.0.0");

    backend.dialog.ask = false;
    fireEvent.click(within(updates()).getByRole("button", { name: "Вернуться на 1.0.0" }));
    await waitFor(() => expect(backend.count("dialog:confirm")).toBe(1));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(backend.count("install_update")).toBe(0);

    backend.dialog.ask = true;
    fireEvent.click(within(updates()).getByRole("button", { name: "Вернуться на 1.0.0" }));
    await waitFor(() => expect(backend.count("install_update")).toBe(1));
  });

  it("a newer stable release is an upgrade for a preview build too", async () => {
    await renderWith((b) => {
      b.updates.currentVersion = "1.1.0-preview.2";
      b.updates.manifests.stable = "1.1.0";
    });
    await openSettings();
    fireEvent.click(within(updates()).getByRole("button", { name: "Проверить обновления" }));
    await within(updates()).findByText("Доступна версия 1.1.0");
  });

  it("shows the update the app found at startup", async () => {
    await renderWith(() => {});
    await act(() =>
      emit("update-available", { version: "1.0.1", currentVersion: "1.0.0", kind: "upgrade", channel: "stable", notes: "Исправления", date: null }),
    );
    await waitFor(() => expect(within(settingsButton()).getByText("1")).toBeTruthy());
    await openSettings();
    expect(within(updates()).getByText("Доступна версия 1.0.1")).toBeTruthy();
    expect(within(updates()).getByText("Исправления")).toBeTruthy();
  });

  it("reports a failed check and an empty channel", async () => {
    await renderWith((b) => {
      b.updates.manifests.preview = null;
    });
    await openSettings();
    channel("Preview");
    await within(updates()).findByText("На этом канале ещё нет выпусков с автообновлением.");
  });

  it("builds without the signing key cannot update", async () => {
    const backend = await renderWith((b) => {
      b.updates.enabled = false;
    });
    await openSettings();
    expect(within(updates()).getByText(/без ключа подписи/)).toBeTruthy();
    expect(within(updates()).queryByRole("button", { name: "Проверить обновления" })).toBeNull();
    channel("Preview");
    await waitFor(() => expect(backend.updates.channel).toBe("preview"));
    expect(backend.count("check_for_update")).toBe(0);
  });
});

describe("version order (mirror of ml_update::offer)", () => {
  it("orders releases and previews like semver", () => {
    expect(compareVersions("1.1.0", "1.0.0")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0", "1.1.0-preview.3")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0-preview.10", "1.1.0-preview.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("offers upgrades, and a rollback only from a preview build on Stable", () => {
    expect(offerUpdate("stable", "1.0.0", "1.0.1")).toBe("upgrade");
    expect(offerUpdate("stable", "1.0.0", "1.0.0")).toBeNull();
    expect(offerUpdate("stable", "1.1.0-preview.1", "1.0.0")).toBe("rollback");
    expect(offerUpdate("preview", "1.1.0-preview.1", "1.0.0")).toBeNull();
    expect(offerUpdate("stable", "1.1.0", "1.0.0")).toBeNull();
  });
});
