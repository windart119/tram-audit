import { normSpace, escapeRegExp } from "./util.js";

const TREE_ID_RE = /\b([A-Z]{1,4}-T\d{3,5})\b/i;

const BRANCH_ITEMS = [
  "Co-dominant branches", "Included bark", "Cross branches", "Crooks or abrupt bends",
  "Sap flow", "Cracks or splits", "Decay or cavity", "Heavy lateral limb", "Deadwood",
  "Canker", "Galls", "Burls", "Wounds or mechanical injury",
];
const TRUNK_ITEMS = [
  "Codominant trunks", "Co-dominant trunks", "Included bark", "Cracks or splits",
  "Decay or cavity", "Lean", "Wounds or mechanical injury", "Canker", "Galls", "Burls", "Sap flow",
];
const ROOT_ITEMS = [
  "Root collar not visible", "Cracks or splits", "Exposed root", "Root rot",
  "Cut or pruned roots", "Trunk girdling", "Girdling root", "Dead surface roots",
  "Root-plate movement", "Wounds or mechanical injury",
];

function search(text, patterns) {
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m) return m[1];
  }
  return null;
}

function searchNum(text, patterns) {
  const s = search(text, patterns);
  if (s == null) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function section(text, start, end) {
  const re = new RegExp(`${start}([\\s\\S]*?)(?:${end})`, "i");
  const m = text.match(re);
  return m ? m[1] : "";
}

function checkedInSection(text, start, end, items) {
  const sec = section(text, start, end) || text;
  const checked = [];
  for (const item of items) {
    const esc = escapeRegExp(item);
    // Require checked box immediately before the item (do not cross an empty ☐).
    const re = new RegExp(`☑\\s*${esc}`, "i");
    const reLoose = new RegExp(`☑([^\\n☐]{0,30})${esc}`, "i");
    if (re.test(sec) || reLoose.test(sec)) {
      checked.push(item);
    }
  }
  return checked;
}

function parseInspectionDatetime(text) {
  let m = text.match(/Date and Time of Inspection[\s\S]{0,200}?(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2})\s+(\d{2})/i);
  if (!m) m = text.match(/巡查日期及時間[\s\S]{0,120}?(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2})\s+(\d{2})/);
  if (!m) m = text.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2})\s+(\d{2})/);
  if (!m) return null;
  const [d, mo, y] = m[1].split("/").map(Number);
  const hh = parseInt(m[2], 10);
  const mm = parseInt(m[3], 10);
  const dt = new Date(y, mo - 1, d, hh, mm, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function parseOccupancy(text) {
  const rows = [];
  const re1 = /^\s*([123])\s+([A-Za-z][^\n]{5,100}?)\s+(Within dripline|Outside dripline|Within 1\.5)?\s+(Frequent|Occasional|Constant|Rare)\b/gim;
  let m;
  while ((m = re1.exec(text))) {
    rows.push({ target_no: m[1], target: normSpace(m[2]), occupancy: m[4][0].toUpperCase() + m[4].slice(1).toLowerCase() });
  }
  if (!rows.length) {
    const re2 = /^\s*([123])\s+.*?\b(Frequent|Occasional|Constant|Rare)\b/gim;
    while ((m = re2.exec(text))) {
      const line = m[0];
      if (/People|park|Road|Building|vehicle|pedestrian|Facility|seating/i.test(line)) {
        rows.push({
          target_no: m[1], target: "",
          occupancy: m[2][0].toUpperCase() + m[2].slice(1).toLowerCase(),
        });
      }
    }
  }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (seen.has(r.target_no)) continue;
    seen.add(r.target_no);
    out.push(r);
  }
  return out;
}

function otherObservations(text) {
  const result = {};
  const pairs = [
    ["crown", "Crown Conditions", "Branch Conditions"],
    ["branch", "Branch Conditions", "Trunk Conditions"],
    ["trunk", "Trunk Conditions", "Root Conditions"],
    ["root", "Root Conditions", "Risk Categorisation"],
  ];
  for (const [label, start, end] of pairs) {
    const sec = section(text, start, end);
    const m = sec.match(/Other observations\s*其他觀察\s*([^\n☑☐⚫⚪]*)/i);
    if (m) {
      const val = normSpace(m[1]);
      if (val && !/^other observations$/i.test(val) && val !== "其他觀察" && !/^A4-\d+$/.test(val)) {
        result[label] = val;
      }
    }
  }
  return result;
}

function photoTitles(pages) {
  const titles = [];
  let attachedIdx = null;
  for (let i = 0; i < pages.length; i++) {
    if (/Attached Information/i.test(pages[i])) { attachedIdx = i; break; }
  }
  const start = attachedIdx != null ? attachedIdx + 1 : 0;
  for (const p of pages.slice(start)) {
    if (/Declaration/i.test(p)) break;
    let lines = p.split("\n").map((ln) => normSpace(ln)).filter(Boolean);
    lines = lines.filter((ln) => !/^A4-\d+$/.test(ln));
    if (!lines.length) continue;
    const title = lines[0];
    if (/Attached Information|Appendix|Tree Risk|Mitigation|Risk Categorisation/i.test(title)) continue;
    if (title.length <= 80) titles.push(title);
  }
  const seen = new Set();
  const out = [];
  for (const t of titles) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function parseRisk(text) {
  let sec = section(
    text,
    "Risk Categorisation",
    "For tree obtained|appropriate mitigation measures|Matrix\s*1\s*:|Mitigation Measures\s*緩減措施|Mitigation Measures"
  ) || text;
  const matrixCut = sec.search(/Matrix\s*1\s*:\s*Likelihood|For tree obtained|appropriate mitigation/i);
  if (matrixCut > 0) sec = sec.slice(0, matrixCut);
  const rows = [];
  const lines = sec.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*([123])\s+/);
    if (!m) continue;
    const ctxLines = lines.slice(Math.max(0, i - 4), i + 8);
    const window = ctxLines.join("\n");
    const rowText = lines.slice(i, Math.min(lines.length, i + 3)).join("\n");
    // Ignore advisory notes that mention Extreme/High risk rating
    const cleanRow = rowText.replace(/For tree obtained[\s\S]*/i, "").replace(/appropriate mitigation[\s\S]*/i, "");
    const ratings = [...cleanRow.matchAll(/\b(Extreme|High|Moderate|Low)\b/gi)].map((x) => x[1]);
    const rating = ratings.length ? ratings[ratings.length - 1][0].toUpperCase() + ratings[ratings.length - 1].slice(1).toLowerCase() : "";

    let part = "";
    if (/Medium\s+branch/i.test(window) && /diameter\s*>\s*100/i.test(window)) {
      part = "Medium branch (diameter >100 mm but <200 mm)";
    } else if (/Large\s+branch/i.test(window)) {
      part = "Large branch (diameter >= 200 mm)";
    } else if (/Small\s+branch/i.test(window)) {
      part = "Small branch (diameter <=100 mm)";
    } else if (/Whole\s*Tree/i.test(window)) {
      part = "Whole Tree";
    } else if (/\bCrown\b/i.test(window)) {
      part = "Crown";
    } else if (/\bTrunk\b/i.test(window)) {
      part = "Trunk";
    } else if (/\bRoot\b/i.test(window)) {
      part = "Root";
    }

    let concern = "";
    if (/Co-dominant branches with included[\s\S]{0,400}?bark/i.test(window)) {
      concern = "Co-dominant branches with included bark";
    } else if (/Imbalanced crown/i.test(window)) {
      concern = "Imbalanced crown";
    } else if (/Root restriction/i.test(window)) {
      concern = "Root restriction";
    } else if (/Exposed root/i.test(window)) {
      concern = "Exposed root";
    } else if (/Girdling root/i.test(window)) {
      concern = "Girdling root";
    } else if (/Included bark/i.test(window)) {
      concern = "Included bark";
    } else if (/Co-dominant branches/i.test(window)) {
      concern = "Co-dominant branches";
    }

    rows.push({
      target_no: m[1],
      tree_part: part || "（未能解析）",
      concern: concern || "（未能解析）",
      risk_rating: rating,
    });
  }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (seen.has(r.target_no)) continue;
    if (!r.risk_rating && r.tree_part.startsWith("（") && r.concern.startsWith("（")) continue;
    seen.add(r.target_no);
    out.push(r);
  }
  return out;
}

function parseMitigation(text) {
  const sec = section(text, "Mitigation Measures", "Declaration|Overall|General Remarks|I, the Inspection") || text;
  const rows = [];
  const re1 = /^\s*([123])\s+([A-Za-z][A-Za-z /()\-0-9><,]*)\s+.*?(\bExtreme|\bHigh|\bModerate|\bLow)\s*$/gm;
  let m;
  while ((m = re1.exec(sec))) {
    rows.push({
      target_no: m[1],
      tree_part: normSpace(m[2].split("  ")[0]),
      residual_risk: m[3].replace(/^\b/, "").replace(/^./, (c) => c.toUpperCase()),
    });
  }
  // normalize residual
  for (const r of rows) {
    const rr = r.residual_risk.match(/(Extreme|High|Moderate|Low)/i);
    r.residual_risk = rr ? rr[1][0].toUpperCase() + rr[1].slice(1).toLowerCase() : r.residual_risk;
  }
  if (!rows.length) {
    const re2 = /([123])\s+(Crown|Trunk|Root|Whole tree|[A-Za-z ]*branch[A-Za-z ()0-9><-]*)\s+.*?(\bExtreme|\bHigh|\bModerate|\bLow)\b/gi;
    while ((m = re2.exec(sec))) {
      rows.push({
        target_no: m[1],
        tree_part: normSpace(m[2]),
        residual_risk: m[3][0].toUpperCase() + m[3].slice(1).toLowerCase(),
      });
    }
  }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (seen.has(r.target_no)) continue;
    seen.add(r.target_no);
    out.push(r);
  }
  return out;
}

/**
 * Parse the "General Information 基本資料" section on Form 2 page 1.
 * Works for pdftotext -layout text and for the browser pdf.js layout text
 * (where values may sit on the line above their labels, and "Post" may be
 * glued to the officer name). Any field that cannot be read is "".
 */
export function parseForm2GeneralInfo(text) {
  text = String(text || "");
  const page1 = text.split("\f")[0] || text;
  let sec = page1;
  const sm = page1.search(/General Information|基本資料/i);
  if (sm >= 0) {
    sec = page1.slice(sm);
    const em = sec.search(/Tree Information|樹木資料/i);
    if (em > 0) sec = sec.slice(0, em);
  }
  const clean = (v) => normSpace(v || "");
  const dept = search(sec, [
    /機構\s+(.+?)\s+(?:Inspection\s+Officer|巡查人員)/i,
    /Dept\.?\s*\/\s*Agency\s+(.+?)\s+(?:Inspection\s+Officer|巡查人員)/i,
  ]);
  let officer = search(sec, [
    /巡查人員\s+(.+?)\s*(?:Post\b|職位)/i,
    /Inspection\s+Officer\s+(.+?)\s*(?:Post\b|職位)/i,
  ]);
  officer = clean(officer).replace(/\s*Post$/i, "").trim();
  const post = search(sec, [/(?:Post\s*)?職位\s+([^\n]+)/i, /\bPost\s+([^\n]+)/i]);
  const contract = search(sec, [
    /合約編號\s+(.+?)\s+(?:File\s*Ref|檔案編號)/i,
    /Contract\s*No\.?\s+(.+?)\s+(?:File\s*Ref|檔案編號)/i,
  ]);
  const fileRef = search(sec, [/檔案編號\s+(\S+)/i, /File\s*Ref\.?\s+(\S+)/i]);

  // Inspection date/time: dd/mm/yyyy followed by hr and min (e.g. "14/11/2026  09  00").
  let dateInsp = "";
  let timeInsp = "";
  let lastDate = "";
  const dtm = sec.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2})\s*[:：]?\s+(\d{2})(?!\d)/)
    || sec.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}):(\d{2})(?!\d)/);
  const dates = [...sec.matchAll(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/g)];
  if (dtm) {
    dateInsp = dtm[1];
    timeInsp = String(parseInt(dtm[2], 10)).padStart(2, "0") + ":" + dtm[3];
    const after = dates.filter((d) => d.index > dtm.index);
    if (after.length) lastDate = after[0][1];
  } else if (dates.length) {
    dateInsp = dates[0][1];
    if (dates.length > 1) lastDate = dates[1][1];
  }

  const timeSpent = search(sec, [
    /所用時間\s+(\d+(?:\.\d+)?\s*(?:hrs?|hours?|分鐘|mins?))/i,
    /Inspection\s+Time\s+Spent[^\n]*?(\d+(?:\.\d+)?\s*hrs?)/i,
  ]);
  const freq = search(sec, [
    /巡查週期\s+(\d+(?:\.\d+)?\s*(?:months?|years?|weeks?|個月|年))/i,
    /Inspection\s+Frequency[^\n]*?(\d+(?:\.\d+)?\s*(?:months?|years?|weeks?))/i,
  ]);

  // Dept. Tree ID from Tree Information (first tree id after the label).
  const deptTreeId = search(page1, [
    /Dept\.\s*Tree\s*ID[\s\S]{0,300}?\b([A-Z]{1,4}-T\d{3,5})\b/i,
  ]);

  return {
    dept_tree_id: deptTreeId ? deptTreeId.toUpperCase() : "",
    dept_agency: clean(dept),
    officer,
    post: clean(post),
    contract_no: clean(contract),
    file_ref: clean(fileRef),
    date_inspection: dateInsp,
    time_inspection: timeInsp,
    last_inspection_date: lastDate,
    time_spent: clean(timeSpent),
    frequency: clean(freq),
  };
}

/** One row per parsed Form 2, sorted by Tree No (then PDF name). */
export function form2GeneralInfoRows(form2List) {
  const rows = (form2List || []).map((f2) => {
    const g = f2.general_info || parseForm2GeneralInfo(f2.text || "");
    return {
      pdf: f2.file_name || "",
      tree_no: g.dept_tree_id || f2.tree_no || "",
      ...g,
    };
  });
  rows.sort((a, b) => {
    const t = String(a.tree_no).localeCompare(String(b.tree_no), "en", { numeric: true });
    return t !== 0 ? t : String(a.pdf).localeCompare(String(b.pdf));
  });
  return rows;
}

export function parseForm2FromText(text, fileName = "Form2.pdf") {
  const pages = text.split("\f");

  let officer = search(text, [
    /Inspection Officer[^\n]*?巡查人員\s+([A-Z][A-Za-z]+(?:\s+[A-Z][a-zA-Z]+)*)/i,
    /巡查人員\s+([A-Z][A-Za-z]+(?:\s+[A-Z][a-zA-Z]+)*)/i,
    /Name of Inspection Officer:[\s\S]*?\n\s*([A-Z][A-Za-z]+(?:\s+[A-Z][a-zA-Z]+)*)/i,
  ]);
  officer = normSpace(officer || "").replace(/\s*Post$/i, "").replace(/\s*職位.*$/i, "").trim();
  const dt = parseInspectionDatetime(text);
  const timeSpent = search(text, [/Inspection Time Spent[^\n]*?(\d+(?:\.\d+)?\s*hr)/i]);

  let treeNo = search(text, [
    /Dept\.\s*Tree ID[^\n]*?\n[^\n]*?\b([A-Z]{1,4}-T\d{3,5})\b/i,
    /部門樹木編號[^\n]*?\b([A-Z]{1,4}-T\d{3,5})\b/i,
    /\b([A-Z]{1,4}-T\d{3,5})\b/,
  ]);
  const fnameIds = [...fileName.toUpperCase().matchAll(/\b([A-Z]{1,4}-T\d{3,5})\b/g)].map((x) => x[1]);
  if (fnameIds.length) treeNo = fnameIds[0];

  let species = search(text, [
    /Tree Species\s*樹種\s*([A-Za-z][A-Za-zx× .()-]+?)(?:\s+Triage|\s+分流)/i,
  ]);
  if (!species && treeNo) {
    const re = new RegExp(`${escapeRegExp(treeNo)}[\\s\\S]{0,120}?([A-Z][a-z]+(?:\\s+x)?\\s+[a-z\\-]+)`);
    const m = text.match(re);
    if (m) species = m[1];
  }
  species = normSpace(species || "").replace(/×/g, "x");

  const triage = search(text, [
    /(?:Triage\s*Colour|分流顏色)[\s\S]{0,120}?(Yellow|Orange|Red|Black|Non-coloured)/i,
    /(?:^|[^A-Za-z])(Yellow|Orange|Red|Black|Non-coloured)(?=[^A-Za-z]|$)/i,
  ]);
  let height = null;
  let hm = text.match(/Tree Height\(m\)[^\n]*\n\s*(\d+(?:\.\d+)?)/i);
  if (hm) height = parseFloat(hm[1]);
  if (height == null) {
    height = searchNum(text, [
      /樹高\(米\)[^\d\n]*\n\s*(\d+(?:\.\d+)?)/i,
      /Tree Height\(m\)\s*樹高[^\d]*?(\d+(?:\.\d+)?)/i,
    ]);
  }

  // Prefer English Aggregated DBH label; allow lots of layout whitespace.
  // Avoid Chinese 總胸徑…\d which can skip ahead to "500" in Large Tree text.
  let aggDbh = searchNum(text, [
    /Aggregated DBH \(mm\)\s+(\d+(?:\.\d+)?)/i,
    /Aggregated DBH \(mm\)[^\d\n]{0,20}\n[^\d]{0,200}?(\d+(?:\.\d+)?)/i,
    /Aggregated DBH \(mm\)[\s\S]{0,300}?(\d{2,4})(?!\s*mm)/i,
  ]);
  if (aggDbh == null) {
    // Fallback: first DBH column value after "DBH of tree trunk" header block
    const m = text.match(/DBH of tree trunk[\s\S]{0,250}?\n[^\d\n]*(\d{2,4})(?:\s+\d+)/i);
    if (m) aggDbh = parseFloat(m[1]);
  }

  const occupancy = parseOccupancy(text);
  const branch = checkedInSection(text, "Branch Conditions", "Trunk Conditions", BRANCH_ITEMS);
  const trunk = checkedInSection(text, "Trunk Conditions", "Root Conditions", TRUNK_ITEMS);
  const root = checkedInSection(text, "Root Conditions", "Risk Categorisation", ROOT_ITEMS);
  const crownExtra = [];
  if (/☑\s*Imbalanced crown/i.test(text)) crownExtra.push("Imbalanced crown");
  const otherObs = otherObservations(text);
  const titles = photoTitles(pages);
  const riskRows = parseRisk(text);
  const mitigationRows = parseMitigation(text);

  const pad = (n) => String(n).padStart(2, "0");
  let dtStr = "";
  if (dt) {
    dtStr = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }

  return {
    path: fileName, file_name: fileName, tree_no: treeNo || "",
    species, triage: triage || "", height, agg_dbh: aggDbh,
    officer, inspection_dt: dt, inspection_dt_str: dtStr,
    time_spent: normSpace(timeSpent || ""), occupancy,
    branch_checked: branch, trunk_checked: trunk, root_checked: root,
    crown_extra: crownExtra, other_observations: otherObs,
    photo_titles: titles, risk_rows: riskRows, mitigation_rows: mitigationRows,
    general_info: parseForm2GeneralInfo(text),
    text,
  };
}

function softMatch(a, b) {
  const ta = new Set(a.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2));
  const tb = new Set(b.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2));
  if (!ta.size || !tb.size) return false;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter >= Math.min(2, ta.size, tb.size);
}

function photoMatches(item, titles) {
  const itemL = item.toLowerCase();
  const tokens = itemL.split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  for (const title of titles) {
    const tl = title.toLowerCase();
    if (itemL.includes(tl) || tl.includes(itemL) || itemL === tl) return true;
    if (itemL.includes(tl) || tl.includes(itemL)) return true;
    const hits = tokens.filter((tok) => tl.includes(tok)).length;
    if (hits >= Math.max(1, tokens.length - 1)) return true;
    if (itemL.includes("girdling") && tl.includes("girdling")) return true;
    if (itemL.includes("exposed root") && (tl.includes("exposed") || tl.includes("root"))) return true;
    if (itemL.includes("co-dominant") && tl.includes("co-dominant")) return true;
    if (itemL.includes("included bark") && (tl.includes("included") || tl.includes("bark"))) return true;
  }
  return false;
}

function concernMentioned(concern, branch, trunk, root, extras, otherObs) {
  const c = concern.toLowerCase();
  for (const items of [branch, trunk, root]) {
    for (const it of items) {
      const il = it.toLowerCase();
      if (il.includes(c) || c.includes(il) || softMatch(c, il)) {
        return ["有在 Branch/Trunk/Root 提及", ""];
      }
    }
  }
  const extraAll = [...extras, ...Object.values(otherObs)];
  for (const e of extraAll) {
    const el = e.toLowerCase();
    if (el.includes(c) || c.includes(el) || softMatch(c, el)) {
      return ["未在 Branch/Trunk/Root 剔選中，但在其他欄有", `${concern} 見於其他欄／Other observations／Crown`];
    }
  }
  return ["未在 Branch/Trunk/Root（或其他欄）找到", "需留意"];
}

function partCorresponds(part, concern) {
  const p = part.toLowerCase();
  const c = concern.toLowerCase();
  if (p.includes("whole")) return true;
  const mapping = [
    ["crown", ["crown", "imbalanced", "foliage", "dieback"]],
    ["branch", ["branch", "limb", "deadwood", "included bark", "co-dominant"]],
    ["trunk", ["trunk", "stem", "lean", "cavity"]],
    ["root", ["root", "girdling", "restriction", "exposed"]],
  ];
  for (const [key, words] of mapping) {
    if (p.includes(key)) return words.some((w) => c.includes(w)) || c.includes(key);
  }
  if (p.includes("branch")) {
    return ["branch", "limb", "bark", "deadwood", "co-dominant", "cross"].some((w) => c.includes(w));
  }
  return true;
}

export function auditForm2List(form2List, inv) {
  const byNo = Object.fromEntries(inv.trees.map((t) => [t.tree_no, t]));
  const invCompare = [];
  const details = [];
  const issues = [];
  const officers = [];

  for (const f2 of form2List) {
    const tid = f2.tree_no;
    const invT = byNo[tid];
    let compareOk = true;
    const notes = [];
    let invSpecies = "", invHeight = "", invDbh = "", invTriage = "", invF2a = "";
    if (!invT) {
      compareOk = false;
      notes.push("inventory 找不到此樹號");
    } else {
      invSpecies = invT.species;
      invHeight = invT.height;
      invDbh = invT.agg_dbh || invT.use_dbh;
      invTriage = invT.triage;
      invF2a = invT.form2_attached;
      const invSci = invSpecies.includes("/") ? invSpecies.split("/")[0].trim() : invSpecies;
      if (f2.species && invSci && !f2.species.toLowerCase().includes(invSci.toLowerCase()) &&
          !invSci.toLowerCase().includes(f2.species.toLowerCase())) {
        compareOk = false; notes.push("樹種不一致");
      }
      if (f2.height != null && invHeight != null && Math.abs(Number(f2.height) - Number(invHeight)) > 0.1) {
        compareOk = false; notes.push("樹高不一致");
      }
      if (f2.agg_dbh != null && invDbh != null && Math.abs(Number(f2.agg_dbh) - Number(invDbh)) > 0.1) {
        compareOk = false; notes.push("DBH不一致");
      }
      if (f2.triage && invTriage && f2.triage.toLowerCase() !== invTriage.toLowerCase()) {
        compareOk = false; notes.push("triage不一致");
      }
    }

    invCompare.push({
      pdf: f2.file_name, tree_no: tid, f2_species: f2.species, inv_species: invSpecies,
      f2_height: f2.height, inv_height: invHeight,
      f2_dbh: f2.agg_dbh, inv_dbh: invDbh,
      f2_triage: f2.triage, inv_triage: invTriage,
      inv_form2_attached: invF2a,
      result: compareOk ? "一致" : "不符", note: notes.join("；"),
    });

    const occVals = f2.occupancy.map((o) => o.occupancy);
    const hasOccasional = occVals.some((v) => v.toLowerCase() === "occasional");
    const occDesc = f2.occupancy.map((o) => `${o.target_no} ${o.target}=${o.occupancy}`.trim()).join(", ") || "（未能解析）";
    details.push({
      tree_no: tid, check: "Target occupancy rate", value: occDesc,
      result: hasOccasional ? "有 occasional（需留意）" : `無 occasional（本份為 ${occVals.join("/") || "未明"}）`,
      note: "規則要求留意是否填 occasional",
    });

    for (const [label, items] of [
      ["Branch condition 剔選 vs 相片", f2.branch_checked],
      ["Trunk condition 剔選 vs 相片", f2.trunk_checked],
      ["Root condition 剔選 vs 相片", f2.root_checked],
    ]) {
      for (const it of items) {
        const ok = photoMatches(it, f2.photo_titles);
        details.push({
          tree_no: tid, check: label,
          value: `剔選: ${it}；相片: ${f2.photo_titles.join(", ")}`,
          result: ok ? "有配對相片" : "未找到配對相片", note: "",
        });
        if (!ok) {
          issues.push({ tree_no: tid, check: label, result: "需留意", note: `${it}: 未找到配對相片` });
        }
      }
    }

    const extras = [...(f2.crown_extra || [])];
    const otherObs = f2.other_observations || {};
    for (const rr of f2.risk_rows) {
      const [res, note] = concernMentioned(
        rr.concern, f2.branch_checked, f2.trunk_checked, f2.root_checked, extras, otherObs
      );
      details.push({
        tree_no: tid, check: "Risk condition(s) of concern 是否在 B/T/R",
        value: `Concern=${rr.concern}; Branch=${JSON.stringify(f2.branch_checked)}; Trunk=${JSON.stringify(f2.trunk_checked)}; Root=${JSON.stringify(f2.root_checked)}; Extra=${JSON.stringify([...extras, ...Object.values(otherObs)])}`,
        result: res, note,
      });
      if (res.includes("未在 Branch/Trunk/Root")) {
        issues.push({ tree_no: tid, check: "Risk concern vs B/T/R", result: "需留意", note: `${rr.concern}: ${res}` });
      }
      const partOk = partCorresponds(rr.tree_part, rr.concern);
      details.push({
        tree_no: tid, check: "Risk tree part 與 condition of concern 對應",
        value: `Part=${rr.tree_part}; Concern=${rr.concern}`,
        result: partOk ? "對應" : "可能不對應", note: "",
      });
      if (!partOk) {
        issues.push({
          tree_no: tid, check: "Risk tree part vs concern", result: "需留意",
          note: `Part=${rr.tree_part}; Concern=${rr.concern}`,
        });
      }
    }

    const riskParts = f2.risk_rows.map((rr) => rr.tree_part);
    const concerns = f2.risk_rows.map((rr) => rr.concern);
    for (const mr of f2.mitigation_rows) {
      const ok = riskParts.some((rp) =>
        mr.tree_part.toLowerCase() === rp.toLowerCase() ||
        mr.tree_part.toLowerCase().includes(rp.toLowerCase()) ||
        rp.toLowerCase().includes(mr.tree_part.toLowerCase())
      ) || concerns.some((c) => partCorresponds(mr.tree_part, c));
      details.push({
        tree_no: tid, check: "Mitigation tree part 對應 Risk",
        value: `Mitigation Part=${mr.tree_part}; Risk Parts=${JSON.stringify(riskParts)}; Concerns=${JSON.stringify(concerns)}`,
        result: ok ? "對應" : "可能不對應", note: "",
      });
      let matchingRisk = f2.risk_rows.filter((rr) => rr.target_no === mr.target_no);
      if (!matchingRisk.length) matchingRisk = f2.risk_rows.slice(0, 1);
      for (const rr of matchingRisk) {
        const same = (rr.risk_rating || "").toLowerCase() === (mr.residual_risk || "").toLowerCase();
        details.push({
          tree_no: tid, check: "Risk rating vs Residual risk",
          value: `Risk rating=${rr.risk_rating}; Residual=${mr.residual_risk}`,
          result: same ? "一致" : "不一致", note: "",
        });
        if (!same) {
          issues.push({
            tree_no: tid, check: "Risk rating vs Residual risk", result: "不符",
            note: `Risk=${rr.risk_rating}; Residual=${mr.residual_risk}`,
          });
        }
      }
    }

    officers.push({
      tree_no: tid, pdf: f2.file_name, officer: f2.officer,
      datetime: f2.inspection_dt, datetime_str: f2.inspection_dt_str,
      time_spent: f2.time_spent,
    });
  }

  const officersSorted = [...officers].sort((a, b) => {
    const ta = a.datetime ? a.datetime.getTime() : Number.MAX_SAFE_INTEGER;
    const tb = b.datetime ? b.datetime.getTime() : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a.tree_no.localeCompare(b.tree_no);
  });
  for (let i = 0; i < officersSorted.length; i++) {
    const row = officersSorted[i];
    if (i === 0 || !row.datetime || !officersSorted[i - 1].datetime) {
      row.interval = "—";
    } else {
      const mins = Math.floor((row.datetime - officersSorted[i - 1].datetime) / 60000);
      row.interval = mins === 0 ? "0 分鐘（同時段）" : `${mins} 分鐘`;
    }
  }

  return {
    inv_compare: invCompare, details, issues,
    officers: officersSorted, parsed_count: form2List.length,
  };
}
