import { blank, toNum, toStr, normSpace, sciName, excelSerialToDate } from "./util.js";

export const LARGE_STATUS = "Large Tree(DBH >= 500mm or overall height >= 9m)";
export const FORM2_ACTION = "Form 2 Assessment";
export const REINSPECT = "Reinspection within 12 months";
export const YELLOW = "yellow";
export const ORANGE = "orange";

const WANTED = {
  "tree no": "tree_no",
  "tree species": "species",
  "height (m)": "height",
  "aggregated dbh (mm)": "agg_dbh",
  "dbh1 (mm)": "dbh1",
  "dbh2 (mm)": "dbh2",
  "dbh3 (mm)": "dbh3",
  "dbh4 (mm)": "dbh4",
  "dbh5 (mm)": "dbh5",
  "tree not inspected reason": "not_inspected",
  "tree not inspected (other reason)": "not_inspected_other",
  "triage colour": "triage",
  "tree status": "status",
  "remedial action": "remedial",
  "remedial action (others)": "remedial_others",
  "anticipated completion date": "completion_date",
  "form2 attached": "form2_attached",
  "location (eng)": "location_eng",
  "ha/eca": "ha_eca",
};

function reContract(v) {
  return /[A-Z]{1,3}_?\d{4}|KS\d+|HD|CONTRACT/i.test(v) && v.length < 80;
}

function findHeaderRow(rows) {
  const max = Math.min(30, rows.length);
  for (let i = 0; i < max; i++) {
    const row = rows[i] || [];
    const mapping = {};
    for (let j = 0; j < row.length; j++) {
      const v = row[j];
      if (v == null) continue;
      const key = normSpace(String(v)).toLowerCase();
      if (WANTED[key] != null) mapping[WANTED[key]] = j;
    }
    if (mapping.tree_no != null && mapping.species != null && mapping.triage != null) {
      return { headerRow: i, col: mapping };
    }
  }
  throw new Error("找不到 Tree Inventory Record 標題列（需含 Tree No / Tree Species / Triage Colour）");
}

function cellStr(v) {
  if (v instanceof Date) return toStr(v);
  if (typeof v === "number" && v > 20000 && v < 60000) {
    // likely Excel date serial
    const d = excelSerialToDate(v);
    if (d) return toStr(d);
  }
  return toStr(v);
}

/** Load inventory from SheetJS workbook (first sheet). */
export function loadInventoryFromWorkbook(wb, fileName = "inventory.xlsx") {
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
  const { headerRow, col } = findHeaderRow(rows);

  let contract = "";
  let estate = "";
  for (let i = 0; i < headerRow; i++) {
    const vals = (rows[i] || []).filter((v) => !blank(v)).map((v) => cellStr(v));
    for (const v of vals) {
      if (reContract(v)) contract = v;
      if (/ESTATE/i.test(v) || v.endsWith("邨") || v.endsWith("苑")) estate = v;
    }
  }

  const trees = [];
  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const get = (name) => {
      const idx = col[name];
      if (idx == null) return null;
      return idx < row.length ? row[idx] : null;
    };
    const treeNo = cellStr(get("tree_no"));
    if (!treeNo) continue;
    const height = toNum(get("height"));
    const agg = toNum(get("agg_dbh"));
    const dbhs = [1, 2, 3, 4, 5].map((n) => toNum(get("dbh" + n)));
    const present = dbhs.filter((d) => d != null);
    const maxDbh = present.length ? Math.max(...present) : null;
    let useDbh, dbhNote;
    if (agg == null || agg === 0) {
      useDbh = maxDbh != null ? maxDbh : 0;
      dbhNote = maxDbh != null ? "用 DBH1-5 最大值" : "";
    } else {
      useDbh = agg;
      dbhNote = "";
    }
    const notInsp = cellStr(get("not_inspected"));
    const removed = notInsp.toLowerCase() === "removed";
    const inspected = !removed && blank(notInsp);
    const completionRaw = get("completion_date");

    trees.push({
      tree_no: treeNo,
      species: cellStr(get("species")),
      height: height != null ? height : 0,
      agg_dbh: agg != null ? agg : 0,
      max_dbh: maxDbh != null ? maxDbh : 0,
      use_dbh: useDbh,
      dbh_note: dbhNote,
      not_inspected: notInsp,
      not_inspected_other: cellStr(get("not_inspected_other")),
      triage: cellStr(get("triage")),
      status: cellStr(get("status")),
      remedial: cellStr(get("remedial")),
      remedial_others: cellStr(get("remedial_others")),
      completion_date: completionRaw,
      completion_date_str: cellStr(completionRaw),
      form2_attached: cellStr(get("form2_attached")),
      location_eng: cellStr(get("location_eng")),
      ha_eca: cellStr(get("ha_eca")),
      removed,
      inspected,
    });
  }

  const active = trees.filter((t) => t.inspected);
  const removedTrees = trees.filter((t) => t.removed);
  const notInspected = trees.filter((t) => !t.removed && t.not_inspected);

  return {
    path: fileName,
    file_name: fileName,
    contract,
    estate,
    trees,
    active,
    removed: removedTrees,
    not_inspected: notInspected,
    counts: {
      total: trees.length,
      active: active.length,
      removed: removedTrees.length,
      not_inspected: notInspected.length,
    },
  };
}

export function auditInventory(inv, speciesRef) {
  const active = inv.active;
  const speciesGroups = new Map();
  for (const t of active) {
    if (!t.species) continue;
    if (!speciesGroups.has(t.species)) speciesGroups.set(t.species, []);
    speciesGroups.get(t.species).push(t.tree_no);
  }

  const speciesRows = [];
  let speciesIssues = 0;
  for (const sp of [...speciesGroups.keys()].sort()) {
    const treeList = speciesGroups.get(sp);
    const chk = speciesRef.checkPair(sp);
    const row = { ...chk, trees: treeList.length, example_trees: treeList.slice(0, 8) };
    if (chk.status !== "OK") speciesIssues += 1;
    speciesRows.push(row);
  }

  const sizeIssues = [];
  for (const t of active) {
    const h = t.height || 0;
    const d = t.use_dbh || 0;
    if (h >= 9 || d >= 500) {
      const tri = (t.triage || "").toLowerCase();
      if (tri !== YELLOW && tri !== ORANGE) {
        sizeIssues.push({
          tree_no: t.tree_no, height: t.height, agg_dbh: t.agg_dbh,
          max_dbh: t.max_dbh, triage: t.triage || "(空白)",
          status: t.status || "(空白)", remedial: t.remedial || "(空白)",
          note: "Height≥9 或 DBH≥500，但分流顏色不是 yellow/orange",
        });
      }
    }
  }

  const yo = active.filter((t) => [YELLOW, ORANGE].includes((t.triage || "").toLowerCase()));
  const statusIssues = [];
  for (const t of yo) {
    if (normSpace(t.status) !== LARGE_STATUS) {
      statusIssues.push({
        tree_no: t.tree_no, triage: t.triage,
        status: t.status || "(空白)", height: t.height, agg_dbh: t.agg_dbh,
        note: "triage 為 yellow/orange 但 Tree Status 不是 Large Tree(...)",
      });
    }
  }

  const withF2 = active.filter((t) => t.form2_attached);
  const f2RaIssues = [];
  for (const t of withF2) {
    if (normSpace(t.remedial) !== FORM2_ACTION) {
      f2RaIssues.push({
        tree_no: t.tree_no, form2_attached: t.form2_attached,
        remedial: t.remedial || "(空白)",
        note: "Form2 Attached 有編號但 Remedial Action 不是 Form 2 Assessment",
      });
    }
  }

  const yellowNonF2 = active.filter(
    (t) => (t.triage || "").toLowerCase() === YELLOW && normSpace(t.remedial) !== FORM2_ACTION
  );
  const yellowReIssues = [];
  for (const t of yellowNonF2) {
    const othersOk = Boolean(t.remedial_others);
    const reinspectOk = normSpace(t.remedial_others) === REINSPECT;
    if (!othersOk || !reinspectOk) {
      yellowReIssues.push({
        tree_no: t.tree_no, triage: t.triage,
        remedial: t.remedial || "(空白)",
        remedial_others: t.remedial_others || "(空白)",
        note: "Yellow 且非 Form 2 Assessment 時，應填 Others，且 Remedial Action (Others) 為 Reinspection within 12 months",
      });
    }
  }

  const withRa = active.filter((t) => t.remedial);
  const dateIssues = [];
  for (const t of withRa) {
    if (blank(t.completion_date) && !t.completion_date_str) {
      dateIssues.push({
        tree_no: t.tree_no, remedial: t.remedial,
        completion_date: "(空白)",
        note: "有 Remedial Action 但未填 Anticipated Completion Date",
      });
    }
  }

  const triageCounts = {};
  for (const t of active) {
    const k = t.triage || "No Triage colour";
    triageCounts[k] = (triageCounts[k] || 0) + 1;
  }
  const form2Triage = {};
  for (const t of withF2) {
    const tri = t.triage || "No Triage colour";
    form2Triage[tri] = (form2Triage[tri] || 0) + 1;
  }
  const speciesCounts = {};
  for (const t of active) {
    if (!t.species) continue;
    const k = sciName(t.species);
    speciesCounts[k] = (speciesCounts[k] || 0) + 1;
  }
  const mature = active.filter((t) => (t.use_dbh || 0) > 500);
  const matureSpecies = {};
  for (const t of mature) {
    const k = sciName(t.species);
    matureSpecies[k] = (matureSpecies[k] || 0) + 1;
  }

  return {
    assumption: "Inventory 規則只套用於已巡查樹木（非 Removed，且「Tree not inspected Reason」空白）。",
    checked_active: active.length,
    species_rows: speciesRows,
    species_issues: speciesIssues,
    size_issues: sizeIssues,
    status_issues: statusIssues,
    f2_ra_issues: f2RaIssues,
    yellow_re_issues: yellowReIssues,
    date_issues: dateIssues,
    counts_checked: {
      species_unique: speciesRows.length,
      size_rule: active.length,
      yo_status: yo.length,
      form2_attached: withF2.length,
      yellow_non_f2: yellowNonF2.length,
      with_remedial: withRa.length,
    },
    stats: {
      triage_counts: triageCounts,
      form2_total: withF2.length,
      form2_triage: form2Triage,
      species_counts: speciesCounts,
      mature_species: matureSpecies,
      yellow: triageCounts["Yellow"] || 0,
      orange: triageCounts["Orange"] || 0,
    },
  };
}
