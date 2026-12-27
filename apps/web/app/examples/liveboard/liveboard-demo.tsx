"use client";

import { BiLiveboard } from "@/components/chartpatch/bi-liveboard/bi-liveboard";
import {
  fetchLiveboardResource,
  fetchLiveboardUnderlyingDetail,
  LIVEBOARD_TENANTS,
} from "./fixtures";

export function LiveboardDemo() {
  return (
    <BiLiveboard
      title="Retail BI Liveboard"
      tenants={LIVEBOARD_TENANTS}
      fetchResource={fetchLiveboardResource}
      fetchUnderlyingDetail={fetchLiveboardUnderlyingDetail}
      // Scoped automatically inside BiLiveboard per unambiguous JSON tuple [tenantId, scope].
      liveboardStorageKey="chartpatch-liveboard"
    />
  );
}
