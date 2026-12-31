import { formatPrice } from "../../data/menu";
import { lineasConciliacion, type ConciliacionReporte } from "../../lib/reportes";
import { Disclosure } from "./PanelKit";
import { Badge } from "./ui";

function money(n: number): string {
  return `${n < 0 ? "-" : ""}${formatPrice(Math.abs(n))}`;
}

export function ConciliacionReportePanel({ conciliacion }: { conciliacion: ConciliacionReporte }) {
  const revisar = conciliacion.pedidos_con_diferencia > 0 || conciliacion.no_explicada_usd !== 0;
  const cifras: [string, number][] = [
    ["Registro", conciliacion.libro_usd],
    ["Reporte anterior", conciliacion.anterior_usd],
    ["Diferencia", conciliacion.diferencia_usd],
  ];
  return (
    <Disclosure
      className={`shrink-0 border bg-[var(--color-panel)] text-[12px] ${revisar ? "border-[var(--color-orange)]/40" : "border-white/10"}`}
      summaryClassName="px-3 py-2"
      bodyClassName="border-t border-white/10"
      summary={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-[13px] uppercase tracking-tight text-white">Conciliación de pagos</span>
            {revisar && <Badge tone="orange">Revisar diferencias</Badge>}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-white/55 sm:ml-auto">
            {cifras.map(([label, value]) => (
              <span key={label} className="whitespace-nowrap">
                {label} <span className="ml-0.5 font-medium tabular-nums text-white">{money(value)}</span>
              </span>
            ))}
          </span>
        </span>
      }
    >
      <div className="cari-scroll-ghost max-h-64 overflow-y-auto px-3 pb-2.5 pt-1">
        <table className="w-full text-left">
          <thead className="text-[11px] uppercase tracking-wider text-white/50">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Concepto</th>
              <th className="py-1.5 text-right font-medium sm:pr-5">Monto</th>
              <th className="hidden py-1.5 font-medium sm:table-cell">Explicación</th>
            </tr>
          </thead>
          <tbody>
            {lineasConciliacion(conciliacion).map((l) => (
              <tr key={l.clave} className={`border-t ${l.total ? "border-white/15 font-semibold text-white" : "border-white/[0.06] text-white/80"}`}>
                <td className="py-1.5 pr-3 align-top">
                  {l.concepto}
                  <span className="block text-[11px] font-normal leading-snug text-white/50 sm:hidden">{l.explicacion}</span>
                </td>
                <td className="whitespace-nowrap py-1.5 text-right align-top tabular-nums sm:pr-5">{money(l.monto)}</td>
                <td className="hidden py-1.5 align-top font-normal text-white/55 sm:table-cell">{l.explicacion}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11px] leading-snug text-white/50">
          Ventas y contabilidad agrupan cada movimiento por su fecha. La caja agrupa los movimientos por turno,
          incluidos los cobros recibidos antes de abrirla.
        </p>
      </div>
    </Disclosure>
  );
}
