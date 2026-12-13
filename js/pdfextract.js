/**
 * Layout-preserving PDF text extraction using pdf.js.
 * Aims to approximate pdftotext -layout for Form parsers.
 */

function groupItemsIntoLines(items, yTolFactor = 0.35) {
  const enriched = items
    .filter((it) => it && it.str != null && String(it.str).length)
    .map((it) => {
      const t = it.transform || [1, 0, 0, 1, 0, 0];
      const x = t[4];
      const y = t[5];
      const fontH = Math.abs(t[3] || t[0] || 10) || 10;
      const w = typeof it.width === "number" && it.width > 0
        ? it.width
        : Math.max(fontH * 0.5 * String(it.str).length, 0.1);
      return { str: String(it.str), x, y, w, h: fontH };
    });
  enriched.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const it of enriched) {
    const tol = Math.max(1.5, it.h * yTolFactor);
    let line = null;
    for (const ln of lines) {
      if (Math.abs(ln.y - it.y) <= Math.max(tol, ln.h * yTolFactor)) {
        line = ln;
        break;
      }
    }
    if (!line) {
      line = { y: it.y, h: it.h, items: [] };
      lines.push(line);
    }
    line.items.push(it);
    line.y = (line.y * (line.items.length - 1) + it.y) / line.items.length;
    line.h = Math.max(line.h, it.h);
  }
  lines.sort((a, b) => b.y - a.y);
  for (const ln of lines) ln.items.sort((a, b) => a.x - b.x);
  return lines;
}

function linesToLayoutText(lines) {
  // median character width from non-space glyphs
  const widths = [];
  for (const ln of lines) {
    for (const it of ln.items) {
      const s = it.str.replace(/\s/g, "");
      if (s && it.w > 0) widths.push(it.w / s.length);
    }
  }
  widths.sort((a, b) => a - b);
  const charW = widths.length ? widths[Math.floor(widths.length * 0.5)] : 5;

  const out = [];
  for (const ln of lines) {
    let row = "";
    let endX = null;
    for (const it of ln.items) {
      if (endX == null) {
        row = it.str;
        endX = it.x + it.w;
        continue;
      }
      const gap = it.x - endX;
      // Tight glyphs (kerning / same word): join without space
      if (gap <= charW * 0.35) {
        row += it.str;
      } else if (gap <= charW * 1.1) {
        // normal inter-word space
        if (!/\s$/.test(row) && !/^\s/.test(it.str)) row += " ";
        row += it.str;
      } else {
        // larger gap → pad spaces like pdftotext -layout
        const spaces = Math.max(1, Math.round(gap / charW));
        if (!/\s$/.test(row)) row += " ".repeat(spaces);
        else row += " ".repeat(Math.max(0, spaces - 1));
        row += it.str;
      }
      endX = Math.max(endX, it.x + it.w);
    }
    out.push(row.replace(/\s+$/g, ""));
  }
  return out.join("\n");
}

/**
 * Extract text from a PDF ArrayBuffer using pdf.js.
 * Returns pages joined with form-feed (\f), like pdftotext.
 */
export async function extractPdfTextLayout(arrayBuffer, pdfjsLib) {
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent({ includeMarkedContent: false });
    const lines = groupItemsIntoLines(content.items);
    pages.push(linesToLayoutText(lines));
  }
  return pages.join("\f");
}
