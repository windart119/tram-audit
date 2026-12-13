const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp", ".webp"]);
const TREE_ID_RE = /([A-Z]{1,4}-T\d{3,5})/i;
const F_LABEL_RE = /(?:^|[^A-Z0-9])F\s*([123])(?:[^A-Z0-9]|$)/i;

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

/** @param {Array<{name:string, path?:string}>} imageFiles */
export function scanPhotoFiles(imageFiles) {
  const result = {};
  if (!imageFiles || !imageFiles.length) return result;
  const sorted = [...imageFiles].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  for (const f of sorted) {
    const name = f.name || "";
    if (!IMAGE_EXTS.has(extOf(name))) continue;
    const m = name.match(TREE_ID_RE);
    if (!m) continue;
    const tid = m[1].toUpperCase();
    if (!result[tid]) result[tid] = { F1: [], F2: [], F3: [], other: [] };
    const labs = [...name.matchAll(/(?:^|[^A-Z0-9])F\s*([123])(?:[^A-Z0-9]|$)/gi)];
    if (labs.length) {
      for (const lab of labs) result[tid][`F${lab[1]}`].push(f.path || name);
    } else {
      result[tid].other.push(f.path || name);
    }
  }
  return result;
}

export function auditPhotos(inv, imageFiles, form1) {
  const folderMap = scanPhotoFiles(imageFiles);
  const overviewIds = new Set((form1 && form1.overview_ids) || []);
  const f123Pdf = (form1 && form1.f123_by_tree) || {};
  const folderHasF123 = Object.values(folderMap).some(
    (b) => (b.F1 && b.F1.length) || (b.F2 && b.F2.length) || (b.F3 && b.F3.length)
  );
  const hasF123 = Boolean(form1 && form1.has_f123_labels) || folderHasF123;

  const activeIds = new Set(inv.active.map((t) => t.tree_no));
  const removedIds = new Set(inv.removed.map((t) => t.tree_no));

  const photosByTree = {};
  const allPhotoTrees = new Set([
    ...Object.keys(folderMap),
    ...overviewIds,
    ...Object.keys(f123Pdf),
  ]);
  for (const tid of [...allPhotoTrees].sort()) {
    const entry = {
      F1: [...(folderMap[tid]?.F1 || [])],
      F2: [...(folderMap[tid]?.F2 || [])],
      F3: [...(folderMap[tid]?.F3 || [])],
      other: [...(folderMap[tid]?.other || [])],
      overview: overviewIds.has(tid),
      pdf_labels: new Set(f123Pdf[tid] || []),
    };
    for (const lab of entry.pdf_labels) {
      if (["F1", "F2", "F3"].includes(lab) && !entry[lab].length) {
        entry[lab].push(`(Form1 PDF 標籤 ${lab})`);
      }
    }
    photosByTree[tid] = entry;
  }

  const f123Issues = [];
  const crossIssues = [];
  let modeNote;
  if (hasF123) {
    modeNote = "已偵測到 F1/F2/F3 標籤（資料夾檔名及／或 Form1 PDF），按三張規則檢查。";
    for (const tid of [...activeIds].sort()) {
      const entry = photosByTree[tid] || { F1: [], F2: [], F3: [] };
      const missing = ["F1", "F2", "F3"].filter((lab) => !(entry[lab] && entry[lab].length));
      if (missing.length) {
        f123Issues.push({
          tree_no: tid, photo_status: "缺 " + missing.join(", "),
          inventory: "已巡查", note: "每棵已巡查樹木應有 F1、F2、F3 三張相片",
        });
      }
    }
  } else {
    modeNote =
      "未發現以 F1/F2/F3 標示的相片（資料夾檔名或 Form1 PDF）。" +
      "無法按「每棵三張 F1/F2/F3」原規則檢查；改以 Form1 Tree Overview／其他相片有無作為交叉核對。";
    f123Issues.push({
      tree_no: "—",
      photo_status: "無法按標籤檢查 F1/F2/F3",
      inventory: `Overview ${overviewIds.size} / 資料夾相片樹 ${Object.keys(folderMap).length}`,
      note: modeNote,
    });
  }

  for (const tid of [...allPhotoTrees].sort()) {
    const entry = photosByTree[tid] || {};
    const hasAny = Boolean(
      (entry.F1 && entry.F1.length) || (entry.F2 && entry.F2.length) ||
      (entry.F3 && entry.F3.length) || (entry.other && entry.other.length) || entry.overview
    );
    if (hasAny && removedIds.has(tid)) {
      crossIssues.push({
        tree_no: tid, photo_status: "有相片", inventory: "Removed",
        note: "有相片但 inventory 填 Removed",
      });
    }
  }

  for (const tid of [...activeIds].sort()) {
    const entry = photosByTree[tid] || {};
    const hasAny = Boolean(
      (entry.F1 && entry.F1.length) || (entry.F2 && entry.F2.length) ||
      (entry.F3 && entry.F3.length) || (entry.other && entry.other.length) || entry.overview
    );
    if (!hasAny && (overviewIds.size || Object.keys(folderMap).length || Object.keys(f123Pdf).length)) {
      crossIssues.push({
        tree_no: tid, photo_status: "無相片", inventory: "已巡查",
        note: "inventory 有已巡查資料但沒有相片／Overview",
      });
    }
  }

  return {
    mode_note: modeNote,
    has_f123_labels: hasF123,
    overview_count: overviewIds.size,
    folder_tree_count: Object.keys(folderMap).length,
    f123_issues: f123Issues,
    cross_issues: crossIssues,
    photos_by_tree_count: Object.keys(photosByTree).length,
    active_with_overview: [...activeIds].filter((id) => overviewIds.has(id)).length,
  };
}
