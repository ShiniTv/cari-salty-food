import { describe, expect, it } from "vitest";
import { reviewRepeatOrder } from "./repetirPedido";

describe("reviewRepeatOrder", () => {
  const catalog = [
    { id: "cari", title: "Cari", price: 11, disponible: true, image: "/media/burger.jpg" },
    { id: "extra-tocineta", title: "Tocineta", price: 1.5, disponible: false },
  ];

  it("keeps available items at the current price and flags the change", () => {
    const review = reviewRepeatOrder(
      [{ id: "cari", title: "Cari", qty: 2, price: 10 }],
      catalog,
    );
    expect(review.lines).toHaveLength(1);
    expect(review.lines[0].price).toBe(11);
    expect(review.lines[0].qty).toBe(2);
    expect(review.issues).toEqual([
      expect.objectContaining({ id: "cari", kind: "precio" }),
    ]);
  });

  it("drops unavailable items and reports them", () => {
    const review = reviewRepeatOrder(
      [
        { id: "cari", title: "Cari", qty: 1, price: 11 },
        { id: "extra-tocineta", title: "Tocineta", qty: 1, price: 1.5 },
      ],
      catalog,
    );
    expect(review.lines.map((l) => l.id)).toEqual(["cari"]);
    expect(review.issues.some((i) => i.kind === "agotado" && i.id === "extra-tocineta")).toBe(true);
  });
});
