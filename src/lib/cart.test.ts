import { describe, expect, it, beforeEach } from "vitest";
import { cartStore } from "./cart";

describe("cartStore", () => {
  beforeEach(() => {
    cartStore.clear();
  });

  it("adds and merges quantities", () => {
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 1 });
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 2 });
    const lines = cartStore.getSnapshot();
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(3);
  });

  it("no deja pedir más que el stock", () => {
    cartStore.revalidate([{ id: "cari", title: "Cari", price: 10, disponible: true, stock: 2 }]);
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 1 });
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 4 });
    expect(cartStore.getSnapshot()[0]?.qty).toBe(2);
    cartStore.setQty("cari", 9);
    expect(cartStore.getSnapshot()[0]?.qty).toBe(2);
  });

  it("removes when qty reaches 0", () => {
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 1 });
    cartStore.setQty("cari", 0);
    expect(cartStore.getSnapshot()).toHaveLength(0);
  });

  it("updates a line note and merges matching lines", () => {
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 1 });
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 2, notes: "sin cebolla" });
    cartStore.setNotes("cari", "sin cebolla");
    const lines = cartStore.getSnapshot();
    expect(lines).toHaveLength(1);
    expect(lines[0].notes).toBe("sin cebolla");
    expect(lines[0].qty).toBe(3);
  });

  it("replaces modifiers on a loaded line and merges a matching identity", () => {
    cartStore.add({
      id: "cari",
      title: "Cari",
      price: 10,
      qty: 1,
      modificadores: [{ groupId: "punto", optionId: "medio" }],
      modificadoresLabels: ["Término medio"],
    });
    cartStore.add({
      id: "cari",
      title: "Cari",
      price: 11.5,
      qty: 2,
      modificadores: [{ groupId: "punto", optionId: "bien" }],
      modificadoresLabels: ["Bien cocida"],
    });
    cartStore.replaceLine(
      { id: "cari", notes: "", modKey: "punto:medio" },
      {
        id: "cari",
        title: "Cari",
        price: 11.5,
        qty: 1,
        modificadores: [{ groupId: "punto", optionId: "bien" }],
        modificadoresLabels: ["Bien cocida"],
      },
    );
    const lines = cartStore.getSnapshot();
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(3);
    expect(lines[0].modificadoresLabels).toEqual(["Bien cocida"]);
    expect(lines[0].price).toBe(11.5);
  });
});
