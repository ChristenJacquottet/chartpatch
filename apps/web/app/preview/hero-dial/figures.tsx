/**
 * Text for the model's side, with its figures set in the code font. In Pixelify a 2 passes for an
 * 8 at these sizes, and here both sides of the page have to show the same number.
 */
export function Figures({ children }: { children: string }) {
  return children.split(/([-+$]*\d[\d.,]*\d%?|[-+$]*\d%?)/).map((part, i) =>
    i % 2 ? (
      <span key={i} style={{ fontFamily: "var(--font-geist-mono), monospace", fontSize: "0.94em" }}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}
