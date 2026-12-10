import type { DownloadSettings } from "../../api";
import { bytesLine, type DownloadSummary, type DownloadVM } from "../../features/downloads/model";
import { plural } from "../../format";
import { useRenderers } from "../../themes/renderers";
import { Icon } from "../../ui/icons";
import { Alert, Button, Checkbox, EmptyState, Field, IconButton, Input, LoadingState, type MenuItem } from "../../ui/primitives";

export interface DownloadActions {
  pause: (id: number) => void;
  resume: (id: number) => void;
  remove: (id: number) => void;
  open: (id: number) => void;
  reveal: (id: number) => void;
}

export function AddDownloadForm({
  link,
  adding,
  onLink,
  onSubmit,
  onTorrentFile,
}: {
  link: string;
  adding: boolean;
  onLink: (v: string) => void;
  onSubmit: () => void;
  onTorrentFile: () => void;
}) {
  return (
    <form
      className="add-download"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim()) onSubmit();
      }}
    >
      <div className="ui-search grow">
        <Icon name="link" />
        <Input
          aria-label="Ссылка на файл или magnet"
          placeholder="Ссылка на файл или magnet (можно несколько через пробел)"
          value={link}
          onChange={(e) => onLink(e.target.value)}
        />
      </div>
      <Button variant="primary" type="submit" icon="downloads" disabled={!link.trim() || adding}>
        Скачать
      </Button>
      <Button icon="file" onClick={onTorrentFile}>
        Открыть .torrent
      </Button>
    </form>
  );
}

/** The always-visible actions of a download (not hidden behind hover). */
export function DownloadButtons({ vm, actions, compact }: { vm: DownloadVM; actions: DownloadActions; compact?: boolean }) {
  const size = compact ? "small" : "normal";
  return (
    <div className="row download-actions">
      {vm.canPause && <IconButton icon="pause" size={size} label="Пауза" onClick={() => actions.pause(vm.id)} />}
      {vm.canResume && (
        <IconButton icon={vm.state === "failed" ? "retry" : "resume"} size={size} label={vm.resumeLabel} onClick={() => actions.resume(vm.id)} />
      )}
      {vm.canOpen && <IconButton icon="play" size={size} label="Открыть" onClick={() => actions.open(vm.id)} />}
      {vm.canOpen && <IconButton icon="reveal" size={size} label="Показать в папке" onClick={() => actions.reveal(vm.id)} />}
      <IconButton icon="trash" size={size} label="Убрать из списка" onClick={() => actions.remove(vm.id)} />
    </div>
  );
}

export function downloadMenuItems(vm: DownloadVM, a: DownloadActions): MenuItem[] {
  const items: MenuItem[] = [];
  if (vm.canPause) items.push({ label: "Пауза", icon: "pause", onSelect: () => a.pause(vm.id) });
  if (vm.canResume) items.push({ label: vm.resumeLabel, icon: vm.state === "failed" ? "retry" : "resume", onSelect: () => a.resume(vm.id) });
  if (vm.canOpen) {
    items.push({ label: "Открыть", icon: "play", onSelect: () => a.open(vm.id) });
    items.push({ label: "Показать в папке", icon: "reveal", onSelect: () => a.reveal(vm.id) });
  }
  items.push({ label: "Убрать из списка", icon: "trash", onSelect: () => a.remove(vm.id), danger: true });
  return items;
}

/** Facts line: bytes, speed, ETA, peers/connections. Unknown values are said so, not zeroed. */
export function downloadFacts(vm: DownloadVM): string[] {
  const parts = [bytesLine(vm)];
  if (vm.state === "running" || vm.state === "metadata") {
    parts.push(vm.speedText ?? "скорость измеряется");
    if (vm.etaText) parts.push(`осталось ${vm.etaText}`);
    else if (vm.state === "running") parts.push("время неизвестно");
  }
  if (vm.connectionsText) parts.push(vm.connectionsText);
  return parts;
}

export function DownloadCard({ vm, actions }: { vm: DownloadVM; actions: DownloadActions }) {
  const { DownloadProgress, DownloadStatus } = useRenderers();
  return (
    <li className="download-card ui-card" data-state={vm.state}>
      <div className="download-card__main">
        <div className="row">
          <span className="download-card__title ellipsis grow" title={vm.location}>
            {vm.title}
          </span>
          <span className="small muted">{vm.kindLabel}</span>
          <DownloadStatus vm={vm} />
        </div>
        <DownloadProgress
          state={vm.state}
          value={vm.percent}
          indeterminate={vm.indeterminate}
          label={`Прогресс: ${vm.title}`}
        />
        <div className="small muted">
          {downloadFacts(vm).join(" · ")}
          {vm.percent !== null && vm.state !== "completed" && vm.state !== "seeding" && ` · ${Math.floor(vm.percent)}%`}
        </div>
        {vm.error && <div className="small download-error">{vm.error}</div>}
      </div>
      <DownloadButtons vm={vm} actions={actions} />
    </li>
  );
}

export function DownloadsEmpty({ loaded }: { loaded: boolean }) {
  return loaded ? (
    <EmptyState icon="downloads" title="Загрузок нет">
      Вставьте ссылку или откройте .torrent, чтобы начать загрузку.
    </EmptyState>
  ) : (
    <LoadingState text="Загружаю список…" />
  );
}

export function summaryLine(s: DownloadSummary): string {
  if (!s.total) return "Загрузок нет";
  const parts: string[] = [];
  if (s.running) parts.push(`${s.running} ${plural(s.running, "активная", "активные", "активных")}`);
  if (s.queued) parts.push(`в очереди: ${s.queued}`);
  if (s.paused) parts.push(`на паузе: ${s.paused}`);
  if (s.failed) parts.push(`с ошибкой: ${s.failed}`);
  if (s.done) parts.push(`готово: ${s.done}`);
  return parts.join(" · ");
}

/** Combined activity: what is running, the total measured speed and combined progress. */
export function DownloadSummaryView({
  summary,
  onOpenDownloads,
  stacked,
}: {
  summary: DownloadSummary;
  onOpenDownloads?: () => void;
  /** One fact per line, for narrow places. */
  stacked?: boolean;
}) {
  const { DownloadProgress } = useRenderers();
  if (stacked) {
    const lines: [string, number][] = [
      ["Загружаются", summary.running],
      ["В очереди", summary.queued],
      ["На паузе", summary.paused],
      ["С ошибкой", summary.failed],
      ["Готово", summary.done],
    ];
    return (
      <div className="download-summary download-summary--stacked small">
        {summary.total === 0 ? (
          <span className="muted">Загрузок нет</span>
        ) : (
          <ul className="download-summary__lines">
            {lines
              .filter(([, n]) => n > 0)
              .map(([label, n]) => (
                <li key={label}>
                  <span className="muted">{label}</span>
                  <span>{n}</span>
                </li>
              ))}
            {summary.running > 0 && (
              <li>
                <span className="muted">Скорость</span>
                <span className="mono">{summary.speedText ?? "измеряется"}</span>
              </li>
            )}
          </ul>
        )}
        {summary.active > 0 && (
          <DownloadProgress value={summary.percent} indeterminate={summary.percent === null && summary.running > 0} label="Общий прогресс активных загрузок" />
        )}
        {onOpenDownloads && (
          <Button size="small" variant="ghost" onClick={onOpenDownloads}>
            Все загрузки
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="download-summary">
      <div className="row">
        <Icon name="downloads" />
        <span className="grow small">{summaryLine(summary)}</span>
        {summary.running > 0 && <span className="small mono">{summary.speedText ?? "скорость измеряется"}</span>}
      </div>
      {summary.active > 0 && (
        <DownloadProgress
          value={summary.percent}
          indeterminate={summary.percent === null && summary.running > 0}
          label="Общий прогресс активных загрузок"
        />
      )}
      {onOpenDownloads && (
        <Button size="small" variant="ghost" onClick={onOpenDownloads}>
          Все загрузки
        </Button>
      )}
    </div>
  );
}

export function DownloadSettingsForm({
  draft,
  limit,
  limitValid,
  dirty,
  saving,
  saved,
  error,
  onUpdate,
  onLimit,
  onChooseDir,
  onSave,
  onDiscard,
}: {
  draft: DownloadSettings | null;
  limit: string;
  limitValid: boolean;
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  error: string | null;
  onUpdate: (patch: Partial<DownloadSettings>) => void;
  onLimit: (v: string) => void;
  onChooseDir: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (!draft) return error ? <Alert>{error}</Alert> : <LoadingState text="Загружаю настройки…" />;
  return (
    <form
      className="stack settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (limitValid) onSave();
      }}
    >
      <Field label="Папка для загрузок">
        <div className="row">
          <Input className="grow" value={draft.downloadDir} readOnly title={draft.downloadDir} />
          <Button icon="folder" onClick={onChooseDir}>
            Выбрать
          </Button>
        </div>
      </Field>
      <div className="ui-field-row">
        <Field label="Одновременно">
          <Input type="number" min={1} max={20} value={draft.maxActive} onChange={(e) => onUpdate({ maxActive: Number(e.target.value) })} />
        </Field>
        <Field label="Соединений на файл">
          <Input type="number" min={1} max={32} value={draft.connections} onChange={(e) => onUpdate({ connections: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Ограничение скорости, МБ/с" hint="Пусто — без ограничения">
        <Input value={limit} onChange={(e) => onLimit(e.target.value)} inputMode="decimal" aria-invalid={!limitValid} />
      </Field>
      <Checkbox checked={draft.addToLibrary} onChange={(v) => onUpdate({ addToLibrary: v })}>
        Добавлять скачанные видео в библиотеку
      </Checkbox>
      {!limitValid && <Alert>Ограничение — неотрицательное число.</Alert>}
      {error && <Alert>{error}</Alert>}
      {saved && !dirty && <Alert tone="success">Сохранено.</Alert>}
      <div className="row">
        <Button variant="primary" type="submit" disabled={!limitValid || saving || !dirty}>
          {saving ? "Сохраняю…" : "Сохранить"}
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={onDiscard}>
            Отменить изменения
          </Button>
        )}
      </div>
    </form>
  );
}

/** One compact line: title, status, progress, facts and the same actions as the full list. */
export function ActiveDownloadRow({ vm, actions }: { vm: DownloadVM; actions: DownloadActions }) {
  const { DownloadProgress, DownloadStatus } = useRenderers();
  return (
    <li className="active-download" data-state={vm.state}>
      <span className="active-download__title ellipsis" title={vm.location}>
        {vm.title}
      </span>
      <DownloadStatus vm={vm} />
      <DownloadProgress
        className="active-download__progress"
        state={vm.state}
        value={vm.percent}
        indeterminate={vm.indeterminate}
        label={`Прогресс: ${vm.title}`}
      />
      <span className="small muted ellipsis active-download__facts">{downloadFacts(vm).join(" · ")}</span>
      <DownloadButtons vm={vm} actions={actions} compact />
    </li>
  );
}
