import type { UpdateChannel, UpdateInfo, UpdateProgress, UpdateStatus } from "../../api";
import { formatBytes } from "../../format";
import { Alert, Button, Checkbox, LoadingState, Progress, SegmentedControl } from "../../ui/primitives";

const CHANNELS = [
  { value: "stable" as const, label: "Stable" },
  { value: "preview" as const, label: "Preview" },
];

const CHANNEL_HINT: Record<UpdateChannel, string> = {
  stable: "Стабильные выпуски, прошедшие проверку.",
  preview: "Предварительные сборки с новыми функциями до их выхода в Stable. Могут содержать ошибки.",
};

export function UpdateSettingsForm({
  status,
  update,
  checked,
  checking,
  saving,
  installing,
  progress,
  error,
  onChannel,
  onAutoCheck,
  onCheck,
  onInstall,
}: {
  status: UpdateStatus | null;
  update: UpdateInfo | null;
  checked: boolean;
  checking: boolean;
  saving: boolean;
  installing: boolean;
  progress: UpdateProgress | null;
  error: string | null;
  onChannel: (c: UpdateChannel) => void;
  onAutoCheck: (on: boolean) => void;
  onCheck: () => void;
  onInstall: () => void;
}) {
  if (!status) return error ? <Alert>{error}</Alert> : <LoadingState text="Загружаю настройки…" />;
  const busy = saving || checking || installing;
  return (
    <div className="stack settings-form">
      <p className="small muted" role="status">
        Установлена версия <span className="mono">{status.currentVersion}</span>
      </p>
      <div className="stack update-channel">
        <div className="row">
          <span className="small muted">Канал обновлений</span>
          <SegmentedControl label="Канал обновлений" value={status.channel} options={CHANNELS} onChange={(c) => !installing && onChannel(c)} />
        </div>
        <span className="ui-field__hint">{CHANNEL_HINT[status.channel]}</span>
      </div>
      <Checkbox checked={status.autoCheck} disabled={saving} onChange={onAutoCheck}>
        Проверять обновления при запуске
      </Checkbox>
      {!status.enabled && (
        <Alert tone="info">Эта сборка сделана без ключа подписи обновлений, поэтому обновляться она не может. Обновления работают в версиях со страницы выпусков на GitHub.</Alert>
      )}
      {status.enabled && update && <UpdateOffer update={update} installing={installing} progress={progress} onInstall={onInstall} />}
      {status.enabled && checked && !update && !error && (
        <p className="small muted" role="status">
          Обновлений нет: у вас последняя версия канала {status.channel === "stable" ? "Stable" : "Preview"}.
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      {status.enabled && (
        <div className="row">
          <Button icon="refresh" onClick={onCheck} disabled={busy}>
            {checking ? "Проверяю…" : "Проверить обновления"}
          </Button>
        </div>
      )}
    </div>
  );
}

function UpdateOffer({
  update,
  installing,
  progress,
  onInstall,
}: {
  update: UpdateInfo;
  installing: boolean;
  progress: UpdateProgress | null;
  onInstall: () => void;
}) {
  const rollback = update.kind === "rollback";
  const percent = progress?.total ? (progress.downloaded / progress.total) * 100 : null;
  return (
    <Alert tone="info">
      <div className="stack">
        <strong>
          {rollback ? `Можно вернуться на стабильную версию ${update.version}` : `Доступна версия ${update.version}`}
        </strong>
        {rollback && (
          <span className="small">
            У вас предварительная сборка {update.currentVersion}. Стабильная версия ставится поверх неё, переустанавливать приложение не нужно; перед установкой будет сделана копия базы.
          </span>
        )}
        {update.notes && <span className="small update-notes">{update.notes}</span>}
        {installing ? (
          <>
            <Progress value={percent} indeterminate={percent === null} label="Загрузка обновления" />
            <span className="small">
              {progress ? `Загружено ${formatBytes(progress.downloaded)}${progress.total ? ` из ${formatBytes(progress.total)}` : ""}` : "Начинаю загрузку…"}
              . После загрузки приложение закроется и запустится новая версия.
            </span>
          </>
        ) : (
          <div className="row">
            <Button variant="primary" onClick={onInstall}>
              {rollback ? `Вернуться на ${update.version}` : `Установить ${update.version}`}
            </Button>
          </div>
        )}
      </div>
    </Alert>
  );
}
