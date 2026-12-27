import {
  applyChartEdit,
  ChartHistory,
  LIMITS,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  accountAverageOrderBarSpec,
  accountAverageOrderDataset,
  DASHBOARD_CHARTS,
  DASHBOARD_KPIS,
  monthlyRevenueDataset,
  monthlyRevenueLineSpec,
  regionChannelRevenueDataset,
} from "../src/data/fixtures";

describe("Vite React executive dashboard fixtures and presentation edits", () => {
  it("validates every synthetic KPI and chart fixture with validateDataset and validateChart", () => {
    const allPanels = [
      ...DASHBOARD_KPIS,
      ...DASHBOARD_CHARTS,
      {
        id: "account-aov",
        dataset: accountAverageOrderDataset,
        spec: accountAverageOrderBarSpec,
      },
    ];

    for (const panel of allPanels) {
      const datasetCheck = validateDataset(panel.dataset);
      expect(datasetCheck.ok, `Dataset ${panel.id} should validate`).toBe(true);

      const chartCheck = validateChart(panel.dataset, panel.spec);
      expect(chartCheck.ok, `Spec ${panel.id} should validate`).toBe(true);
    }
  });

  it("supports in-place edits and bounded 10-step Undo without altering rows", () => {
    const snapshotRows = JSON.stringify(monthlyRevenueDataset.rows);
    const history = new ChartHistory(monthlyRevenueLineSpec);
    expect(history.canUndo).toBe(false);

    // Switch line -> area -> bar using replaceSpec on the same dataset.
    const toArea = applyChartEdit(monthlyRevenueDataset, history.current, {
      op: "replaceSpec",
      value: {
        schemaVersion: "1",
        id: monthlyRevenueLineSpec.id,
        datasetId: monthlyRevenueDataset.id,
        title: monthlyRevenueLineSpec.title,
        type: "area",
        x: "month",
        measures: ["revenue"],
      },
    });
    expect(toArea.ok).toBe(true);

    const first = history.apply(monthlyRevenueDataset, {
      op: "replaceSpec",
      value: toArea.ok ? toArea.value : monthlyRevenueLineSpec,
    });
    expect(first.ok).toBe(true);
    expect(history.current.type).toBe("area");
    expect(history.canUndo).toBe(true);

    const toBar = history.apply(monthlyRevenueDataset, {
      op: "replaceSpec",
      value: {
        schemaVersion: "1",
        id: monthlyRevenueLineSpec.id,
        datasetId: monthlyRevenueDataset.id,
        title: monthlyRevenueLineSpec.title,
        type: "bar",
        category: "month",
        measures: ["revenue"],
        orientation: "vertical",
        stacking: "none",
      },
    });
    expect(toBar.ok).toBe(true);
    expect(history.current.type).toBe("bar");

    // Step back with Undo twice to return to the initial line chart.
    history.undo();
    expect(history.current.type).toBe("area");
    history.undo();
    expect(history.current.type).toBe("line");
    expect(history.canUndo).toBe(false);

    // Verify bounded 10-step undo capacity (LIMITS.undoRevisions).
    for (let step = 1; step <= LIMITS.undoRevisions + 3; step++) {
      const outcome = history.apply(monthlyRevenueDataset, {
        op: "setTitle",
        value: `Monthly revenue revision ${step}`,
      });
      expect(outcome.ok).toBe(true);
    }
    expect(history.size).toBe(LIMITS.undoRevisions);
    expect(JSON.stringify(monthlyRevenueDataset.rows)).toBe(snapshotRows);
  });

  it("refuses semantically invalid charts such as a donut of averages and cross-dataset edits", () => {
    const invalidDonut = validateChart(accountAverageOrderDataset, {
      schemaVersion: "1",
      id: "bad-donut",
      datasetId: accountAverageOrderDataset.id,
      title: "Average order value by account",
      type: "donut",
      category: "account",
      value: "average_order",
    });

    expect(invalidDonut.ok).toBe(false);
    if (!invalidDonut.ok) {
      expect(invalidDonut.issues.map((issue) => issue.code)).toContain("donut-not-additive");
    }

    const crossDatasetEdit = applyChartEdit(monthlyRevenueDataset, monthlyRevenueLineSpec, {
      op: "replaceSpec",
      value: {
        schemaVersion: "1",
        id: "different-dataset",
        datasetId: regionChannelRevenueDataset.id,
        title: "Attempted scope change",
        type: "bar",
        category: "region",
        measures: ["revenue"],
        orientation: "vertical",
        stacking: "none",
      },
    });

    expect(crossDatasetEdit.ok).toBe(false);
    if (!crossDatasetEdit.ok) {
      expect(crossDatasetEdit.issues.map((issue) => issue.code)).toContain("data-scope-change");
    }
  });
});
