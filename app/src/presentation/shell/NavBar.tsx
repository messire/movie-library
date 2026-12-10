import type { ReactNode } from "react";
import type { Section } from "../../features/navigation";
import { useRenderers } from "../../themes/renderers";
import { Icon, type IconName } from "../../ui/icons";
import { Tooltip } from "../../ui/primitives";

export interface NavItem {
  id: Section;
  title: string;
  icon: IconName;
  /** Small counter, e.g. active downloads. */
  badge?: string | null;
}

/**
 * Section navigation. "sidebar" — labelled vertical list, "top" — horizontal bar,
 * "rail" — icons only with tooltips (the label stays the accessible name).
 */
export function NavBar({
  variant,
  items,
  current,
  onGo,
  extra,
}: {
  variant: "sidebar" | "top" | "rail";
  items: NavItem[];
  current: Section;
  onGo: (s: Section) => void;
  extra?: ReactNode;
}) {
  const { Brand } = useRenderers();
  return (
    <nav className={`nav nav--${variant}`} aria-label="Разделы">
      <Brand compact={variant === "rail"} />
      <ul className="nav__items">
        {items.map((it) => {
          const button = (
            <button
              className="nav__item"
              aria-current={it.id === current ? "page" : undefined}
              aria-label={variant === "rail" ? it.title : undefined}
              onClick={() => onGo(it.id)}
            >
              <Icon name={it.icon} />
              {variant !== "rail" && <span className="nav__label">{it.title}</span>}
              {it.badge && <span className="nav__badge">{it.badge}</span>}
            </button>
          );
          return (
            <li key={it.id}>
              {variant === "rail" ? (
                <Tooltip text={it.badge ? `${it.title}: ${it.badge}` : it.title}>{button}</Tooltip>
              ) : (
                button
              )}
            </li>
          );
        })}
      </ul>
      {extra && <div className="nav__extra">{extra}</div>}
    </nav>
  );
}
