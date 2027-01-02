import type { ModifierGroup, ModifierOption } from "../../lib/modificadores";
import { inputClass, labelClass, Toggle } from "./ui";

type Props = {
  value: ModifierGroup[];
  onChange: (next: ModifierGroup[]) => void;
};

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ModificadoresEditor({ value, onChange }: Props) {
  function addGroup() {
    onChange([
      ...value,
      {
        id: makeId("grp"),
        nombre: "Extras",
        requerido: false,
        max: 3,
        opciones: [{ id: makeId("opt"), nombre: "Extra queso", precio: 1, disponible: true }],
      },
    ]);
  }

  function updateGroup(idx: number, patch: Partial<ModifierGroup>) {
    onChange(value.map((g, i) => (i === idx ? { ...g, ...patch } : g)));
  }

  function removeGroup(idx: number) {
    onChange(value.filter((_, i) => i !== idx));
  }

  function addOption(gIdx: number) {
    const group = value[gIdx];
    updateGroup(gIdx, {
      opciones: [
        ...group.opciones,
        { id: makeId("opt"), nombre: "", precio: 0, disponible: true },
      ],
    });
  }

  function updateOption(gIdx: number, oIdx: number, patch: Partial<ModifierOption>) {
    const group = value[gIdx];
    updateGroup(gIdx, {
      opciones: group.opciones.map((o, i) => (i === oIdx ? { ...o, ...patch } : o)),
    });
  }

  function removeOption(gIdx: number, oIdx: number) {
    const group = value[gIdx];
    if (group.opciones.length <= 1) return;
    updateGroup(gIdx, {
      opciones: group.opciones.filter((_, i) => i !== oIdx),
    });
  }

  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={labelClass}>Extras y modificadores</span>
          <p className="mt-0.5 text-[11px] leading-snug text-white/45">
            Opcionales o obligatorios (ej. término, salsas, extra queso).
          </p>
        </div>
        <button
          type="button"
          onClick={addGroup}
          className="shrink-0 whitespace-nowrap border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-white/85 transition hover:border-[var(--color-orange)] hover:text-white"
        >
          + Grupo
        </button>
      </div>

      {value.length === 0 ? (
        <p className="border border-dashed border-white/10 px-3 py-3 text-center text-[12px] text-white/35">
          Sin modificadores. El cliente agrega este producto directo en 1 clic.
        </p>
      ) : (
        <div className="space-y-3">
          {value.map((group, gIdx) => (
            <div
              key={group.id}
              className="space-y-2.5 border border-white/12 bg-black/30 p-3"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  placeholder="Nombre del grupo (ej. Extras, Salsas)"
                  value={group.nombre}
                  onChange={(e) => updateGroup(gIdx, { nombre: e.target.value })}
                  className={`${inputClass} flex-1 py-1.5 sm:text-[13px]`}
                />
                <button
                  type="button"
                  onClick={() => removeGroup(gIdx)}
                  className="px-2 py-1.5 text-[11px] text-red-300/80 hover:text-red-200"
                  aria-label={`Eliminar grupo ${group.nombre}`}
                >
                  Quitar
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                <label className="flex items-center gap-2 text-white/70">
                  <span>Obligatorio</span>
                  <Toggle
                    checked={group.requerido}
                    label="Obligatorio"
                    onChange={() => updateGroup(gIdx, { requerido: !group.requerido })}
                  />
                </label>
                <label className="flex items-center gap-1.5 text-white/70">
                  <span>Máx. opciones</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={group.max}
                    onChange={(e) =>
                      updateGroup(gIdx, {
                        max: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-16 border border-white/15 bg-black/50 px-2 py-1 text-center text-base text-white sm:w-14 sm:text-[12px]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                {group.opciones.map((opt, oIdx) => (
                  <div key={opt.id} className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                    <input
                      type="text"
                      required
                      placeholder="Opción (ej. Extra queso)"
                      value={opt.nombre}
                      onChange={(e) => updateOption(gIdx, oIdx, { nombre: e.target.value })}
                      className={`${inputClass} min-w-[8.5rem] flex-1 py-1.5 sm:text-[12px]`}
                    />
                    <div className="relative w-24 shrink-0">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-white/40">
                        $
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        inputMode="decimal"
                        aria-label="Precio extra USD"
                        value={opt.precio}
                        onChange={(e) =>
                          updateOption(gIdx, oIdx, {
                            precio: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className={`${inputClass} py-1.5 pl-5 text-right tabular-nums sm:text-[12px]`}
                      />
                    </div>
                    <button
                      type="button"
                      title={opt.disponible === false ? "Agotado — clic para activar" : "Disponible"}
                      onClick={() =>
                        updateOption(gIdx, oIdx, { disponible: opt.disponible === false })
                      }
                      className={`shrink-0 border px-2 py-1.5 text-[10px] font-medium uppercase ${
                        opt.disponible === false
                          ? "border-red-400/35 bg-red-500/10 text-red-200"
                          : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                      }`}
                    >
                      {opt.disponible === false ? "Off" : "On"}
                    </button>
                    {group.opciones.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeOption(gIdx, oIdx)}
                        aria-label="Quitar opción"
                        className="px-1.5 text-[13px] text-white/40 hover:text-red-300"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => addOption(gIdx)}
                  className="text-[11px] font-medium text-[var(--color-orange)] hover:underline"
                >
                  + Agregar opción
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
