/** Shared helpers (ported from Python tram_audit). */
export function normSpace(s) {
  s = String(s ?? "");
  try { s = s.normalize("NFKC"); } catch (_) {}
  s = s.replace(/×/g, "x").replace(/\u00d7/g, "x");
  return s.replace(/\s+/g, " ").trim();
}

export function blank(v) {
  if (v == null) return true;
  if (typeof v === "string" && normSpace(v) === "") return true;
  return false;
}

export function toNum(v) {
  if (v == null || (typeof v === "string" && !normSpace(v))) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toStr(v) {
  if (v == null) return "";
  if (v instanceof Date) {
    const d = v.getDate().toString().padStart(2, "0");
    const m = (v.getMonth() + 1).toString().padStart(2, "0");
    const y = v.getFullYear();
    return `${d}/${m}/${y}`;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    // Excel serial date? leave as number string unless caller handles
    return normSpace(String(v));
  }
  return normSpace(String(v));
}

export function excelSerialToDate(n) {
  // Excel serial date (1900 system) → JS Date (UTC noon to avoid TZ edge)
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const ms = Date.UTC(1899, 11, 30) + Math.round(n * 86400000);
  return new Date(ms);
}

export function formatHKNow() {
  const now = new Date();
  // format as Asia/Hong_Kong (UTC+8, no DST)
  const hk = new Date(now.getTime() + 8 * 3600000);
  const y = hk.getUTCFullYear();
  const m = String(hk.getUTCMonth() + 1).padStart(2, "0");
  const d = String(hk.getUTCDate()).padStart(2, "0");
  const hh = String(hk.getUTCHours()).padStart(2, "0");
  const mm = String(hk.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}（Asia/Hong_Kong）`;
}

export function sciName(speciesField) {
  const s = normSpace(speciesField);
  if (s.includes("/")) return s.split("/", 1)[0].trim();
  if (s.includes("／")) return s.split("／", 1)[0].trim();
  return s;
}

export const TREE_ID_RE = /\b([A-Z]{1,4}-T\d{3,5})\b/gi;
export const TREE_ID_RE_G = /([A-Z]{1,4}-T\d{3,5})/gi;

export function findAllTreeIds(text) {
  const out = [];
  const re = /\b([A-Z]{1,4}-T\d{3,5})\b/gi;
  let m;
  while ((m = re.exec(text))) out.push(m[1].toUpperCase());
  return out;
}

export function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
