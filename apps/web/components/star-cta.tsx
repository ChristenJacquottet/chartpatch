import { GitHubLink } from "@/components/github-link";
import { Logo } from "@/components/logo";
import { formatStarCta, getGitHubStarCount } from "@/lib/github-stars";
import { GITHUB } from "@/lib/logos";
import { cn } from "@/lib/utils";

/**
 * A patch-lime button to the repository. It asks for a star, and shows the count once there are
 * enough of them. The server reads the count, so the visitor's browser never calls GitHub.
 */
export async function StarCta({ location, className }: { location: string; className?: string }) {
  const { label, name } = formatStarCta(await getGitHubStarCount());
  return (
    <GitHubLink
      location={location}
      aria-label={name}
      className={cn(
        "inline-flex min-h-11 w-fit items-center gap-2.5 rounded-xl bg-patch px-4 font-semibold text-on-patch outline-none hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-patch focus-visible:ring-offset-2 focus-visible:ring-offset-slab",
        className,
      )}
    >
      <Logo art={GITHUB} className="size-5" />
      {label}
    </GitHubLink>
  );
}
