export const RECALL_WINDOW_MS = 10 * 60 * 1000;

export function canKitchenRecall(input: {
  estado: string;
  listoAt: string | null;
  repartidorId: string | null;
  nowMs: number;
}): boolean {
  if (input.estado !== "listo") return false;
  if (input.repartidorId) return false;
  if (!input.listoAt) return false;
  const stamped = Date.parse(input.listoAt);
  if (!Number.isFinite(stamped)) return false;
  return input.nowMs - stamped <= RECALL_WINDOW_MS;
}
