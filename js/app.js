import { detectInputs, runAudit, guiSummaryText, buildReportWorkbook, workbookToArrayBuffer } from "./audit.js";
import { extractPdfTextLayout } from "./pdfextract.js";

const $ = (id) => document.getElementById(id);

const state = {
  folderFiles: [],
  inventoryFile: null,
  form1File: null,
  form2Files: [],
  photoFiles: [],
  photoFolderLabel: "",
  speciesData: null,
  pdfjsLib: null,
};

function setStatus(msg) { $("status").textContent = msg; }
function setSummary(text) { $("summary").textContent = text; }

function fileFromHandle(file, path) {
  return { name: file.name, path: path || file.name, size: file.size, file };
}

async function readAllFromDirectory(dirHandle, prefix = "") {
  const out = [];
  for await (const [name, handle] of dirHandle.entries()) {
    const path = prefix ? prefix + "/" + name : name;
    if (handle.kind === "file") {
      out.push(fileFromHandle(await handle.getFile(), path));
    } else if (handle.kind === "directory") {
      out.push(...(await readAllFromDirectory(handle, path)));
    }
  }
  return out;
}

function refreshLists() {
  $("invName").textContent = state.inventoryFile ? state.inventoryFile.name : "（未選）";
  $("form1Name").textContent = state.form1File ? state.form1File.name : "（未選）";
  $("photosName").textContent = state.photoFiles.length
    ? ((state.photoFolderLabel || "相片") + "（" + state.photoFiles.length + " 張）")
    : "（未選／可選）";
  const ul = $("form2List");
  ul.innerHTML = "";
  if (!state.form2Files.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "（未選）";
    ul.appendChild(li);
  } else {
    for (const f of state.form2Files) {
      const li = document.createElement("li");
      li.textContent = f.name;
      ul.appendChild(li);
    }
  }
}

function applyDetection(files) {
  const det = detectInputs(files);
  if (det.inventoryFile) state.inventoryFile = det.inventoryFile;
  if (det.form1File) state.form1File = det.form1File;
  if (det.form2Files && det.form2Files.length) state.form2Files = det.form2Files;
  if (det.photoFiles && det.photoFiles.length) {
    state.photoFiles = det.photoFiles;
    state.photoFolderLabel = det.photo_folder || "";
  }
  setStatus((det.notes || []).join("；") || "已自動偵測檔案");
  refreshLists();
}

async function loadDeps() {
  if (!state.speciesData) {
    const res = await fetch("data/species_reference.json");
    if (!res.ok) throw new Error("無法載入樹種對照表 data/species_reference.json");
    state.speciesData = await res.json();
  }
  if (!state.pdfjsLib) {
    state.pdfjsLib = await import("../vendor/pdfjs/pdf.min.mjs");
    state.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  }
}

$("btnFolder").addEventListener("click", async () => {
  try {
    if (window.showDirectoryPicker) {
      const dir = await window.showDirectoryPicker();
      setStatus("讀取資料夾中…");
      const files = await readAllFromDirectory(dir);
      state.folderFiles = files;
      applyDetection(files);
    } else {
      $("folderInput").click();
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
    setStatus("無法開啟資料夾：" + (e.message || e));
  }
});

$("folderInput").addEventListener("change", () => {
  const list = [...($("folderInput").files || [])].map((f) =>
    fileFromHandle(f, f.webkitRelativePath || f.name)
  );
  state.folderFiles = list;
  applyDetection(list);
  $("folderInput").value = "";
});

$("btnInv").addEventListener("click", () => $("invInput").click());
$("invInput").addEventListener("change", () => {
  const f = $("invInput").files && $("invInput").files[0];
  if (f) {
    state.inventoryFile = fileFromHandle(f);
    refreshLists();
    setStatus("已選 Inventory：" + f.name);
  }
  $("invInput").value = "";
});

$("btnForm1").addEventListener("click", () => $("form1Input").click());
$("form1Input").addEventListener("change", () => {
  const f = $("form1Input").files && $("form1Input").files[0];
  if (f) {
    state.form1File = fileFromHandle(f);
    refreshLists();
    setStatus("已選 Form 1：" + f.name);
  }
  $("form1Input").value = "";
});

$("btnForm2").addEventListener("click", () => $("form2Input").click());
$("form2Input").addEventListener("change", () => {
  const files = [...($("form2Input").files || [])];
  for (const f of files) {
    if (!state.form2Files.some((x) => x.name === f.name && x.size === f.size)) {
      state.form2Files.push(fileFromHandle(f));
    }
  }
  state.form2Files.sort((a, b) => a.name.localeCompare(b.name));
  refreshLists();
  setStatus("已加入 Form 2：" + files.length + " 份（合共 " + state.form2Files.length + "）");
  $("form2Input").value = "";
});

$("btnClearForm2").addEventListener("click", () => {
  state.form2Files = [];
  refreshLists();
  setStatus("已清空 Form 2 清單");
});

$("btnPhotos").addEventListener("click", async () => {
  try {
    if (window.showDirectoryPicker) {
      const dir = await window.showDirectoryPicker();
      const files = await readAllFromDirectory(dir);
      const images = files.filter((f) => /\.(jpe?g|png|tif{1,2}|bmp|webp)$/i.test(f.name));
      state.photoFiles = images;
      state.photoFolderLabel = dir.name;
      refreshLists();
      setStatus("已選相片資料夾：" + dir.name + "（" + images.length + " 張）");
    } else {
      $("photosInput").click();
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
    setStatus("無法開啟相片資料夾：" + (e.message || e));
  }
});

$("photosInput").addEventListener("change", () => {
  const list = [...($("photosInput").files || [])].map((f) =>
    fileFromHandle(f, f.webkitRelativePath || f.name)
  );
  state.photoFiles = list;
  state.photoFolderLabel = (list[0] && list[0].path && list[0].path.includes("/"))
    ? list[0].path.split("/")[0]
    : "相片";
  refreshLists();
  setStatus("已選相片：" + list.length + " 張");
  $("photosInput").value = "";
});

async function readArrayBuffer(entry) {
  const file = entry.file || entry;
  return file.arrayBuffer();
}

$("btnRun").addEventListener("click", async () => {
  const btn = $("btnRun");
  btn.disabled = true;
  try {
    if (!state.inventoryFile) {
      alert("請先指定 Inventory Excel，或選擇含 Excel 的提交資料夾。");
      return;
    }
    setStatus("載入元件…");
    await loadDeps();

    setStatus("讀取 Inventory Excel…");
    const invBuf = await readArrayBuffer(state.inventoryFile);
    const invWb = XLSX.read(invBuf, { type: "array", cellDates: true });

    let form1Text = null;
    let form1Name = null;
    if (state.form1File) {
      setStatus("擷取 Form 1 PDF 文字…");
      form1Text = await extractPdfTextLayout(await readArrayBuffer(state.form1File), state.pdfjsLib);
      form1Name = state.form1File.name;
    }

    const form2List = [];
    for (let i = 0; i < state.form2Files.length; i++) {
      const f = state.form2Files[i];
      setStatus("擷取 Form 2 PDF（" + (i + 1) + "/" + state.form2Files.length + "）：" + f.name);
      form2List.push({
        name: f.name,
        text: await extractPdfTextLayout(await readArrayBuffer(f), state.pdfjsLib),
      });
    }

    const result = await runAudit({
      inventoryWorkbook: invWb,
      inventoryName: state.inventoryFile.name,
      form1Text,
      form1Name,
      form2List,
      photoFiles: state.photoFiles,
      photoFolderLabel: state.photoFolderLabel || "",
      speciesData: state.speciesData,
      progress: setStatus,
    });

    const summary = guiSummaryText(result);
    setSummary(summary);

    setStatus("產生 Excel 報告…");
    const wb = buildReportWorkbook(result);
    const out = workbookToArrayBuffer(wb);
    const blob = new Blob([out], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const fname = "TRAM_audit_report_" + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + "_" + pad(stamp.getHours()) + pad(stamp.getMinutes()) + ".xlsx";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);

    setStatus("完成。已下載：" + fname);
    setSummary(summary + "\n\n已下載：" + fname);
  } catch (e) {
    console.error(e);
    setStatus("失敗：" + (e.message || e));
    setSummary("錯誤：" + (e.message || e) + "\n\n" + (e.stack || ""));
    alert("審核失敗：" + (e.message || e));
  } finally {
    btn.disabled = false;
  }
});

refreshLists();
setStatus("請選擇提交資料夾，或分別指定 Excel／PDF。所有檔案只在瀏覽器內處理，不會上傳到伺服器。");
