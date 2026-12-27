import { type ChartDataset, fromRows } from "@chartpatch/core";

interface CsvRecord {
  /** 1-based line on which the record starts. */
  line: number;
  cells: string[];
}

/**
 * Split RFC 4180 text into records. Error messages name line numbers only, never cell values.
 */
function parseCsvRecords(text: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let line = 1;
  let i = 0;
  while (i < text.length) {
    const start = line;
    const cells: string[] = [];
    let quotedRecord = false;
    let endOfRecord = false;
    while (!endOfRecord) {
      let cell = "";
      if (text[i] === '"') {
        quotedRecord = true;
        const openedOn = line;
        i += 1;
        for (;;) {
          const close = text.indexOf('"', i);
          if (close === -1) throw new Error(`Line ${openedOn}: a quoted field is never closed.`);
          const part = text.slice(i, close);
          cell += part;
          line += part.match(/\r\n|\r|\n/g)?.length ?? 0;
          i = close + 1;
          if (text[i] !== '"') break;
          cell += '"';
          i += 1;
        }
        if (i < text.length && !",\r\n".includes(text[i]!)) {
          throw new Error(`Line ${line}: unexpected text after a quoted field.`);
        }
      } else {
        const from = i;
        while (i < text.length && !",\r\n".includes(text[i]!)) {
          if (text[i] === '"') {
            throw new Error(`Line ${line}: a field that contains quotes must be quoted.`);
          }
          i += 1;
        }
        cell = text.slice(from, i);
      }
      cells.push(cell);
      if (text[i] === ",") {
        i += 1;
      } else {
        if (text[i] === "\r" && text[i + 1] === "\n") i += 1;
        if (i < text.length) line += 1;
        i += 1;
        endOfRecord = true;
      }
    }
    // A blank line is not a record. A line with only "" is an empty cell.
    if (cells.length === 1 && cells[0] === "" && !quotedRecord) continue;
    records.push({ line: start, cells });
  }
  return records;
}

/**
 * Parse CSV text with a header row into a validated `ChartDataset`. Empty cells become `null`.
 * Units, currencies, and percent scales are not in the file, so they are never guessed.
 */
export function csvToDataset(
  text: string,
  options: { id: string; resourceLabel: string },
): ChartDataset {
  const [header, ...records] = parseCsvRecords(text);
  if (!header) throw new Error("The file is empty; a header row and at least one row are needed.");

  const names = header.cells.map((name) => name.trim());
  const seen = new Set<string>();
  names.forEach((name, index) => {
    if (name === "") throw new Error(`Column ${index + 1} has no name in the header row.`);
    if (seen.has(name)) throw new Error(`Column ${index + 1} repeats the name "${name}".`);
    seen.add(name);
  });
  if (records.length === 0) throw new Error("The file has a header row but no data rows.");

  const rows = records.map(({ line, cells }) => {
    if (cells.length !== names.length) {
      throw new Error(
        `Line ${line}: expected ${names.length} field${names.length === 1 ? "" : "s"} but found ${cells.length}.`,
      );
    }
    return Object.fromEntries(
      names.map((name, index) => [name, cells[index] === "" ? null : cells[index]]),
    );
  });

  const result = fromRows(rows, {
    id: options.id,
    source: { resourceLabel: options.resourceLabel },
  });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? "The rows are not valid.");
  return result.value;
}
