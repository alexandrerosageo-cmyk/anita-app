// Junta, no mesmo documento, o que duas pessoas mudaram ao mesmo tempo. Funções puras.
// base = como eu li; meu = como ficou comigo; deles = o que está gravado agora. Só o que eu mudei vai por cima do que está gravado.
const obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const comId = (l) => Array.isArray(l) && l.every((x) => obj(x) && x.id != null) && new Set(l.map((x) => x.id)).size === l.length;
export function igual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => igual(x, b[i]));
  if (!obj(a) || !obj(b)) return false;
  const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...ks].every((k) => igual(a[k], b[k]));
}
export function mesclar(base, meu, deles) {
  if (igual(meu, base)) return deles;
  if (igual(deles, base) || igual(deles, meu)) return meu;
  if (obj(meu) && obj(deles)) {
    const b = obj(base) ? base : {}, r = {};
    for (const k of new Set([...Object.keys(deles), ...Object.keys(meu)])) { const v = mesclar(b[k], meu[k], deles[k]); if (v !== undefined) r[k] = v; }
    return r;
  }
  if (comId(meu) && comId(deles) && (base === undefined || comId(base))) {
    const de = (l) => new Map((l || []).map((x) => [x.id, x])), b = de(base), m = de(meu), d = de(deles), r = [];
    for (const x of deles) { const v = mesclar(b.get(x.id), m.get(x.id), x); if (v !== undefined) r.push(v); }
    for (const x of meu) if (!d.has(x.id)) { const v = mesclar(b.get(x.id), x, undefined); if (v !== undefined) r.push(v); }
    return r;
  }
  return meu;
}
