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

  it("removes when qty reaches 0", () => {
    cartStore.add({ id: "cari", title: "Cari", price: 10, qty: 1 });
    cartStore.setQty("cari", 0);
    expect(cartStore.getSnapshot()).toHaveLength(0);
  });
});
