import { SpeciesReference } from "./species.js";
import { loadInventoryFromWorkbook, auditInventory } from "./inventory.js";
import { parseForm1FromText, compareForm1ToInventory } from "./form1.js";
import { parseForm2FromText, auditForm2List, form2GeneralInfoRows } from "./form2.js";
import { auditPhotos } from "./photos.js";
import { detectInputs } from "./detect.js";
import { buildReportWorkbook, workbookToArrayBuffer } from "./report.js";

export { detectInputs, buildReportWorkbook, workbookToArrayBuffer };

/**
 * Run full audit from already-parsed pieces.
 * @param {object} opts
 * @param {object} opts.inventoryWorkbook - SheetJS workbook
 * @param {string} opts.inventoryName
 * @param {string|null} opts.form1Text
 * @param {string|null} opts.form1Name
 * @param {Array<{text:string,name:string}>} opts.form2List
 * @param {Array} opts.photoFiles
 * @param {string} opts.photoFolderLabel
 * @param {object} opts.speciesData - raw JSON array
 * @param {function} [opts.progress]
 */
export async function runAudit(opts) {
  const say = (m) => { if (opts.progress) opts.progress(m); };
  const skipped = [];

  if (!opts.inventoryWorkbook) throw new Error("未指定／偵測不到 inventory Excel（Tree Inventory Record）。");

  say(`載入 inventory：${opts.inventoryName || "inventory.xlsx"}`);
  const inv = loadInventoryFromWorkbook(opts.inventoryWorkbook, opts.inventoryName || "inventory.xlsx");
  say(`Inventory 共 ${inv.counts.total} 列（已巡查 ${inv.counts.active}，Removed ${inv.counts.removed}，其他未巡查 ${inv.counts.not_inspected}）`);

  say("檢查樹種中英對照及 inventory 規則…");
  const speciesRef = new SpeciesReference(opts.speciesData);
  const invAudit = auditInventory(inv, speciesRef);

  let form1Data = null;
  let form1Compare = [];
  if (opts.form1Text) {
    say(`解析 Form 1：${opts.form1Name || "Form1.pdf"}`);
    try {
      form1Data = parseForm1FromText(opts.form1Text, opts.form1Name || "Form1.pdf");
      form1Compare = compareForm1ToInventory(form1Data, inv, invAudit);
    } catch (e) {
      skipped.push(`Form 1 解析失敗：${e.message || e}`);
      form1Data = null;
    }
  } else {
    skipped.push("未提供 Form 1 PDF，已跳過 Form1／Executive Summary 對照，以及 Form1 內嵌相片檢查。");
  }

  say("檢查相片紀錄…");
  const photoAudit = auditPhotos(inv, opts.photoFiles || [], form1Data);

  const form2Parsed = [];
  const form2Files = [];
  if (opts.form2List && opts.form2List.length) {
    for (let i = 0; i < opts.form2List.length; i++) {
      const item = opts.form2List[i];
      say(`解析 Form 2（${i + 1}/${opts.form2List.length}）：${item.name}`);
      try {
        form2Parsed.push(parseForm2FromText(item.text, item.name));
        form2Files.push(item.name);
      } catch (e) {
        skipped.push(`Form 2 無法解析 ${item.name}：${e.message || e}`);
      }
    }
  } else {
    skipped.push("未提供 Form 2 PDF，已跳過 Form2 各項檢查及巡查人員時間表。");
  }

  say("核對 Form 2 規則…");
  const form2Audit = form2Parsed.length
    ? auditForm2List(form2Parsed, inv)
    : { inv_compare: [], details: [], issues: [], officers: [], parsed_count: 0 };

  const attachedN = invAudit.counts_checked.form2_attached;
  if (attachedN && form2Parsed.length < attachedN) {
    skipped.push(
      `Inventory 顯示 Form2 Attached ${attachedN} 份，本次只提供／成功解析 ${form2Parsed.length} 份 Form 2 PDF。`
    );
  }

  const result = {
    inventory: inv,
    inventory_audit: invAudit,
    form1: form1Data,
    form1_compare: form1Compare,
    form2_files: form2Files,
    form2_audit: form2Audit,
    form2_general_info: form2GeneralInfoRows(form2Parsed),
    photo_folder: opts.photoFolderLabel || "",
    photo_audit: photoAudit,
    skipped,
  };

  say("完成");
  return result;
}

export function guiSummaryText(result) {
  const inv = result.inventory;
  const a = result.inventory_audit;
  const p = result.photo_audit;
  const f2 = result.form2_audit;
  const lines = [
    `Inventory：${inv.counts.total} 列（已巡查 ${inv.counts.active}／Removed ${inv.counts.removed}／未巡查 ${inv.counts.not_inspected}）`,
    `樹種對照問題：${a.species_issues}（獨特樹種 ${a.counts_checked.species_unique}）`,
    `大樹分流問題：${a.size_issues.length}`,
    `Yellow/Orange Status 問題：${a.status_issues.length}`,
    `Form2 Remedial 問題：${a.f2_ra_issues.length}`,
    `Yellow Reinspection 問題：${a.yellow_re_issues.length}`,
    `缺預計完成日期：${a.date_issues.length}`,
    `相片：${p.has_f123_labels ? "有 F1/F2/F3 標籤" : "無 F1/F2/F3 標籤（改 Overview／交叉）"}；交叉問題 ${(p.cross_issues || []).length}`,
    `Form1 對照不符：${(result.form1_compare || []).filter((r) => r.match === "否").length}`,
    `Form2 已解析：${f2.parsed_count || 0}；問題／需留意：${(f2.issues || []).length}`,
  ];
  if (result.skipped && result.skipped.length) {
    lines.push("跳過／限制：");
    for (const s of result.skipped) lines.push("  - " + s);
  }
  return lines.join("\n");
}
