import "server-only";
import { unstable_cache } from "next/cache";
import { GITHUB_URL } from "./site";

/** Below this, the button asks for a star instead of showing how many there are. */
export const STAR_COUNT_THRESHOLD = 100;

const REPO_API = GITHUB_URL.replace("https://github.com/", "https://api.github.com/repos/");

/** Asks GitHub once, for at most 2.5 seconds. Any trouble is `null`, never an error. */
export async function fetchGitHubStarCount(): Promise<number | null> {
  try {
    const response = await fetch(REPO_API, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const count: unknown = (await response.json())?.stargazers_count;
    return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}

/**
 * The star count, at most an hour old. The cache holds the function's result rather than the
 * response, because Next.js never caches a failed response: without network access or over GitHub's
 * rate limit, every page view would ask again.
 */
export const getGitHubStarCount = unstable_cache(fetchGitHubStarCount, ["github-stars"], {
  revalidate: 3600,
});

/** 1250 is 1.2k: rounded down, so the button never claims stars the repository does not have. */
function compact(count: number): string {
  return count < 1000 ? String(count) : `${Math.floor(count / 100) / 10}k`;
}

/** What the button shows, and its name for screen readers. */
export function formatStarCta(
  count: number | null,
  threshold = STAR_COUNT_THRESHOLD,
): { label: string; name: string } {
  if (count === null || !(count >= threshold))
    return { label: "★ Star on GitHub", name: "Star on GitHub" };
  const stars = compact(count);
  return { label: `★ ${stars}`, name: `${stars} stars on GitHub` };
}
