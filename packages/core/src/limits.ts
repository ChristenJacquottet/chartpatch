/** Reference defaults from SPEC.md §7.2. Server code may pass stricter values. */
export const LIMITS = {
  fields: 100,
  rows: 5000,
  plottedPoints: 5000,
  visibleBarCategories: 30,
  tablePageSize: 50,
  seriesPerPlot: 12,
  donutCategories: 8,
  funnelStages: 12,
  waterfallSteps: 30,
  heatmapMaxBins: 24,
  heatmapMaxCells: 400,
  specHeightMin: 160,
  specHeightMax: 800,
  textMaxLength: 500,
  idMaxLength: 200,
  undoRevisions: 10,
} as const;

/** Property names that must never become record keys (prototype pollution). */
export const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
