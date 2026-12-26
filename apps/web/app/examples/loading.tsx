import { Live } from "@/components/brand/live";

export default function Loading() {
  return (
    <main className="grid min-h-[60vh] place-items-center px-4" aria-busy="true">
      <p className="flex flex-col items-center gap-4 text-muted-foreground">
        <Live mood="loading" className="size-40" />
        Loading the demo…
      </p>
    </main>
  );
}
