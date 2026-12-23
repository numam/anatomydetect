export const CLASS_COLORS: Record<string, string> = {
  bv_cut: "#E84040", // red
  es_cut: "#2196F3", // blue
  tr_cut: "#FF9800", // orange
  UNKNOWN: "#9C27B0", // purple fallback
};

export const CLASS_LEGEND = [
  { key: "bv_cut", name: "Blood Vessel Cut", desc: "Blood Vessel Cut — blood vessel severed" },
  { key: "es_cut", name: "Esophagus Cut", desc: "Esophagus Cut — esophagus severed" },
  { key: "tr_cut", name: "Trachea Cut", desc: "Trachea Cut — trachea severed" },
] as const;

export function classColor(label: string): string {
  return CLASS_COLORS[label] ?? CLASS_COLORS.UNKNOWN;
}
