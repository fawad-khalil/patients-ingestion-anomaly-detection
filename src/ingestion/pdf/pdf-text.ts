import pdfParse from 'pdf-parse';

/** A PDF text item positioned at (x, y) in PDF user space, as pdf.js reports it. */
interface PositionedTextItem {
  str: string;
  transform: number[];
}

/** One visual row of a page, its cells left-to-right in reading order. */
export interface PdfRow {
  page: number;
  y: number;
  cells: string[];
}

/** Layout-aware extraction result: flat text for substring detection, plus rows/cells for tables. */
export interface PdfLayout {
  rawText: string;
  rows: PdfRow[];
}

/**
 * Groups a page's text items into rows by y-coordinate and columns by x-coordinate.
 * pdf-parse's default flat-text renderer concatenates adjacent table cells with no
 * delimiter (e.g. a value and its reference range run together); reconstructing rows
 * from item positions recovers the table structure the source PDF actually has.
 */
function rowsFromItems(items: PositionedTextItem[], page: number): PdfRow[] {
  const byY = new Map<number, { x: number; str: string }[]>();
  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;
    const y = Math.round(item.transform[5]);
    const x = item.transform[4];
    const row = byY.get(y);
    if (row) row.push({ x, str: item.str });
    else byY.set(y, [{ x, str: item.str }]);
  }

  return [...byY.entries()]
    .sort(([a], [b]) => b - a)
    .map(([y, cells]) => ({
      page,
      y,
      cells: cells.sort((a, b) => a.x - b.x).map((c) => c.str),
    }));
}

/**
 * Extracts both flat text and a layout-aware row/cell structure from a PDF buffer.
 * Shared by every hospital-specific parser (07/08/09) — the extraction is generic,
 * only the per-hospital row semantics differ.
 */
export async function extractPdfLayout(buffer: Buffer): Promise<PdfLayout> {
  const rows: PdfRow[] = [];
  let pageNumber = 0;

  const result = await pdfParse(buffer, {
    pagerender: async (pageData) => {
      pageNumber += 1;
      const textContent = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      rows.push(...rowsFromItems(textContent.items, pageNumber));
      return textContent.items.map((i: PositionedTextItem) => i.str).join('\n');
    },
  });

  return { rawText: result.text, rows };
}
