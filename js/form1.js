import { normSpace, findAllTreeIds } from "./util.js";

const TREE_ID_RE = /\b([A-Z]{1,4}-T\d{3,5})\b/g;

export function parseForm1FromText(text, fileName = "Form1.pdf") {
  const pages = text.split("\f");
  const overviewIds = extractOverviewIds(text);
  const f123Labelled = findF123Labels(text);
  const execSummary = parseExecutiveSummary(text);
  return {
    path: fileName,
    file_name: fileName,
    page_count: pages.filter((p) => normSpace(p)).length,
    text,
    overview_ids: [...overviewIds].sort(),
    has_f123_labels: Object.keys(f123Labelled).length > 0,
    f123_by_tree: f123Labelled,
    executive_summary: execSummary,
    skipped: false,
  };
}

function extractOverviewIds(text) {
  let m = text.match(/Tree Overview([\s\S]*?)(?:Declaration\s*聲明|Executive Summary)/i);
  let chunk = m ? m[1] : "";
  if (!chunk) {
    m = text.match(/Attached Information([\s\S]*?)(?:Declaration\s*聲明)/i);
    chunk = m ? m[1] : text;
  }
  return new Set(findAllTreeIds(chunk));
}

function findF123Labels(text) {
  const result = {};
  const re = /([A-Z]{1,4}-T\d{3,5}).{0,40}?\bF\s*([123])\b|\bF\s*([123])\b.{0,40}?([A-Z]{1,4}-T\d{3,5})/gis;
  let m;
  while ((m = re.exec(text))) {
    let tid, lab;
    if (m[1] && m[2]) { tid = m[1]; lab = m[2]; }
    else { tid = m[4]; lab = m[3]; }
    const key = tid.toUpperCase().replace(/\s+/g, "");
    if (!result[key]) result[key] = new Set();
    result[key].add(`F${lab}`);
  }
  return result;
}

function parseExecutiveSummary(text) {
  let idx = text.toLowerCase().lastIndexOf("executive summary");
  if (idx < 0) idx = text.toLowerCase().lastIndexOf("\nsummary\n");
  const chunk = idx >= 0 ? text.slice(idx) : text.slice(-50000);

  function findInt(patterns) {
    for (const pat of patterns) {
      const m = chunk.match(pat);
      if (m) {
        const n = parseInt(String(m[1]).replace(/,/g, "").replace(/\s+/g, ""), 10);
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  }

  // Prefer narrative "A total 896 nos." over table cells that may be mis-aligned in pdf.js.
  const inspected = findInt([
    /A\s*total\s+([\d\s]+)\s+nos\.\s+of trees were inspected/i,
    /\(a\)\s*No\.\s*of Individual Trees Inspected\s+(\d{2,})/i,
    /Individual Trees Inspected[^\d]{0,40}(\d{2,})/i,
  ]);
  const notInspected = findInt([
    /\(b\)\s*No\.\s*of Individual Trees Not Inspected\s+(\d+)/i,
    /(\d+)\s+nos\.\s+of trees were not inspected/i,
  ]);
  const form2Total = findInt([
    /\(h\)\s*Total No\.\s*of Form 2\s+(\d+)/i,
    /Total no\.\s*of FORM 2\s+(\d+)/i,
    /Total No\.\s*of Form 2\s+(\d+)/i,
  ]);

  const orange = triageSubtotal(chunk, "Orange");
  const yellow = triageSubtotal(chunk, "Yellow");
  const nonColoured = triageSubtotal(chunk, "Non[- ]coloured");

  const notInspDetail = {};
  let m = chunk.match(/Construction Site([\s\S]*?)Undersized Tree/i);
  if (m) notInspDetail.construction = findAllTreeIds(m[1]);
  m = chunk.match(/Undersized Tree[^\n]*\n([\s\S]*?)(?:FORM 1|SUMMARY|Most common|NEWLY|$)/i);
  if (m) {
    const part = m[1].split(/SUMMARY/i)[0];
    notInspDetail.undersized = findAllTreeIds(part);
  }

  const topSpecies = {};
  m = chunk.match(/Most common species \(Top 5\)([\s\S]*?)Mature trees/i);
  if (m) {
    for (const line of m[1].split(/\n/)) {
      const mm = line.trim().match(/^([A-Z][A-Za-zx×.\s\-()]+?)\s+(\d+)\s*$/);
      if (mm) topSpecies[normSpace(mm[1]).replace(/×/g, "x")] = parseInt(mm[2], 10);
    }
  }

  const mature = {};
  m = chunk.match(/Mature trees \(DBH\s*>\s*500mm\)([\s\S]*?)(?:Page \d+|Declaration|CONCLUSION|$)/i);
  if (m) {
    const block = m[1].replace(/\n\s+/g, " ");
    const re = /([A-Z][A-Za-zx×.\s\-()]+?)\s+(\d+)(?=\s+[A-Z]|\s*$)/g;
    let mm;
    while ((mm = re.exec(block))) {
      let name = normSpace(mm[1]).replace(/×/g, "x").replace(/\s+/g, " ");
      if (name.includes("Quantity") || name.includes("Species")) continue;
      mature[name] = parseInt(mm[2], 10);
    }
  }

  return {
    inspected,
    not_inspected: notInspected,
    form2_total: form2Total,
    form2_orange: orange,
    form2_yellow: yellow,
    form2_non_coloured: nonColoured,
    not_inspected_detail: notInspDetail,
    top_species: topSpecies,
    mature_species: mature,
    raw_chunk_len: chunk.length,
  };
}

function triageSubtotal(chunk, colour) {
  let m = chunk.match(new RegExp(`${colour}\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`, "i"));
  if (m) return parseInt(m[3], 10);
  m = chunk.match(new RegExp(`${colour}[^\\n]*?(\\d+)\\s*$`, "im"));
  if (m) return parseInt(m[1], 10);
  return null;
}

export function compareForm1ToInventory(form1, inv, invAudit) {
  const es = form1.executive_summary || {};
  const stats = invAudit.stats;
  const activeN = inv.counts.active;
  const notInspN = inv.counts.not_inspected;
  const rows = [];

  function add(item, execV, invV, note = "") {
    const same = execV === invV;
    rows.push({
      item,
      executive: execV,
      inventory: invV,
      match: same ? "是" : (execV == null || invV == null ? "N/A" : "否"),
      note,
    });
  }

  add("已巡查個別樹木 (a)", es.inspected, activeN);
  add("未巡查個別樹木 (b)", es.not_inspected, notInspN, "Exec 與 Excel 口径可能不同（例如 Others 未列入摘要）");

  const detail = es.not_inspected_detail || {};
  const detailIds = [];
  for (const v of Object.values(detail)) {
    for (const tid of v || []) {
      if (!detailIds.includes(tid)) detailIds.push(tid);
    }
  }
  const invIds = inv.not_inspected.map((t) => t.tree_no);
  rows.push({
    item: "未巡查明細（Exec）",
    executive: detailIds.join(", "),
    inventory: `Excel 未巡查 ${invIds.length} 棵`,
    match: detailIds.length && detailIds.every((id) => invIds.includes(id)) ? "部分" : "否",
    note: "對照 inventory 未巡查清單",
  });

  add("Form 2 總數 (h)", es.form2_total, stats.form2_total);
  add("Form2 triage Orange", es.form2_orange, stats.form2_triage["Orange"] || 0);
  add("Form2 triage Yellow", es.form2_yellow, stats.form2_triage["Yellow"] || 0);

  let fromTreesNon = 0;
  for (const t of inv.active) {
    if (t.form2_attached) {
      const tri = (t.triage || "").trim().toLowerCase();
      if (!tri || tri === "no triage colour" || tri === "non-coloured" || tri === "non coloured") {
        fromTreesNon += 1;
      }
    }
  }
  add("Form2 triage Non-coloured / No Triage colour", es.form2_non_coloured, fromTreesNon);

  add(
    "全庫 triage Yellow（已巡查）",
    `（摘要未給全庫 Yellow 總數；Form2表 Yellow=${es.form2_yellow}）`,
    stats.yellow,
    "N/A（口径不同）"
  );
  rows[rows.length - 1].match = "N/A（口径不同）";

  add(
    "全庫 triage Orange（已巡查）",
    `（Form2表 Orange=${es.form2_orange}）`,
    stats.orange,
    es.form2_orange === stats.orange ? "與 Form2 Orange 一致" : ""
  );
  rows[rows.length - 1].match =
    es.form2_orange === stats.orange ? "N/A（口径不同）" : "否";

  for (const [sp, qty] of Object.entries(es.top_species || {})) {
    add(`Top: ${sp}`, qty, matchSpeciesCount(sp, stats.species_counts));
  }
  for (const [sp, qty] of Object.entries(es.mature_species || {})) {
    add(`Mature DBH>500: ${sp}`, qty, matchSpeciesCount(sp, stats.mature_species));
  }
  return rows;
}

function matchSpeciesCount(name, counts) {
  let nameN = normSpace(name).toLowerCase().replace(/×/g, "x").replace(/\s+/g, " ");
  for (const [k, v] of Object.entries(counts)) {
    const kn = k.toLowerCase().replace(/×/g, "x");
    if (kn === nameN || kn.startsWith(nameN) || nameN.startsWith(kn.split("(")[0].trim())) {
      return v;
    }
  }
  const parts = nameN.split(/\s+/);
  if (parts.length >= 2) {
    const key2 = parts.slice(0, 2).join(" ");
    let total = 0;
    let hit = false;
    for (const [k, v] of Object.entries(counts)) {
      const kn = k.toLowerCase().replace(/×/g, "x");
      if (kn.startsWith(key2)) {
        total += v;
        hit = true;
      }
    }
    if (hit) return total;
  }
  return 0;
}
