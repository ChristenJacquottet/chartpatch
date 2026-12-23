import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ChartDataset } from "@chartpatch/core";

const fixtures = fileURLToPath(new URL("../../../fixtures/", import.meta.url));

export function loadDataset(name: string): ChartDataset {
  return JSON.parse(readFileSync(`${fixtures}datasets/${name}.json`, "utf8")) as ChartDataset;
}

export const packageRoot = fileURLToPath(new URL("../", import.meta.url));
