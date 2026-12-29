import Link from "next/link";
import { BrandIcon } from "@/components/brand/art";
import { CodeBlock } from "@/components/code-block";
import { InstallTabs } from "@/components/install-tabs";
import { Terminal } from "@/components/terminal";
import { Window } from "@/components/window";
import { urlInstallCommand } from "@/lib/install";
import { registryStats } from "@/lib/registry-stats";
import { DESTINATIONS } from "@/lib/site";
import { items } from "../../../../registry/items";
import s from "./home.module.css";
import { LaterChart } from "./later";

const TOOL = `import { chartTool } from "@chartpatch/ai-sdk";

streamText({
  model,
  messages,
  tools: {
    chart: chartTool({
      resolveDataset: async (id) => datasets.get(id),
    }),
  },
});`;

export function Setup() {
  // What the shadcn CLI prints: the messages of an item and its dependencies, in install order.
  const printed = ["chart-card", "bar-basic"]
    .map((name) => items.find((item) => item.name === name)?.docs)
    .join("\n");
  return (
    <section id="install" className={s.setup}>
      <div className={s.in}>
        <h2>
          One tool. <br />
          Your rows stay home.
        </h2>
        <div className={s.steps}>
          <InstallTabs item="bar-basic" surface="home-setup" title="Copy a block into your app" />
          <Window
            title="app/api/chat/route.ts"
            copy={{ text: TOOL, label: "Copy code" }}
            className="dark"
          >
            <h3 className="px-[var(--pad,1.5rem)] pt-[var(--pad,1.5rem)]">
              Hand the model the tool
            </h3>
            <CodeBlock
              aria-label="Code that gives a model the chart tool"
              className="flex-1 overflow-x-auto p-[var(--pad,1.5rem)] font-mono text-sm leading-[var(--code-leading,1.75rem)]"
            >
              <code>{TOOL}</code>
            </CodeBlock>
          </Window>
          <Terminal
            command={urlInstallCommand("bar-basic")}
            output={printed}
            trackInstallCopy={{ item: "bar-basic", surface: "home-terminal" }}
          />
        </div>
      </div>
    </section>
  );
}

/** The way into the rest of the site. */
export function Deeper() {
  const stats = registryStats();
  return (
    <section id="explore">
      <div className={s.in}>
        <h2>Come on in.</h2>
        <div className={s.deeper}>
          <ul className={s.doors}>
            {DESTINATIONS.map((d) => (
              <li key={d.href}>
                <Link href={d.href}>
                  <BrandIcon name={d.icon} className="size-11 [--art-paper:var(--ground)]" />
                  <span>
                    <b>{d.label}</b>
                    {d.blurb}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <LaterChart
            id="explore"
            dataset={stats.dataset}
            spec={stats.spec}
            className="border-0 shadow-none"
          />
        </div>
        <p className={s.fine}>
          Every demo runs on synthetic sample data, with no signup and no API key. Bring your own
          source: <Link href="/docs/adapters">adapters</Link> turn Postgres, Prisma, DuckDB, Cube,
          and Metabase results into a validated ChartDataset in a few lines. Connectors for
          Snowflake Cortex and Databricks Genie are in development. An experimental adapter for
          ThoughtSpot® data is in the repository, tested on fixtures only, and is not part of v0.1.{" "}
          <Link href="/docs/thoughtspot">Read the adapter notes</Link>, or the deep dives on the{" "}
          <Link href="/blog">Chartpatch Blog</Link>. Want us to run the hard parts?{" "}
          <Link href="/cloud">Chartpatch Cloud</Link> is in early access.
        </p>
      </div>
    </section>
  );
}
