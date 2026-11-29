import { useState } from "react";
import { useCart } from "../../lib/cart";
import type { MenuItem } from "../../data/menu";
import { itemToCartLine } from "../../lib/whatsapp";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { ModifierModal } from "./ModifierModal";

export function AddToCartButton({
  item,
  compact = false,
  tone = "orange",
}: {
  item: MenuItem;
  compact?: boolean;
  tone?: "orange" | "ink" | "onOrange";
}) {
  const { add, setQty, lines } = useCart();
  const [added, setAdded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const hasModifiers = Boolean(item.modificadores && item.modificadores.length > 0);
  const qty = hasModifiers
    ? lines.filter((l) => l.id === item.id).reduce((s, l) => s + l.qty, 0)
    : (lines.find((l) => l.id === item.id && !(l.notes || "") && !l.modificadores?.length)?.qty ?? 0);

  const addClass =
    tone === "ink"
      ? "inline-flex min-h-10 items-center justify-center rounded-[var(--radius-cta)] border border-black/20 bg-transparent px-4 text-[13px] font-medium text-black transition hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
      : tone === "onOrange"
        ? "inline-flex min-h-10 items-center justify-center rounded-[var(--radius-cta)] border border-white/40 bg-transparent px-4 text-[13px] font-medium text-white transition hover:bg-black hover:border-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        : "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 py-2 text-[14px] font-medium text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";

  // Ink stepper sits on black — icons/qty must be white. Orange & onOrange stay black-on-light.
  const stepperOnDark = tone === "ink";
  const stepperBtn = stepperOnDark
    ? "flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    : tone === "onOrange"
      ? "flex h-8 w-8 items-center justify-center rounded-full text-black transition hover:bg-black/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
      : "flex h-8 w-8 items-center justify-center rounded-full text-black transition hover:bg-black/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
  const qtyCls = stepperOnDark
    ? "cari-pop min-w-6 text-center text-[13px] font-bold tabular-nums text-white"
    : "cari-pop min-w-6 text-center text-[13px] font-bold tabular-nums text-black";

  const handleAdd = () => {
    if (hasModifiers) {
      setModalOpen(true);
      return;
    }
    add(itemToCartLine(item));
    setAdded(true);
    window.dispatchEvent(new CustomEvent("cari:cart-added", { detail: { title: item.title } }));
    window.setTimeout(() => setAdded(false), 1200);
  };

  if (qty > 0 && !hasModifiers) {
    return (
      <span
        className={`inline-flex h-10 items-center justify-between gap-0.5 rounded-[var(--radius-cta)] p-1 ${
          tone === "orange"
            ? "bg-[var(--color-orange)]"
            : tone === "onOrange"
              ? "bg-white"
              : "bg-black"
        }`}
        role="group"
        aria-label={`Cantidad ${item.title}: ${qty}`}
      >
        <button
          type="button"
          aria-label={`Quitar uno de ${item.title}`}
          className={stepperBtn}
          onClick={() => setQty(item.id, qty - 1)}
        >
          <CariIcon name="minus" size={14} />
        </button>
        <span key={qty} className={qtyCls}>
          {qty}
        </span>
        <button
          type="button"
          aria-label={`Agregar uno más de ${item.title}`}
          className={stepperBtn}
          onClick={() => handleAdd()}
        >
          <CariIcon name="plus" size={14} />
        </button>
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label={
          added
            ? `${item.title} agregado`
            : hasModifiers
              ? `Personalizar y agregar ${item.title}`
              : `Agregar ${item.title}`
        }
        className={compact ? `${addClass} min-h-10 min-w-10 px-0` : addClass}
        onClick={handleAdd}
      >
        {compact ? (
          <CariMorphIcon from="plus" to="check" active={added} size={16} />
        ) : (
          <>
            <CariMorphIcon from="plus" to="check" active={added} size={15} />
            <span>
              {added ? "Agregado" : hasModifiers && qty > 0 ? `Agregar (${qty})` : "Agregar"}
            </span>
          </>
        )}
      </button>
      {hasModifiers && (
        <ModifierModal
          item={item}
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onConfirm={({ qty: chosenQty, unitPrice, modificadores, modificadoresLabels, notes }) => {
            const base = itemToCartLine(item);
            add({
              ...base,
              price: unitPrice,
              qty: chosenQty,
              notes,
              modificadores,
              modificadoresLabels,
            });
            setAdded(true);
            window.dispatchEvent(new CustomEvent("cari:cart-added", { detail: { title: item.title } }));
            window.setTimeout(() => setAdded(false), 1200);
          }}
        />
      )}
    </>
  );
}
