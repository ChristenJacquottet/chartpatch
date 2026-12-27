type JsonLdData = Record<string, unknown> | Record<string, unknown>[];

export function serializeJsonLd(data: JsonLdData): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function JsonLd({ data }: { data: JsonLdData }) {
  const html = serializeJsonLd(data);
  // biome-ignore lint/security/noDangerouslySetInnerHtml: escaped JSON-LD structured data
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: html }} />;
}
