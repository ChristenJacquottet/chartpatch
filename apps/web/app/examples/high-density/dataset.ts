import type { ChartDataset, ChartRow, ChartSpec } from "@chartpatch/core";

export type HighDensityRowCount = 5000 | 20000 | 50000;
export type HighDensityChartType = "line" | "area" | "scatter";

export const ROW_COUNT_OPTIONS: readonly HighDensityRowCount[] = [5000, 20000, 50000] as const;

/** Safe upper bound for SVG comparison when vector DOM nodes scale 1:1 with points (scatter / exact). */
export const SVG_COMPARE_CAP: HighDensityRowCount = 5000;

const SEED = 20261226;
const RETRIEVED_AT = "2026-12-26T00:00:00Z";
const END_TIMESTAMP_MS = Date.UTC(2026, 11, 26, 0, 0, 0);
const MINUTE_MS = 60_000;

const seriesCache = new Map<HighDensityRowCount, ChartDataset>();
const scatterCache = new Map<HighDensityRowCount, ChartDataset>();

/** Deterministic mulberry32 PRNG for reproducible synthetic telemetry fixtures. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Box-Muller standard normal sample. */
function nextNormal(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatUtcIsoMinute(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

function gaussianPulse(position: number, center: number, width: number, height: number): number {
  const delta = (position - center) / width;
  return height * Math.exp(-0.5 * delta * delta);
}

/**
 * Deterministic synthetic time-series telemetry dataset (5,000 / 20,000 / 50,000 rows).
 * Memoized by row count so switching density controls in the demo is instant.
 */
export function getHighDensitySeriesDataset(count: HighDensityRowCount): ChartDataset {
  const cached = seriesCache.get(count);
  if (cached) return cached;

  const rand = mulberry32(SEED ^ count);
  const rows: ChartRow[] = new Array(count);
  const denom = Math.max(1, count - 1);

  for (let i = 0; i < count; i++) {
    const tsMs = END_TIMESTAMP_MS - (count - 1 - i) * MINUTE_MS;
    const progress = i / denom;
    const minuteOfDay = (((tsMs / MINUTE_MS) % 1440) + 1440) % 1440;

    const diurnal = Math.sin((2 * Math.PI * minuteOfDay) / 1440 - 1.2) * 860;
    const harmonic = Math.sin((2 * Math.PI * minuteOfDay) / 360 + 0.65) * 210;
    const weekly = Math.sin((2 * Math.PI * i) / 10_080) * 310;
    const trend = progress * 420;
    const incidentPeaks =
      gaussianPulse(progress, 0.24, 0.012, 1380) +
      gaussianPulse(progress, 0.59, 0.008, 1720) +
      gaussianPulse(progress, 0.84, 0.015, 1140);
    const burst = rand() > 0.996 ? 650 + rand() * 1150 : 0;
    const jitter = (rand() - 0.5) * 150;

    const throughput = round1(
      Math.max(120, 2450 + diurnal + harmonic + weekly + trend + incidentPeaks + burst + jitter),
    );

    rows[i] = {
      recorded_at: formatUtcIsoMinute(tsMs),
      requests_per_sec: throughput,
    };
  }

  const dataset: ChartDataset = {
    schemaVersion: "1",
    id: `synthetic-edge-telemetry-series-${count}`,
    fields: [
      {
        id: "recorded_at",
        label: "Timestamp",
        type: "datetime",
        role: "dimension",
        nullable: false,
        timeZone: "UTC",
      },
      {
        id: "requests_per_sec",
        label: "Throughput (req/s)",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "number",
        aggregation: "avg",
      },
    ],
    rows,
    grain: "raw",
    completeness: {
      status: "complete",
      returnedRows: count,
      totalRows: count,
    },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic edge telemetry (fixture)",
      retrievedAt: RETRIEVED_AT,
    },
    warnings: [],
  };

  seriesCache.set(count, dataset);
  return dataset;
}

interface RegionCluster {
  name: "US-East" | "EU-West" | "AP-South";
  meanRps: number;
  stdRps: number;
  baseLatencyMs: number;
  latencySlope: number;
  stdLatencyMs: number;
}

const REGION_CLUSTERS: readonly RegionCluster[] = [
  {
    name: "US-East",
    meanRps: 4200,
    stdRps: 660,
    baseLatencyMs: 26,
    latencySlope: 0.0045,
    stdLatencyMs: 5.2,
  },
  {
    name: "EU-West",
    meanRps: 2650,
    stdRps: 520,
    baseLatencyMs: 44,
    latencySlope: 0.006,
    stdLatencyMs: 7.4,
  },
  {
    name: "AP-South",
    meanRps: 1450,
    stdRps: 390,
    baseLatencyMs: 72,
    latencySlope: 0.0085,
    stdLatencyMs: 11.2,
  },
];

/**
 * Deterministic synthetic regional scatter dataset (5,000 / 20,000 / 50,000 rows).
 * Three regional clusters with distinct throughput and P99 latency distributions.
 */
export function getHighDensityScatterDataset(count: HighDensityRowCount): ChartDataset {
  const cached = scatterCache.get(count);
  if (cached) return cached;

  const rand = mulberry32((SEED ^ 0x9e3779b9 ^ count) >>> 0);
  const rows: ChartRow[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const pick = rand();
    const cluster =
      pick < 0.42 ? REGION_CLUSTERS[0]! : pick < 0.76 ? REGION_CLUSTERS[1]! : REGION_CLUSTERS[2]!;

    const throughput = round1(Math.max(150, cluster.meanRps + nextNormal(rand) * cluster.stdRps));
    const tailSpike = rand() > 0.985 ? 28 + rand() * 88 : 0;
    const latency = round1(
      Math.max(
        6,
        cluster.baseLatencyMs +
          (throughput - cluster.meanRps) * cluster.latencySlope +
          nextNormal(rand) * cluster.stdLatencyMs +
          tailSpike,
      ),
    );

    rows[i] = {
      sample_id: `req-${String(i + 1).padStart(5, "0")}`,
      region: cluster.name,
      throughput_rps: throughput,
      p99_latency_ms: latency,
    };
  }

  const dataset: ChartDataset = {
    schemaVersion: "1",
    id: `synthetic-edge-telemetry-scatter-${count}`,
    fields: [
      {
        id: "sample_id",
        label: "Sample ID",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "region",
        label: "Region",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "throughput_rps",
        label: "Throughput (req/s)",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "number",
      },
      {
        id: "p99_latency_ms",
        label: "P99 Latency (ms)",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "duration",
      },
    ],
    rows,
    grain: "raw",
    completeness: {
      status: "complete",
      returnedRows: count,
      totalRows: count,
    },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic regional latency scatter (fixture)",
      retrievedAt: RETRIEVED_AT,
    },
    warnings: [],
  };

  scatterCache.set(count, dataset);
  return dataset;
}

/** Build the validated ChartSpec matching the chosen chart type and row count. */
export function getHighDensitySpec(
  chartType: HighDensityChartType,
  count: HighDensityRowCount,
): ChartSpec {
  const formattedCount = count.toLocaleString("en-US");
  if (chartType === "line") {
    return {
      schemaVersion: "1",
      id: `high-density-line-${count}`,
      datasetId: `synthetic-edge-telemetry-series-${count}`,
      type: "line",
      title: "Edge throughput over time",
      description: `${formattedCount} synthetic 1-minute telemetry points.`,
      x: "recorded_at",
      measures: ["requests_per_sec"],
      presentation: {
        height: 460,
        showGrid: true,
        legend: "hide",
      },
    };
  }

  if (chartType === "area") {
    return {
      schemaVersion: "1",
      id: `high-density-area-${count}`,
      datasetId: `synthetic-edge-telemetry-series-${count}`,
      type: "area",
      title: "Edge throughput load envelope",
      description: `${formattedCount} synthetic 1-minute telemetry points.`,
      x: "recorded_at",
      measures: ["requests_per_sec"],
      presentation: {
        height: 460,
        variant: "gradient",
        showGrid: true,
        legend: "hide",
      },
    };
  }

  return {
    schemaVersion: "1",
    id: `high-density-scatter-${count}`,
    datasetId: `synthetic-edge-telemetry-scatter-${count}`,
    type: "scatter",
    title: "Throughput vs. P99 latency by region",
    description: `${formattedCount} synthetic edge samples across 3 regions.`,
    x: "throughput_rps",
    y: "p99_latency_ms",
    color: "region",
    label: "sample_id",
    presentation: {
      height: 460,
      showGrid: true,
      legend: "show",
    },
  };
}
