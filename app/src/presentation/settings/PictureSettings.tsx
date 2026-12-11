import type { PictureStatus } from "../../api";
import { Alert, Button, Checkbox, Field, Input, LoadingState } from "../../ui/primitives";

export function PictureSettingsForm({
  status,
  path,
  pathDirty,
  saving,
  error,
  onAutoFrames,
  onPath,
  onChoosePath,
  onSavePath,
}: {
  status: PictureStatus | null;
  path: string;
  pathDirty: boolean;
  saving: boolean;
  error: string | null;
  onAutoFrames: (on: boolean) => void;
  onPath: (p: string) => void;
  onChoosePath: () => void;
  onSavePath: () => void;
}) {
  if (!status) return error ? <Alert>{error}</Alert> : <LoadingState text="Загружаю настройки…" />;
  return (
    <form
      className="stack settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSavePath();
      }}
    >
      <Checkbox checked={status.autoFrames} disabled={saving} onChange={onAutoFrames}>
        Брать кадр из середины фильма для карточек без картинки
      </Checkbox>
      <Field label="ffmpeg" hint="Пусто — искать ffmpeg в PATH. Можно указать ffmpeg.exe или его папку.">
        <div className="row">
          <Input className="grow" value={path} onChange={(e) => onPath(e.target.value)} placeholder="найти автоматически" spellCheck={false} />
          <Button icon="folder" onClick={onChoosePath}>
            Выбрать
          </Button>
        </div>
      </Field>
      {status.ffmpeg ? (
        <p className="small muted picture-status" role="status">
          Используется <span className="mono">{status.ffmpeg}</span>
          {status.autoFrames && status.pending > 0 ? ` · ждут кадра: ${status.pending}` : ""}
        </p>
      ) : (
        <Alert tone="info">
          ffmpeg не найден, поэтому кадры не берутся. Установите его (например, командой <span className="mono">winget install ffmpeg</span>) или укажите путь. Свои картинки работают и без него.
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="row">
        <Button variant="primary" type="submit" disabled={saving || !pathDirty}>
          {saving ? "Сохраняю…" : "Сохранить путь"}
        </Button>
      </div>
    </form>
  );
}
