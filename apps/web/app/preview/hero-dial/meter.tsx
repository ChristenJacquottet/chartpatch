/** Three bars, like Patch's head: the more are lit, the more the model gets. */
export function Meter({ level, className }: { level: number; className?: string }) {
  return (
    <svg viewBox="0 0 30 24" className={className} aria-hidden="true" focusable="false">
      {[10, 5, 0].map((top, i) => (
        <rect
          key={top}
          x={i * 11}
          y={top}
          width={8}
          height={24 - top}
          rx={2}
          fill="currentcolor"
          opacity={i < level ? 1 : 0.24}
        />
      ))}
    </svg>
  );
}
