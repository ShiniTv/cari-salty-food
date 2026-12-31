/** Clasifica errores de la prueba de carga para estudiar fallos bajo estrés. */
const CLASSES = [
  ["tiempo", /57014|statement timeout|canceling statement/i],
  ["interbloqueo", /40P01|deadlock/i],
  ["bloqueo", /55P03|lock timeout|could not obtain lock/i],
  ["permiso", /42501|permission denied|row-level security/i],
  ["conexion", /08006|08003|connection|Conexión cerrada/i],
  ["integridad", /23505|23503|23514|23P01/i],
  ["serializacion", /40001|could not serialize/i],
];

export function classifyError(message, code = "") {
  const text = `${code} ${message}`;
  for (const [name, pattern] of CLASSES) if (pattern.test(text)) return name;
  return "otro";
}

export function classifyFailures(report) {
  const counts = {};
  const add = (message, n) => {
    const kind = classifyError(message);
    counts[kind] = (counts[kind] ?? 0) + n;
  };
  for (const scenario of Object.values(report.escenarios ?? {})) {
    for (const step of scenario.escalones ?? []) {
      for (const [message, n] of Object.entries(step.detalleErrores ?? {})) add(message, n);
    }
  }
  return counts;
}
