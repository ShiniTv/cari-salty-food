import { formatPrice } from "../../data/menu";
import { lineasConciliacion, type ConciliacionReporte } from "../../lib/reportes";

function money(n: number): string {
  return `${n < 0 ? "-" : ""}${formatPrice(Math.abs(n))}`;
}

export function ConciliacionReportePanel({ conciliacion }: { conciliacion: ConciliacionReporte }) {
  const revisar = conciliacion.pedidos_con_diferencia > 0 || conciliacion.no_explicada_usd !== 0;
  return (
    <details className="shrink-0 border border-white/10 bg-white/[0.02] px-3 py-2 text-[12px]">
      <summary className="cursor-pointer select-none text-white/80">
        <span className="font-semibold">Conciliación de pagos</span>
        <span className="ml-2 text-white/55">
          Registro {money(conciliacion.libro_usd)} · Reporte anterior {money(conciliacion.anterior_usd)} · Diferencia{" "}
          {money(conciliacion.diferencia_usd)}
        </span>
        {revisar && <span className="ml-2 font-semibold text-amber-200">Revisar diferencias</span>}
      </summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-left">
          <thead className="text-white/55">
            <tr>
              <th className="py-1 pr-3 font-medium">Concepto</th>
              <th className="py-1 pr-3 text-right font-medium">USD</th>
              <th className="hidden py-1 font-medium sm:table-cell">Explicación</th>
            </tr>
          </thead>
          <tbody>
            {lineasConciliacion(conciliacion).map((l) => (
              <tr key={l.clave} className={`border-t border-white/10 ${l.total ? "font-semibold text-white" : "text-white/80"}`}>
                <td className="py-1.5 pr-3">
                  {l.concepto}
                  <span className="block text-[11px] font-normal text-white/45 sm:hidden">{l.explicacion}</span>
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">{money(l.monto)}</td>
                <td className="hidden py-1.5 font-normal text-white/50 sm:table-cell">{l.explicacion}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-white/45">
          Ventas y contabilidad agrupan cada movimiento por su fecha. La caja agrupa los movimientos por turno,
          incluidos los cobros recibidos antes de abrirla.
        </p>
      </div>
    </details>
  );
}
