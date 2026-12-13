import { normSpace } from "./util.js";

function normSci(s) {
  s = normSpace(s).toLowerCase();
  s = s.replace(/\s*\(syn\.[^)]*\)/gi, "");
  return s.trim();
}

function normChi(s) {
  s = normSpace(s);
  return s.replace(/（/g, "(").replace(/）/g, ")");
}

export class SpeciesReference {
  constructor(raw) {
    this.bySci = new Map();
    this.chiToSci = new Map();
    for (const row of raw) {
      const key = row.key;
      this.bySci.set(key, row);
      for (const chi of row.chinese || []) {
        const ck = normChi(chi);
        if (!this.chiToSci.has(ck)) this.chiToSci.set(ck, new Set());
        this.chiToSci.get(ck).add(key);
      }
      for (const alias of row.aliases_sci || []) {
        const ak = normSci(alias);
        if (!this.bySci.has(ak)) this.bySci.set(ak, row);
      }
    }
  }

  splitSpeciesField(value) {
    value = normSpace(value);
    if (value.includes("/")) {
      const i = value.indexOf("/");
      return [value.slice(0, i).trim(), value.slice(i + 1).trim()];
    }
    if (value.includes("／")) {
      const i = value.indexOf("／");
      return [value.slice(0, i).trim(), value.slice(i + 1).trim()];
    }
    return [value, ""];
  }

  checkPair(speciesField) {
    const [sci, chi] = this.splitSpeciesField(speciesField);
    if (!sci || !chi) {
      return { species: speciesField, sci, chi, status: "未能核實", note: "缺少學名或中文名" };
    }
    let key = normSci(sci);
    let entry = this.bySci.get(key);
    if (!entry) {
      const parts = key.split(/\s+/);
      if (parts.length >= 2) {
        const key2 = parts.slice(0, 2).join(" ");
        entry = this.bySci.get(key2);
        if (entry) key = key2;
      }
    }

    const chiN = normChi(chi);
    const chiVariants = new Set([chiN]);
    const main = chiN.replace(/\([^)]*\)/g, "").trim();
    if (main) chiVariants.add(main);
    for (const al of chiN.match(/\(([^)]*)\)/g) || []) {
      const inner = al.slice(1, -1);
      for (const a of inner.split(/[,，]/)) {
        const t = a.trim();
        if (t) chiVariants.add(t);
      }
    }

    if (!entry) {
      const mapped = new Set();
      for (const cv of chiVariants) {
        for (const k of this.chiToSci.get(cv) || []) mapped.add(k);
      }
      if (mapped.size) {
        return {
          species: speciesField, sci, chi, status: "不符",
          note: "中文名對應其他學名：" + [...mapped].sort().join(", "),
        };
      }
      return { species: speciesField, sci, chi, status: "未能核實", note: "參考清單未收錄此學名" };
    }

    const refChi = new Set((entry.chinese || []).map(normChi));
    const expanded = new Set(refChi);
    for (const c of [...refChi]) {
      expanded.add(c.replace(/\([^)]*\)/g, "").trim());
      for (const al of c.match(/\(([^)]*)\)/g) || []) {
        const inner = al.slice(1, -1);
        for (const a of inner.split(/[,，]/)) {
          const t = a.trim();
          if (t) expanded.add(t);
        }
      }
    }

    for (const cv of chiVariants) {
      if (expanded.has(cv)) {
        return { species: speciesField, sci, chi, status: "OK", note: "對應參考名之一" };
      }
    }
    return {
      species: speciesField, sci, chi, status: "不符",
      note: "參考中文名為：" + [...(entry.chinese || [])].sort().slice(0, 8).join("、"),
    };
  }
}
