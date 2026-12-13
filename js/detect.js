/** Detect inventory / Form1 / Form2 / photos from a list of File-like objects with webkitRelativePath or name. */

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp", ".webp"]);

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

function baseName(path) {
  const parts = String(path).split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

function relParts(path) {
  return String(path).split(/[/\\]/).filter(Boolean);
}

/**
 * @param {Array<{name:string, path?:string, size?:number, file?:File}>} files
 */
export function detectInputs(files) {
  const result = {
    folder: "", inventory: null, form1: null, form2: [], photo_folder: null, notes: [],
    inventoryFile: null, form1File: null, form2Files: [], photoFiles: [],
  };
  if (!files || !files.length) {
    result.notes.push("未選擇檔案");
    return result;
  }

  const xlsx = [];
  const pdfs = [];
  const images = [];
  for (const f of files) {
    const name = f.name || baseName(f.path || "");
    const path = f.path || f.webkitRelativePath || name;
    if (name.startsWith("~$")) continue;
    const suf = extOf(name);
    const entry = { ...f, name, path, size: f.size || (f.file && f.file.size) || 0 };
    if (suf === ".xlsx" || suf === ".xlsm") xlsx.push(entry);
    else if (suf === ".pdf") pdfs.push(entry);
    else if (IMAGE_EXTS.has(suf)) images.push(entry);
  }

  let invCandidates = xlsx.filter((p) =>
    /export_report|inventory|tree.?inventory|formoneexcel|form.?1.?excel/i.test(p.name)
  );
  if (!invCandidates.length) invCandidates = [...xlsx];
  if (invCandidates.length) {
    invCandidates.sort((a, b) => {
      const da = relParts(a.path).length - relParts(b.path).length;
      if (da) return da;
      return a.name.localeCompare(b.name);
    });
    result.inventory = invCandidates[0].path;
    result.inventoryFile = invCandidates[0];
    if (invCandidates.length > 1) {
      result.notes.push("偵測到多個 Excel，已選：" + invCandidates[0].name);
    }
  }

  const form1 = [];
  const form2 = [];
  for (const p of pdfs) {
    const name = p.name;
    if (/(?:^|[_\-])F1[_\-]|Form\s*1|form1|F1_/i.test(name) && !/F2|Form\s*2/i.test(name)) {
      form1.push(p);
    } else if (/(?:^|[_\-])F2[_\-]|Form\s*2|form2|F2_/i.test(name)) {
      form2.push(p);
    } else if (/-T\d{3,5}/i.test(name)) {
      form2.push(p);
    }
  }
  if (!form1.length) {
    const others = pdfs.filter((p) => !form2.includes(p));
    others.sort((a, b) => (b.size || 0) - (a.size || 0));
    for (const p of others) {
      if (!/-T\d{3,5}/i.test(p.name)) {
        form1.push(p);
        break;
      }
    }
  }
  if (form1.length) {
    form1.sort((a, b) => {
      const da = relParts(a.path).length - relParts(b.path).length;
      if (da) return da;
      return (b.size || 0) - (a.size || 0);
    });
    result.form1 = form1[0].path;
    result.form1File = form1[0];
  }
  form2.sort((a, b) => a.name.localeCompare(b.name));
  result.form2 = form2.map((p) => p.path);
  result.form2Files = form2;

  // photo folder: group images by parent dir
  const byDir = new Map();
  for (const img of images) {
    const parts = relParts(img.path);
    const dir = parts.length > 1 ? parts.slice(0, -1).join("/") : "(根目錄)";
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir).push(img);
  }
  let best = null;
  let bestCount = 0;
  for (const [dir, list] of byDir) {
    const depth = dir === "(根目錄)" ? 0 : relParts(dir).length;
    if (depth > 3) continue;
    if (list.length > bestCount) {
      bestCount = list.length;
      best = dir;
    }
  }
  if (best && bestCount > 0) {
    result.photo_folder = best;
    result.photoFiles = byDir.get(best);
    result.notes.push(
      "相片資料夾：" + (best === "(根目錄)" ? "(提交根目錄)" : best) + `（約 ${bestCount} 張）`
    );
  } else {
    result.notes.push("未在資料夾內找到獨立相片檔；將嘗試用 Form1 PDF 的 Overview／標籤。");
  }

  return result;
}
