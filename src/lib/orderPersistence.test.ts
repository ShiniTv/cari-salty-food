import { beforeEach, describe, expect, it } from "vitest";
import {
  activeOrderStore,
  clearCheckoutDraft,
  clearJustCreatedOrder,
  clearPaymentDraft,
  isTerminalPedidoEstado,
  JUST_CREATED_TTL_MS,
  ORDER_PERSISTENCE_TTL_MS,
  readCheckoutDraft,
  readCustomerProfile,
  readCheckoutWasOpen,
  readJustCreatedOrder,
  readPaymentDraft,
  saveCheckoutDraft,
  saveCustomerProfile,
  saveJustCreatedOrder,
  savePaymentDraft,
  setCheckoutWasOpen,
} from "./orderPersistence";

describe("orderPersistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    activeOrderStore.resetForTests();
  });

  describe("isTerminalPedidoEstado", () => {
    it("recognizes terminal states only", () => {
      expect(isTerminalPedidoEstado("entregado")).toBe(true);
      expect(isTerminalPedidoEstado("cancelado")).toBe(true);
      expect(isTerminalPedidoEstado("no_disponible")).toBe(true);
      expect(isTerminalPedidoEstado("nuevo")).toBe(false);
      expect(isTerminalPedidoEstado("esperando_pago")).toBe(false);
      expect(isTerminalPedidoEstado("en_camino")).toBe(false);
      expect(isTerminalPedidoEstado(null)).toBe(false);
    });
  });

  describe("activeOrderStore", () => {
    it("persists an active order and restores it after reload", () => {
      const t0 = 1_700_000_000_000;
      activeOrderStore.save(
        { codigo: "cari-ab12", estado: "nuevo", total: 14.5 },
        t0,
      );

      activeOrderStore.resetForTests();
      const restored = activeOrderStore.getSnapshot();
      expect(restored).toBeNull(); // expired vs Date.now(), so test with current timestamp

      const now = Date.now();
      activeOrderStore.save(
        { codigo: "cari-ab12", estado: "nuevo", total: 14.5 },
        now,
      );
      activeOrderStore.resetForTests();
      const fresh = activeOrderStore.getSnapshot();
      expect(fresh).not.toBeNull();
      expect(fresh?.codigo).toBe("CARI-AB12");
      expect(fresh?.estado).toBe("nuevo");
      expect(fresh?.total).toBe(14.5);
    });

    it("preserves createdAt when updating status of the same order", () => {
      const now = Date.now();
      activeOrderStore.save(
        { codigo: "CARI-1111", estado: "nuevo", total: 12 },
        now - 60_000,
      );
      activeOrderStore.syncStatus(
        "CARI-1111",
        "esperando_pago",
        "Esperando tu pago",
        12,
        now,
      );
      const snap = activeOrderStore.getSnapshot();
      expect(snap?.estado).toBe("esperando_pago");
      expect(snap?.estado_label).toBe("Esperando tu pago");
      expect(snap?.createdAt).toBe(now - 60_000);
      expect(snap?.updatedAt).toBe(now);
    });

    it("clears automatically on terminal states", () => {
      const now = Date.now();
      activeOrderStore.save({ codigo: "CARI-2222", estado: "en_camino", total: 20 }, now);
      expect(activeOrderStore.getSnapshot()?.codigo).toBe("CARI-2222");

      activeOrderStore.syncStatus("CARI-2222", "entregado", "Entregado", 20, now + 1000);
      expect(activeOrderStore.getSnapshot()).toBeNull();
      expect(window.localStorage.getItem("cari-active-order-v1")).toBeNull();
    });

    it("handles clearIfMatches without clearing another order", () => {
      const now = Date.now();
      activeOrderStore.save({ codigo: "CARI-AAAA", estado: "nuevo", total: 10 }, now);
      activeOrderStore.clearIfMatches("CARI-BBBB");
      expect(activeOrderStore.getSnapshot()?.codigo).toBe("CARI-AAAA");

      activeOrderStore.clearIfMatches("cari-aaaa");
      expect(activeOrderStore.getSnapshot()).toBeNull();
    });

    it("recovers cleanly from corrupt JSON and expired entries", () => {
      window.localStorage.setItem("cari-active-order-v1", "{bad-json");
      expect(activeOrderStore.getSnapshot()).toBeNull();
      expect(window.localStorage.getItem("cari-active-order-v1")).toBeNull();

      activeOrderStore.resetForTests();
      const stale = Date.now() - ORDER_PERSISTENCE_TTL_MS - 1000;
      window.localStorage.setItem(
        "cari-active-order-v1",
        JSON.stringify({
          codigo: "CARI-OLD1",
          estado: "nuevo",
          estado_label: "Nuevo",
          total: 9,
          createdAt: stale,
          updatedAt: stale,
        }),
      );
      expect(activeOrderStore.getSnapshot()).toBeNull();
      expect(window.localStorage.getItem("cari-active-order-v1")).toBeNull();
    });

    it("tracks per-order dismiss and resets when a newer order is saved", () => {
      const now = Date.now();
      activeOrderStore.save({ codigo: "CARI-0001", estado: "nuevo", total: 8 }, now);
      activeOrderStore.dismiss("CARI-0001");
      expect(activeOrderStore.getDismissedSnapshot()).toBe("CARI-0001");

      activeOrderStore.save({ codigo: "CARI-0002", estado: "nuevo", total: 15 }, now + 1000);
      expect(activeOrderStore.getDismissedSnapshot()).toBeNull();
    });
  });

  describe("checkout draft", () => {
    it("round-trips form fields, step, coupon, valid pin, and open state", () => {
      const now = Date.now();
      saveCheckoutDraft(
        {
          sheetView: 3,
          tipo: "delivery",
          zonaId: "zona-centro",
          direccion: "Av. Principal #10",
          pin: { lat: 10.48, lng: -66.9 },
          referencia: "Portón negro",
          nombre: "María",
          telefono: "04261234567",
          notas: "Sin cebolla",
          cuponInput: "CARI10",
          cuponApplied: {
            codigo: "CARI10",
            tipo: "pct",
            valor: 10,
            minimo_usd: 5,
            label: "10% OFF",
          },
        },
        now,
      );
      setCheckoutWasOpen(true);

      const loaded = readCheckoutDraft(now + 5000);
      expect(loaded).not.toBeNull();
      expect(loaded?.sheetView).toBe(3);
      expect(loaded?.nombre).toBe("María");
      expect(loaded?.pin).toEqual({ lat: 10.48, lng: -66.9 });
      expect(loaded?.cuponApplied?.codigo).toBe("CARI10");
      expect(readCheckoutWasOpen()).toBe(true);

      clearCheckoutDraft();
      expect(readCheckoutDraft(now + 6000)).toBeNull();
      expect(readCheckoutWasOpen()).toBe(false);
    });

    it("drops expired drafts and invalid coordinates", () => {
      const now = Date.now();
      saveCheckoutDraft(
        {
          sheetView: 2,
          tipo: "delivery",
          zonaId: "",
          direccion: "Calle 1",
          pin: { lat: 999, lng: -999 },
          referencia: "",
          nombre: "",
          telefono: "",
          notas: "",
          cuponInput: "",
          cuponApplied: null,
        },
        now,
      );

      const immediate = readCheckoutDraft(now + 1000);
      expect(immediate?.pin).toBeNull();

      const expired = readCheckoutDraft(now + ORDER_PERSISTENCE_TTL_MS + 1000);
      expect(expired).toBeNull();
    });
  });

  describe("customer profile", () => {
    it("survives checkout draft clear and ignores invalid pins", () => {
      const now = Date.now();
      saveCustomerProfile(
        {
          nombre: "  María  ",
          telefono: "04261234567",
          direccion: "Av. Principal #10",
          zonaId: "zona-centro",
          referencia: "Portón negro",
          tipo: "delivery",
          pin: { lat: 0, lng: 0 },
        },
        now,
      );
      saveCheckoutDraft(
        {
          sheetView: 3,
          tipo: "delivery",
          zonaId: "zona-centro",
          direccion: "Av. Principal #10",
          pin: null,
          referencia: "",
          nombre: "María",
          telefono: "04261234567",
          notas: "",
          cuponInput: "",
          cuponApplied: null,
        },
        now,
      );

      clearCheckoutDraft();
      expect(readCheckoutDraft(now + 1000)).toBeNull();
      const profile = readCustomerProfile();
      expect(profile?.nombre).toBe("María");
      expect(profile?.telefono).toBe("04261234567");
      expect(profile?.direccion).toBe("Av. Principal #10");
      expect(profile?.pin).toBeNull();
      expect(profile?.tipo).toBe("delivery");
    });
  });

  describe("payment draft", () => {
    it("merges metodoPagoId and referencia without clobbering each other", () => {
      const now = Date.now();
      savePaymentDraft("CARI-9999", { metodoPagoId: "pm-1" }, now);
      savePaymentDraft("CARI-9999", { referencia: "123456" }, now + 500);

      const loaded = readPaymentDraft("cari-9999", now + 1000);
      expect(loaded?.metodoPagoId).toBe("pm-1");
      expect(loaded?.referencia).toBe("123456");

      expect(readPaymentDraft("CARI-8888", now + 1000)).toBeNull();

      clearPaymentDraft("CARI-9999");
      expect(readPaymentDraft("CARI-9999", now + 1500)).toBeNull();
    });
  });

  describe("just-created handoff", () => {
    it("returns matching order within TTL and expires afterwards", () => {
      const now = Date.now();
      saveJustCreatedOrder(
        {
          codigo: "CARI-7777",
          total: 18,
          tipo: "pickup",
          nombre: "Carlos",
          telefono: "04141112233",
          items: [{ id: "cari", title: "Cari Burger", price: 9, qty: 2 }],
        },
        now,
      );

      expect(readJustCreatedOrder("CARI-OTHER", now + 1000)).toBeNull();
      const found = readJustCreatedOrder("cari-7777", now + 1000);
      expect(found?.codigo).toBe("CARI-7777");
      expect(found?.items).toHaveLength(1);

      expect(readJustCreatedOrder("CARI-7777", now + JUST_CREATED_TTL_MS + 1000)).toBeNull();

      saveJustCreatedOrder(
        {
          codigo: "CARI-7778",
          total: 10,
          tipo: "delivery",
          nombre: "Ana",
          telefono: "04261112233",
          items: [],
        },
        now,
      );
      clearJustCreatedOrder("CARI-7778");
      expect(readJustCreatedOrder("CARI-7778", now + 100)).toBeNull();
    });
  });
});
