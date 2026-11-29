import { describe, expect, it } from "vitest";
import {
  mergeModifierNotes,
  modifiersKey,
  parseModifierGroups,
  validateAndPriceModifiers,
  type ModifierGroup,
} from "./modificadores";

const SAMPLE_GROUPS: ModifierGroup[] = [
  {
    id: "termino",
    nombre: "Término",
    requerido: true,
    max: 1,
    opciones: [
      { id: "bien-cocida", nombre: "Bien cocida", precio: 0, disponible: true },
      { id: "termino-medio", nombre: "Término medio", precio: 0, disponible: true },
    ],
  },
  {
    id: "extras",
    nombre: "Extras",
    requerido: false,
    max: 2,
    opciones: [
      { id: "queso", nombre: "Extra queso", precio: 1.5, disponible: true },
      { id: "tocineta", nombre: "Tocineta", precio: 2, disponible: true },
      { id: "aguacate", nombre: "Aguacate", precio: 1.5, disponible: false },
    ],
  },
];

describe("modificadores", () => {
  it("parses valid modifier groups and ignores malformed data", () => {
    expect(parseModifierGroups(SAMPLE_GROUPS)).toHaveLength(2);
    expect(parseModifierGroups(null)).toEqual([]);
    expect(parseModifierGroups("invalid")).toEqual([]);
  });

  it("validates required groups and prices extras server-side", () => {
    const missing = validateAndPriceModifiers(SAMPLE_GROUPS, []);
    expect(missing.ok).toBe(false);

    const ok = validateAndPriceModifiers(SAMPLE_GROUPS, [
      { groupId: "termino", optionId: "bien-cocida" },
      { groupId: "extras", optionId: "queso" },
      { groupId: "extras", optionId: "tocineta" },
    ]);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.extraUsd).toBe(3.5);
      expect(ok.labels).toEqual(["Bien cocida", "Extra queso (+$1.50)", "Tocineta (+$2.00)"]);
    }
  });

  it("rejects unavailable options and exceeding max selections", () => {
    const unavail = validateAndPriceModifiers(SAMPLE_GROUPS, [
      { groupId: "termino", optionId: "bien-cocida" },
      { groupId: "extras", optionId: "aguacate" },
    ]);
    expect(unavail.ok).toBe(false);

    const tooMany = validateAndPriceModifiers(SAMPLE_GROUPS, [
      { groupId: "termino", optionId: "bien-cocida" },
      { groupId: "termino", optionId: "termino-medio" },
    ]);
    expect(tooMany.ok).toBe(false);
  });

  it("builds deterministic keys and merges notes cleanly", () => {
    const a = modifiersKey([
      { groupId: "extras", optionId: "queso" },
      { groupId: "termino", optionId: "bien-cocida" },
    ]);
    const b = modifiersKey([
      { groupId: "termino", optionId: "bien-cocida" },
      { groupId: "extras", optionId: "queso" },
    ]);
    expect(a).toBe(b);
    expect(mergeModifierNotes(["Extra queso (+$1.50)"], "Sin cebolla")).toBe(
      "Extra queso (+$1.50) · Sin cebolla",
    );
  });
});
