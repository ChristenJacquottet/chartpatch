import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BiFeaturesProvider, CacheFreshnessBadge, formatCacheAge } from "../src/index.js";

describe("formatCacheAge and CacheFreshnessBadge", () => {
  it("formats cache ages across milliseconds, seconds, minutes, hours, and days", () => {
    expect(formatCacheAge(0)).toBe("just now");
    expect(formatCacheAge(999)).toBe("just now");
    expect(formatCacheAge(14000)).toBe("14s ago");
    expect(formatCacheAge(125000)).toBe("2m ago");
    expect(formatCacheAge(7200000)).toBe("2h ago");
    expect(formatCacheAge(172800000)).toBe("2d ago");
  });

  it("renders Live, Cached, Stale · Refreshing, and Coalesced states and handles Refresh", () => {
    const onRefresh = vi.fn();

    const { rerender } = render(
      <CacheFreshnessBadge metadata={{ status: "miss", ageMs: 0 }} onRefresh={onRefresh} />,
    );
    expect(screen.getByText("Live")).toBeInTheDocument();

    const refreshBtn = screen.getByRole("button", { name: "Refresh cached data" });
    fireEvent.click(refreshBtn);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerender(<CacheFreshnessBadge metadata={{ status: "hit", ageMs: 14000 }} />);
    expect(screen.getByText("Cached (14s ago)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh cached data" })).not.toBeInTheDocument();

    rerender(
      <CacheFreshnessBadge metadata={{ status: "stale", ageMs: 125000, revalidating: true }} />,
    );
    expect(screen.getByText("Stale · Refreshing")).toBeInTheDocument();

    rerender(
      <CacheFreshnessBadge metadata={{ status: "stale", ageMs: 125000, revalidating: false }} />,
    );
    expect(screen.getByText("Stale (2m ago)")).toBeInTheDocument();

    rerender(<CacheFreshnessBadge metadata={{ status: "miss", ageMs: 0, coalesced: true }} />);
    expect(screen.getByText(/Coalesced/)).toBeInTheDocument();
  });

  it("hides when metadata is missing or cacheStatus feature flag is disabled", () => {
    const { rerender } = render(<CacheFreshnessBadge metadata={null} />);
    expect(screen.queryByText(/Live|Cached|Stale|Coalesced/)).not.toBeInTheDocument();

    rerender(
      <BiFeaturesProvider features={{ cacheStatus: false }}>
        <CacheFreshnessBadge metadata={{ status: "hit", ageMs: 5000 }} onRefresh={vi.fn()} />
      </BiFeaturesProvider>,
    );
    expect(screen.queryByText(/Cached/)).not.toBeInTheDocument();
  });
});
