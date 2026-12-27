import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CariIcon } from "../ui/CariIcon";

export const menuSelectFieldClass =
  "min-h-11 w-full border border-white/15 bg-black/40 px-2.5 text-base text-white transition hover:border-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:text-[13px]";

export const menuSelectCompactClass =
  "h-11 w-full border border-white/15 bg-black/40 px-2.5 text-[13px] text-white transition hover:border-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:text-[12px]";

export function MenuSelect({
  id,
  label,
  title,
  value,
  options,
  disabled,
  invalid,
  onChange,
  className = "",
  buttonClassName = menuSelectFieldClass,
}: {
  id?: string;
  label: string;
  title?: string;
  value: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
  className?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(
    null,
  );
  const current = options.find((option) => option.value === value)?.label ?? value;

  const place = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - 16);
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const openUp = below < 168 && above > below;
    const maxHeight = Math.min(280, Math.max(120, openUp ? above : below));
    setMenu(
      openUp
        ? { bottom: window.innerHeight - rect.top + 4, left, width, maxHeight }
        : { top: rect.bottom + 4, left, width, maxHeight },
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    setActive(value);
    place();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const hideIfGone = () => {
      const button = buttonRef.current;
      if (!button || button.getClientRects().length === 0) setOpen(false);
      else place();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("resize", hideIfGone);
    window.addEventListener("scroll", hideIfGone, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("resize", hideIfGone);
      window.removeEventListener("scroll", hideIfGone, true);
    };
  }, [open, place, value]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[data-active='true']")?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const tick = () => {
      const button = buttonRef.current;
      if (!button || button.getClientRects().length === 0) {
        setOpen(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const move = (delta: number) => {
    const index = Math.max(0, options.findIndex((option) => option.value === active));
    const next = options[Math.min(options.length - 1, Math.max(0, index + delta))];
    if (next) setActive(next.value);
  };

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        title={title}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) setOpen(true);
            else move(event.key === "ArrowDown" ? 1 : -1);
          } else if (open && event.key === "Enter") {
            event.preventDefault();
            if (active !== value) onChange(active);
            setOpen(false);
          }
        }}
        className={`flex items-center justify-between gap-2 text-left ${buttonClassName}`}
      >
        <span className="min-w-0 truncate">{current}</span>
        <CariIcon name="down" size={14} className={`shrink-0 text-white/55 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open &&
        menu &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={label}
            className="cari-scroll-ghost fixed z-[110] overflow-y-auto border border-white/10 bg-[var(--color-panel)] py-1 shadow-[var(--shadow-lift)]"
            style={{ top: menu.top, bottom: menu.bottom, left: menu.left, width: menu.width, maxHeight: menu.maxHeight }}
          >
            {options.map((option) => {
              const selected = option.value === value;
              const highlighted = option.value === active;
              return (
                <button
                  key={option.value || "empty"}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-active={highlighted ? "true" : undefined}
                  onMouseEnter={() => setActive(option.value)}
                  onClick={() => {
                    if (option.value !== value) onChange(option.value);
                    setOpen(false);
                    buttonRef.current?.focus();
                  }}
                  className={`flex min-h-10 w-full items-center justify-between gap-3 px-3 text-left text-[13px] transition ${
                    highlighted ? "bg-white/[0.06] text-white" : "text-white/75"
                  }`}
                >
                  <span className="min-w-0">{option.label}</span>
                  {selected && <CariIcon name="check" size={14} className="shrink-0 text-[var(--color-orange)]" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
