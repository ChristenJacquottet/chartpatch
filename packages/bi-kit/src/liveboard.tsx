"use client";

/**
 * Backward-compatible Liveboard aliases over the canonical Patchboard API (`./patchboard.js`).
 * Kept intact so existing callers and tests keep compiling while surfaces migrate to Patchboard.
 */
export {
  buildPatchboardPartitionKey as buildLiveboardPartitionKey,
  buildPatchboardScopeKey as buildLiveboardScopeKey,
  createLocalStoragePatchboardStorage as createLocalStorageLiveboardStorage,
  createMemoryPatchboardStorage as createMemoryLiveboardStorage,
  type PatchboardChartReference as PinnedChartReference,
  type PatchboardItem as PinnedChartItem,
  type PatchboardItemSize as LiveboardItemSize,
  type PatchboardStorageAdapter as LiveboardStorageAdapter,
  PinButton,
  type PinButtonProps,
  type PinChartInput,
  toPatchboardChartReference as toPinnedChartReference,
  type UsePatchboardOptions as UseLiveboardOptions,
  type UsePatchboardReturn as UseLiveboardReturn,
  usePatchboard as useLiveboard,
} from "./patchboard.js";
