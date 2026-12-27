import { businessName, currentInstallationBrand, isCleanInstallation } from "../../lib/installation";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { formatPrice } from "../../data/menu";
import { telefonoWhatsApp } from "../../lib/clientes";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { CariIcon } from "../ui/CariIcon";
import { Card, EmptyState, inputClass, labelClass } from "../gm/ui";

type Ficha = {
  id: string;
  telefono: string;
  nombre: string | null;
  notas: string | null;
};

type PedidoMini = {
  id: string;
  codigo: string;
  estado: string;
  total_estimado: number;
  pagado_at: string | null;
  created_at: string;
};

type Coincidencia = {
  telefono: string;
  nombre: string | null;
  pedidos: number;
  ultimo: string | null;
};

function estadoLabel(estado: string) {
  return ESTADO_LABELS[estado as PedidoEstado] ?? estado.replace(/_/g, " ");
}

function fechaCorta(iso: string) {
  return new Date(iso).toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pagoLabel(pedido: PedidoMini) {
  if (pedido.estado === "cancelado" || pedido.estado === "no_disponible") return estadoLabel(pedido.estado);
  return pedido.pagado_at ? "Pagado" : "Pendiente";
}

export function ClienteFicha({
  supabase,
  token,
  layout = "card",
  onOpenPedido,
}: {
  supabase: SupabaseClient<Database>;
  token?: string;
  layout?: "card" | "split";
  onOpenPedido?: (codigo: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [pedidos, setPedidos] = useState<PedidoMini[]>([]);
  const [pedidosTotal, setPedidosTotal] = useState(0);
  const [pagado, setPagado] = useState(0);
  const [pendiente, setPendiente] = useState(0);
  const [recientes, setRecientes] = useState<Coincidencia[]>([]);
  const [coincidencias, setCoincidencias] = useState<Coincidencia[] | null>(null);
  const [nombre, setNombre] = useState("");
  const [notas, setNotas] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = Boolean(ficha) && (nombre !== (ficha?.nombre ?? "") || notas !== (ficha?.notas ?? ""));

  async function authToken() {
    if (token) return token;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  function applyFicha(body: {
    cliente?: Ficha | null;
    pedidos?: PedidoMini[];
    pedidos_total?: number;
    total_pagado?: number;
    total_pendiente?: number;
  }) {
    setFicha(body.cliente ?? null);
    setPedidos(body.pedidos ?? []);
    setPedidosTotal(body.pedidos_total ?? body.pedidos?.length ?? 0);
    setPagado(body.total_pagado ?? 0);
    setPendiente(body.total_pendiente ?? 0);
    setNombre(body.cliente?.nombre ?? "");
    setNotas(body.cliente?.notas ?? "");
    setCoincidencias(null);
  }

  async function loadRecientes() {
    const access = await authToken();
    if (!access) {
      setError("La sesión venció. Volvé a entrar.");
      return;
    }
    const res = await fetch("/api/pos/clientes", {
      headers: { Authorization: `Bearer ${access}` },
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      recientes?: Coincidencia[];
    } | null;
    if (!res.ok || !body?.ok) {
      setError(body?.error || "No se pudieron leer los clientes");
      return;
    }
    setRecientes(body.recientes ?? []);
  }

  useEffect(() => {
    void loadRecientes();
  }, [supabase, token]);

  async function search(raw = query) {
    setError(null);
    setSaved(false);
    setBusy(true);
    const access = await authToken();
    if (!access) {
      setBusy(false);
      setError("La sesión venció. Volvé a entrar.");
      return;
    }
    const res = await fetch(`/api/pos/clientes?q=${encodeURIComponent(raw)}`, {
      headers: { Authorization: `Bearer ${access}` },
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      cliente?: Ficha | null;
      pedidos?: PedidoMini[];
      pedidos_total?: number;
      total_pagado?: number;
      total_pendiente?: number;
      coincidencias?: Coincidencia[];
    } | null;
    setBusy(false);
    setSearched(true);
    if (!res.ok || !body?.ok) {
      setFicha(null);
      setPedidos([]);
      setCoincidencias(null);
      setError(body?.error || "No se pudo buscar");
      return;
    }
    if (body.coincidencias) {
      setFicha(null);
      setPedidos([]);
      setCoincidencias(body.coincidencias);
      return;
    }
    applyFicha(body);
  }

  async function openTelefono(telefono: string) {
    setQuery(telefono);
    await search(telefono);
  }

  function showLista() {
    setSearched(false);
    setFicha(null);
    setPedidos([]);
    setCoincidencias(null);
    setError(null);
    setSaved(false);
    void loadRecientes();
  }

  async function saveFicha() {
    if (!ficha || !dirty) return;
    const access = await authToken();
    if (!access) {
      setError("La sesión venció. Volvé a entrar.");
      return;
    }
    const res = await fetch("/api/pos/clientes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
      body: JSON.stringify({ id: ficha.id, nombre, notas }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !body?.ok) {
      setError(body?.error || "No se pudo guardar la ficha");
      return;
    }
    setFicha({ ...ficha, nombre: nombre.trim() || null, notas: notas.trim() || null });
    setNombre(nombre.trim());
    setNotas(notas.trim());
    setSaved(true);
    setError(null);
  }

  const wa = telefonoWhatsApp(ficha?.telefono);
  const searchForm = (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void search();
      }}
    >
      <label className="block">
        <span className={labelClass}>Cliente</span>
        <input
          className={`${inputClass} mt-1`}
          placeholder={`Teléfono, nombre o ${isCleanInstallation() ? currentInstallationBrand()?.prefijoPedido || "PED" : "CARI"}-…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-11 items-center justify-center bg-[var(--color-orange)] px-3 text-[13px] font-bold text-black disabled:opacity-45"
      >
        {busy ? "Buscando…" : "Buscar"}
      </button>
      {error && (
        <p className="text-[12px] text-red-200" role="alert">
          {error}
        </p>
      )}
    </form>
  );

  const lista = (items: Coincidencia[], emptyTitle: string, emptyDescription: string) =>
    items.length === 0 ? (
      <EmptyState
        className={layout === "split" ? "min-h-0 flex-1" : ""}
        title={emptyTitle}
        description={emptyDescription}
      />
    ) : (
      <ul className="divide-y divide-white/10 border border-white/10">
        {items.map((item) => (
          <li key={item.telefono}>
            <button
              type="button"
              onClick={() => void openTelefono(item.telefono)}
              className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-white/[0.04]"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-white">{item.nombre || "Sin nombre"}</span>
                <span className="mt-0.5 block text-[12px] text-white/55">
                  {item.telefono}
                  {item.ultimo ? ` · ${fechaCorta(item.ultimo)}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-[12px] text-white/45">Abrir</span>
            </button>
          </li>
        ))}
      </ul>
    );

  const pedidoRow = (pedido: PedidoMini) => {
    const body = (
      <>
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-white">{pedido.codigo}</span>
          <span className="mt-0.5 block text-[12px] text-white/55">
            {estadoLabel(pedido.estado)} · {pagoLabel(pedido)} · {fechaCorta(pedido.created_at)}
          </span>
        </span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-[var(--color-orange)]">
          {formatPrice(pedido.total_estimado)}
        </span>
      </>
    );
    if (!onOpenPedido) {
      return (
        <li key={pedido.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
          {body}
        </li>
      );
    }
    return (
      <li key={pedido.id}>
        <button
          type="button"
          onClick={() => onOpenPedido(pedido.codigo)}
          className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-white/[0.04]"
        >
          {body}
        </button>
      </li>
    );
  };

  const fichaView = (
    <div>
      {searched && (
        <button
          type="button"
          onClick={showLista}
          className="mb-3 text-[12px] font-medium text-white/65 transition hover:text-white"
        >
          Últimos clientes
        </button>
      )}
      {ficha ? (
        <>
          <label className="block">
            <span className={labelClass}>Nombre</span>
            <input
              className={`${inputClass} mt-1`}
              value={nombre}
              maxLength={80}
              onChange={(e) => {
                setNombre(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-[12px] text-white/55">{ficha.telefono}</p>
            {wa && (
              <>
                <a
                  href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hola${nombre.trim() ? ` ${nombre.trim()}` : ""}, te escribo de ${businessName("Cari Salty Food")}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`WhatsApp ${ficha.telefono}`}
                  title="WhatsApp"
                  className="inline-flex h-9 w-9 items-center justify-center text-[var(--color-muted)] transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  <CariIcon name="chat" size={16} />
                </a>
                <a
                  href={`tel:+${wa}`}
                  aria-label={`Llamar ${ficha.telefono}`}
                  title="Llamar"
                  className="inline-flex h-9 w-9 items-center justify-center text-[var(--color-muted)] transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  <CariIcon name="phone" size={16} />
                </a>
              </>
            )}
          </div>
        </>
      ) : (
        <p className="text-[15px] font-semibold text-white">Pedido sin teléfono</p>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums text-white/80">
        <p>Pagado: {formatPrice(pagado)}</p>
        <p>Pendiente: {formatPrice(pendiente)}</p>
      </div>
      {ficha && (
        <>
          <label className="mt-3 block">
            <span className={labelClass}>Notas</span>
            <textarea
              className={`${inputClass} mt-1 min-h-20`}
              value={notas}
              maxLength={500}
              onChange={(e) => {
                setNotas(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <button
            type="button"
            disabled={!dirty}
            onClick={() => void saveFicha()}
            className="mt-2 min-h-11 border border-white/15 px-3 text-[12px] font-medium text-white/80 transition hover:text-white disabled:opacity-45"
          >
            {saved ? "Ficha guardada" : "Guardar ficha"}
          </button>
        </>
      )}
      {pedidos.length > 0 && (
        <>
          <p className="mt-3 text-[12px] text-white/55">
            {pedidosTotal > pedidos.length
              ? `Últimos ${pedidos.length} de ${pedidosTotal} pedidos`
              : `${pedidosTotal} ${pedidosTotal === 1 ? "pedido" : "pedidos"}`}
          </p>
          <ul className="mt-2 divide-y divide-white/10 border border-white/10">{pedidos.map(pedidoRow)}</ul>
        </>
      )}
    </div>
  );

  const result = !searched ? (
    <div className={layout === "split" ? "flex min-h-0 flex-1 flex-col" : ""}>
      <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.12em] text-[var(--color-muted)]">Últimos clientes</p>
      {lista(recientes, "Sin clientes todavía", "Cuando entre un pedido con teléfono, aparece acá.")}
    </div>
  ) : error ? (
    <EmptyState
      className={layout === "split" ? "min-h-0 flex-1" : ""}
      title="No se pudo abrir la ficha"
      description="Revisá el teléfono, el nombre o el código e intentá de nuevo."
      action={
        <button type="button" onClick={showLista} className="text-[12px] font-medium text-white/70 hover:text-white">
          Últimos clientes
        </button>
      }
    />
  ) : coincidencias ? (
    <div>
      <button
        type="button"
        onClick={showLista}
        className="mb-3 text-[12px] font-medium text-white/65 transition hover:text-white"
      >
        Últimos clientes
      </button>
      <p className="mb-2 text-[12px] text-white/55">
        {coincidencias.length} {coincidencias.length === 1 ? "coincidencia" : "coincidencias"}
      </p>
      {lista(coincidencias, "Sin resultados", "No encontramos ese nombre.")}
    </div>
  ) : !ficha && pedidos.length === 0 ? (
    <EmptyState
      className={layout === "split" ? "min-h-0 flex-1" : ""}
      title="Sin pedidos"
      description="No encontramos pedidos para esa búsqueda."
      action={
        <button type="button" onClick={showLista} className="text-[12px] font-medium text-white/70 hover:text-white">
          Últimos clientes
        </button>
      }
    />
  ) : (
    fichaView
  );

  if (layout === "split") {
    return (
      <div className="staff-split">
        <div className="lg:cari-scroll-ghost lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <Card className="p-3">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Cliente</h2>
            <p className="mt-1 text-[12px] leading-snug text-white/55">Buscá por teléfono, nombre o código del pedido.</p>
            <div className="mt-3">{searchForm}</div>
          </Card>
        </div>
        <div className="cari-scroll-ghost flex min-h-[16rem] min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain border border-white/10 bg-[var(--color-panel)] p-3 lg:h-full lg:min-h-0 lg:pr-3">
          {result}
        </div>
      </div>
    );
  }

  return (
    <section className="border border-white/10 bg-[var(--color-panel)] p-3">
      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Cliente</h2>
      <div className="mt-2">{searchForm}</div>
      <div className="mt-3">{result}</div>
    </section>
  );
}
