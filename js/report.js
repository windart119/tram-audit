import { formatHKNow } from "./util.js";

function sheetFromAoA(name, aoa) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // rough column widths
  const cols = [];
  for (const row of aoa) {
    row.forEach((cell, i) => {
      const len = cell == null ? 0 : Math.min(60, String(cell).length);
      cols[i] = Math.max(cols[i] || 12, len + 2);
    });
  }
  ws["!cols"] = cols.map((w) => ({ wch: w }));
  return ws;
}

function baseName(p) {
  const parts = String(p || "").split(/[/\\]/);
  return parts[parts.length - 1] || p;
}

/** Build SheetJS workbook from audit result. */
export function buildReportWorkbook(result) {
  const inv = result.inventory;
  const invAudit = result.inventory_audit;
  const photo = result.photo_audit;
  const form1 = result.form1;
  const form1Cmp = result.form1_compare || [];
  const form2Audit = result.form2_audit || {};
  const skipped = result.skipped || [];

  const wb = XLSX.utils.book_new();
  const now = formatHKNow();
  const estate = inv.estate || "";
  const contract = inv.contract || "";

  const summary = [
    ["TRAM Audit 審核報告"],
    [],
    ["審核日期（Asia/Hong_Kong）", now],
    ["Estate / Contract", `${estate} / ${contract}`.replace(/^ \/ | \/$/g, "").replace(/^\/ | \/$/g, "")],
    [
      "Inventory",
      `${inv.counts.total} 列（active ${inv.counts.active}；Removed ${inv.counts.removed}；其他未巡查 ${inv.counts.not_inspected}）`,
    ],
    ["Form 1 PDF", (form1 && form1.file_name) || "（未提供）"],
    [
      "Form 2 PDF",
      (result.form2_files || []).map(baseName).join("；") || "（未提供）",
    ],
    ["相片資料夾", result.photo_folder || "（未提供／只用 Form1）"],
    [],
    ["主要假設"],
    [invAudit.assumption || ""],
    ["Removed 樹木不要求 triage／status／相片。"],
    ["DBH 用 Aggregated DBH；若為 0/空白則參考 DBH1–5 最大值並註明。"],
    [photo.mode_note || ""],
    [],
    ["檢查總表"],
    ["部分", "檢查項", "檢查數量", "問題數", "備註"],
  ];

  const summaryRows = [
    ["1. Inventory", "中文名對應學名", invAudit.counts_checked.species_unique, invAudit.species_issues,
      "未知配對標為未能核實，不算錯誤問題數時以 status!=OK 計入問題欄"],
    ["1. Inventory", "大樹尺寸 ⇒ triage yellow/orange", invAudit.counts_checked.size_rule, invAudit.size_issues.length,
      "Height≥9 或 Agg DBH≥500（任一）"],
    ["1. Inventory", "triage yellow/orange ⇒ Large Tree status", invAudit.counts_checked.yo_status, invAudit.status_issues.length, ""],
    ["1. Inventory", "Form2 Attached 有編號 ⇒ Remedial Action=Form 2 Assessment", invAudit.counts_checked.form2_attached, invAudit.f2_ra_issues.length, ""],
    ["1. Inventory", "Yellow 且非 Form2 ⇒ Others + Reinspection within 12 months", invAudit.counts_checked.yellow_non_f2, invAudit.yellow_re_issues.length, ""],
    ["1. Inventory", "有 Remedial Action ⇒ Anticipated Completion Date", invAudit.counts_checked.with_remedial, invAudit.date_issues.length, ""],
    ["2. Photo", "每樹木編號應有 F1/F2/F3 三張", inv.counts.active,
      (!photo.has_f123_labels ? "無法按標籤檢查" : photo.f123_issues.filter((x) => x.tree_no !== "—").length),
      photo.mode_note || ""],
    ["2. Photo", "相片 vs inventory（removed / 有資料無相）", inv.counts.total, (photo.cross_issues || []).length,
      `Overview ${photo.overview_count || 0}；資料夾樹 ${photo.folder_tree_count || 0}`],
    ["3. Form1", "Executive Summary / 樹種分布對照", form1Cmp.length,
      form1Cmp.filter((r) => r.match === "否").length,
      !form1 ? "未提供 Form1 則跳過" : ""],
    ["4. Form2", "與 inventory 對照及風險欄位檢查", form2Audit.parsed_count || 0,
      (form2Audit.issues || []).length,
      !(result.form2_files || []).length ? "未提供 Form2 則跳過" : ""],
  ];
  for (const row of summaryRows) summary.push(row);
  if (skipped.length) {
    summary.push([]);
    summary.push(["已跳過／未能完成的檢查"]);
    for (const s of skipped) summary.push([s]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("0_摘要", summary), "0_摘要");

  const s1a = [["species", "sci", "chi", "status", "note", "trees", "example_trees"]];
  for (const r of invAudit.species_rows) {
    s1a.push([r.species, r.sci, r.chi, r.status, r.note, r.trees, (r.example_trees || []).join(", ")]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1a_樹種中英對照", s1a), "1a_樹種中英對照");

  const s1b = [["Tree No", "Height (m)", "Aggregated DBH (mm)", "Max DBH1-5 (mm)", "Triage Colour", "Tree Status", "Remedial Action", "說明"]];
  for (const r of invAudit.size_issues) {
    s1b.push([r.tree_no, r.height, r.agg_dbh, r.max_dbh, r.triage, r.status, r.remedial, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1b_大樹分流問題", s1b), "1b_大樹分流問題");

  const s1c = [["Tree No", "Triage Colour", "Tree Status", "Height (m)", "Aggregated DBH (mm)", "說明"]];
  for (const r of invAudit.status_issues) {
    s1c.push([r.tree_no, r.triage, r.status, r.height, r.agg_dbh, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1c_YellowOrange_Status", s1c), "1c_YellowOrange_Status");

  const s1d = [["Tree No", "Form2 Attached", "Remedial Action", "說明"]];
  for (const r of invAudit.f2_ra_issues) {
    s1d.push([r.tree_no, r.form2_attached, r.remedial, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1d_Form2_Remedial", s1d), "1d_Form2_Remedial");

  const s1e = [["Tree No", "Triage Colour", "Remedial Action", "Remedial Action (Others)", "說明"]];
  for (const r of invAudit.yellow_re_issues) {
    s1e.push([r.tree_no, r.triage, r.remedial, r.remedial_others, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1e_Yellow_Reinspection", s1e), "1e_Yellow_Reinspection");

  const s1f = [["Tree No", "Remedial Action", "Anticipated Completion Date", "說明"]];
  for (const r of invAudit.date_issues) {
    s1f.push([r.tree_no, r.remedial, r.completion_date, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("1f_缺預計完成日期", s1f), "1f_缺預計完成日期");

  const s2 = [["Tree No", "相片情況", "Inventory", "說明"]];
  for (const r of [...(photo.f123_issues || []), ...(photo.cross_issues || [])]) {
    s2.push([r.tree_no, r.photo_status, r.inventory, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("2_相片交叉", s2), "2_相片交叉");

  const s2note = [
    ["項目", "內容"],
    ["檢查模式", photo.mode_note || ""],
    ["Form1 Overview 數量", photo.overview_count || 0],
    ["資料夾內有樹號的相片樹數", photo.folder_tree_count || 0],
    ["已巡查且有 Overview", photo.active_with_overview || 0],
  ];
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("2_相片說明", s2note), "2_相片說明");

  const s3 = [["項目", "Executive Summary", "Inventory (本Excel, 非Removed且無未巡查原因)", "是否一致", "說明"]];
  for (const r of form1Cmp) {
    s3.push([r.item, r.executive, r.inventory, r.match, r.note]);
  }
  if (!form1Cmp.length) s3.push(["（未提供 Form1 或未能解析）", "", "", "", ""]);
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("3_Form1對照", s3), "3_Form1對照");

  const s4a = [["PDF", "Tree No", "Form2 樹種", "Inventory 樹種", "Form2 Height", "Inv Height", "Form2 DBH", "Inv Agg DBH", "Form2 Triage", "Inv Triage", "Inv Form2 Attached", "對照結果"]];
  for (const r of form2Audit.inv_compare || []) {
    s4a.push([r.pdf, r.tree_no, r.f2_species, r.inv_species, r.f2_height, r.inv_height, r.f2_dbh, r.inv_dbh, r.f2_triage, r.inv_triage, r.inv_form2_attached, r.result]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("4a_Form2_Inventory對照", s4a), "4a_Form2_Inventory對照");

  const s4b = [["Tree No", "檢查項", "記錄值", "結果", "說明"]];
  for (const r of form2Audit.details || []) {
    s4b.push([r.tree_no, r.check, r.value, r.result, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("4b_Form2_檢查明細", s4b), "4b_Form2_檢查明細");

  const s4c = [["Tree No", "檢查項", "結果", "說明"]];
  for (const r of form2Audit.issues || []) {
    s4c.push([r.tree_no, r.check, r.result, r.note]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("4c_Form2_問題", s4c), "4c_Form2_問題");

  const s4d = [["Tree No", "PDF", "Inspection Officer", "Date and Time of Inspection", "Inspection Time Spent", "與上一張間隔"]];
  for (const r of form2Audit.officers || []) {
    s4d.push([r.tree_no, r.pdf, r.officer, r.datetime_str, r.time_spent, r.interval || "—"]);
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("4d_巡查人員時間", s4d), "4d_巡查人員時間");

  const s4e = [[
    "PDF", "Tree No", "Dept. / Agency 部門 / 機構", "Inspection Officer 巡查人員", "Post 職位",
    "Project / Contract No. 工程 / 合約編號", "File Ref. 檔案編號", "Date of Inspection 巡查日期",
    "Time of Inspection 巡查時間", "Last Inspection Date 上次巡查日期",
    "Inspection Time Spent 是次巡查所用時間", "Inspection Frequency 巡查週期",
  ]];
  const gi = result.form2_general_info || [];
  for (const r of gi) {
    s4e.push([
      r.pdf, r.tree_no, r.dept_agency, r.officer, r.post, r.contract_no, r.file_ref,
      r.date_inspection, r.time_inspection, r.last_inspection_date, r.time_spent, r.frequency,
    ]);
  }
  if (!gi.length) s4e.push(["（未提供 Form 2，或未能解析任何 Form 2）"]);
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("4e_Form2_General_Information", s4e), "4e_Form2_General_Information");

  const satt = [["類別", "Tree No", "Reason", "Other reason"]];
  for (const t of inv.not_inspected) {
    satt.push(["未巡查", t.tree_no, t.not_inspected, t.not_inspected_other]);
  }
  satt.push(["Removed 統計", `共 ${inv.counts.removed} 棵`, "Removed", "明細見原 inventory"]);
  XLSX.utils.book_append_sheet(wb, sheetFromAoA("附件_未巡查及Removed統計", satt), "附件_未巡查及Removed統計");

  return wb;
}

export function workbookToArrayBuffer(wb) {
  return XLSX.write(wb, { bookType: "xlsx", type: "array" });
}
