// Shared primitives. Every theme and layout renders through these; they read only semantic tokens.
import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Icon, type IconName } from "./icons";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

type Variant = "default" | "primary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "normal" | "small";
  icon?: IconName;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "normal", icon, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        "ui-button",
        variant !== "default" && `ui-button--${variant}`,
        size === "small" && "ui-button--small",
        className,
      )}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {icon && (typeof children === "string" || typeof children === "number") ? <span className="ui-button__label">{children}</span> : children}
    </button>
  );
});

interface IconButtonProps extends Omit<ButtonProps, "icon" | "children"> {
  icon: IconName;
  /** Accessible name; also shown as the native tooltip. */
  label: string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = "ghost", size = "normal", className, title, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={title ?? label}
      className={cx(
        "ui-button ui-icon-button",
        variant !== "default" && `ui-button--${variant}`,
        size === "small" && "ui-button--small",
        className,
      )}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
});

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx("ui-input", className)} {...rest} />;
});

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cx("ui-search", className)}>
      <Icon name="search" />
      <input
        className="ui-input"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx("ui-select", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx("ui-textarea", className)} {...rest} />;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="ui-field">
      <span>{label}</span>
      {children}
      {hint && <span className="ui-field__hint">{hint}</span>}
    </label>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="ui-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  /** Show only the icon; the label stays the accessible name. */
  iconOnly?: boolean;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: ReactKeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (i + d + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div className="ui-segmented" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.iconOnly ? o.label : undefined}
          title={o.iconOnly ? o.label : undefined}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {o.icon && <Icon name={o.icon} />}
          {!o.iconOnly && o.label}
        </button>
      ))}
    </div>
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export function Badge({ tone = "neutral", icon, children }: { tone?: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={cx("ui-badge", tone !== "neutral" && `ui-badge--${tone}`)}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

export interface ProgressProps {
  /** 0..100, or null when the total is not known yet. */
  value: number | null;
  tone?: "accent" | "success" | "danger" | "neutral";
  /** Animate as "working, amount unknown". */
  indeterminate?: boolean;
  label: string;
  className?: string;
}

export function Progress({ value, tone = "accent", indeterminate, label, className }: ProgressProps) {
  return (
    <div
      className={cx(
        "ui-progress",
        tone !== "accent" && `ui-progress--${tone}`,
        indeterminate && "ui-progress--indeterminate",
        className,
      )}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value)}
      aria-valuetext={value === null ? "неизвестно" : undefined}
    >
      <div className="ui-progress__bar" style={{ width: `${value ?? 0}%` }} />
    </div>
  );
}

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("ui-card", className)} {...rest}>
      {children}
    </div>
  );
}

export function Panel({
  title,
  actions,
  children,
  className,
  as: Tag = "section",
  label,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: "section" | "aside";
  label?: string;
}) {
  return (
    <Tag className={cx("ui-panel", className)} aria-label={label}>
      {(title || actions) && (
        <header className="ui-panel__header">
          {typeof title === "string" ? <h2>{title}</h2> : title}
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      <div className="ui-panel__body">{children}</div>
    </Tag>
  );
}

export function Tooltip({
  text,
  children,
  placement = "right",
}: {
  text: string;
  children: ReactNode;
  placement?: "right" | "bottom";
}) {
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <span
      className="ui-tooltip-host"
      onMouseEnter={() => setShown(true)}
      onMouseLeave={() => setShown(false)}
      onFocus={() => setShown(true)}
      onBlur={() => setShown(false)}
      aria-describedby={shown ? id : undefined}
    >
      {children}
      {shown && (
        <span role="tooltip" id={id} className="ui-tooltip" data-placement={placement}>
          {text}
        </span>
      )}
    </span>
  );
}

export function EmptyState({ icon = "info", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="ui-state" role="status">
      <Icon name={icon} />
      <div className="ui-state__title">{title}</div>
      {children && <div>{children}</div>}
    </div>
  );
}

export function LoadingState({ text = "Загрузка…" }: { text?: string }) {
  return (
    <div className="ui-state" role="status" aria-live="polite">
      <span className="ui-spinner" aria-hidden />
      <div>{text}</div>
    </div>
  );
}

export function Alert({
  tone = "danger",
  children,
  onDismiss,
}: {
  tone?: "danger" | "info" | "success";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className={`ui-alert ui-alert--${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon name={tone === "danger" ? "alert" : tone === "success" ? "check" : "info"} />
      <div className="grow">{children}</div>
      {onDismiss && <IconButton icon="close" label="Скрыть" size="small" onClick={onDismiss} />}
    </div>
  );
}

export const ErrorState = ({ children }: { children: ReactNode }) => <Alert tone="danger">{children}</Alert>;

export interface MenuItem {
  label: string;
  icon?: IconName;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Makes it a checkable item (menuitemcheckbox). */
  checked?: boolean;
}

/** A popup menu at a screen point. Arrow keys move, Enter selects, Escape closes. */
export function Menu({
  items,
  at,
  onClose,
  label,
}: {
  items: MenuItem[];
  at: { x: number; y: number };
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)),
    });
    el.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [at]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const all = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      all[(i + d + all.length) % all.length]?.focus();
    }
  };

  return (
    <div
      ref={ref}
      className="ui-menu"
      role="menu"
      aria-label={label}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={onKeyDown}
    >
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={it.checked}
          className={it.danger ? "danger" : undefined}
          aria-disabled={it.disabled || undefined}
          tabIndex={-1}
          onClick={() => {
            if (it.disabled) return;
            onClose();
            it.onSelect();
          }}
        >
          {it.checked !== undefined ? (
            <span className="ui-menu__check">{it.checked && <Icon name="check" />}</span>
          ) : (
            it.icon && <Icon name={it.icon} />
          )}
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** A modal dialog for in-app forms. System confirmations stay native (see platform/dialogs). */
export function Dialog({
  title,
  children,
  footer,
  onClose,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
    return () => prev?.focus?.();
  }, []);
  return (
    <div className="ui-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="ui-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="ui-panel__header">
          <h2 id={titleId}>{title}</h2>
          <IconButton icon="close" label="Закрыть" onClick={onClose} />
        </header>
        <div className="ui-dialog__body">{children}</div>
        {footer && <footer className="ui-dialog__footer">{footer}</footer>}
      </div>
    </div>
  );
}

/**
 * A draggable divider between two panes. Arrow keys (and Shift for bigger steps) are the
 * keyboard alternative to dragging; Home/End jump to the limits.
 */
export function Splitter({
  orientation,
  value,
  min,
  max,
  onChange,
  label,
  invert = false,
}: {
  /** "vertical" divides left/right panes, "horizontal" top/bottom. */
  orientation: "vertical" | "horizontal";
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  /** The controlled pane is after the divider (right or bottom): dragging toward it shrinks it. */
  invert?: boolean;
}) {
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = orientation === "vertical" ? e.clientX : e.clientY;
    const startValue = value;
    const move = (ev: PointerEvent) => {
      const delta = (orientation === "vertical" ? ev.clientX : ev.clientY) - start;
      onChange(clamp(startValue + (invert ? -delta : delta)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    const grow = orientation === "vertical" ? ["ArrowRight"] : ["ArrowDown"];
    const shrink = orientation === "vertical" ? ["ArrowLeft"] : ["ArrowUp"];
    let d = 0;
    if (grow.includes(e.key)) d = step;
    else if (shrink.includes(e.key)) d = -step;
    else if (e.key === "Home") return (e.preventDefault(), onChange(min));
    else if (e.key === "End") return (e.preventDefault(), onChange(max));
    if (!d) return;
    e.preventDefault();
    onChange(clamp(value + (invert ? -d : d)));
  };
  return (
    <div
      className="ui-splitter"
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}
