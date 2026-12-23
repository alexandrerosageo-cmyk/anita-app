// Valores reais no lugar das estimativas (pro forma). Funções puras.
// Cada mês tem um documento em valoresReais/{AAAA-MM}: { rubricas: { aluguel: { usar, itens: [{ id, desc, data, valor, situacao }] } } }.
// O lançamento antigo do app nunca é alterado: quando há valor real, ele só deixa de somar. "usar: false" volta à estimativa.
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// cat: tipo da despesa no app · troca: qual lançamento do app o valor real substitui (sem troca = despesa que o app não tinha)
export const RUBRICAS = [
  { id: 'salarios', nome: 'Salários', cat: 'folha', troca: (d) => /^salario/.test(semAcento(d.desc)) },
  { id: 'aluguel', nome: 'Aluguel, IPTU e água', cat: 'aluguel', troca: (d) => d.cat === 'aluguel' || (!d.cat && /aluguel|iptu|\bagua\b/.test(semAcento(d.desc))) },
  { id: 'impostos', nome: 'Impostos (Simples)', cat: 'impostos', troca: (d) => d.cat === 'impostos' || (!d.cat && /^imposto/.test(semAcento(d.desc))) },
  { id: 'software', nome: 'Software', cat: 'software', troca: (d) => d.cat === 'software' || (!d.cat && /software/.test(semAcento(d.desc))) },
  { id: 'contador', nome: 'Contador', cat: 'contador', troca: (d) => d.cat === 'contador' || /^(contador|pontin)/.test(semAcento(d.desc)) },
  { id: 'encargos', nome: 'INSS e FGTS', cat: 'folha', troca: null },
  { id: 'tarifas', nome: 'Tarifas bancárias', cat: 'outros', troca: null },
];
export const rubrica = (id) => RUBRICAS.find((r) => r.id === id);

let REAIS = {};
export function definirReais(lista) { REAIS = Object.fromEntries((lista || []).map((d) => [d.id, d])); }
export const reaisDoMes = (mk) => REAIS[mk] || null;
export const listaReais = () => Object.values(REAIS);

const contam = (x) => (x.itens || []).filter((i) => i.situacao !== 'cancelada');
export const valorReal = (x) => r2(contam(x).reduce((a, i) => a + (Number(i.valor) || 0), 0));
export const aConferir = (x) => contam(x).some((i) => i.situacao === 'conferir');
const emUso = (x) => x && x.usar !== false && contam(x).length > 0;

// Recebe as listas do resultado do mês e devolve as que somam, com o valor real no lugar da estimativa.
// trocadas = lançamentos do app que deixaram de somar (continuam guardados).
export function aplicarReais(mk, { auto, manuais, legadas }) {
  const doc = reaisDoMes(mk), usadas = RUBRICAS.filter((r) => doc && emUso((doc.rubricas || {})[r.id]));
  if (!usadas.length) return { auto, manuais, legadas, trocadas: [], reais: [] };
  const trocadas = [];
  const fica = (d) => { const r = usadas.find((u) => u.troca && u.troca(d)); if (r) trocadas.push({ ...d, rubrica: r.id }); return !r; };
  const reais = usadas.map((r) => { const x = doc.rubricas[r.id]; return { desc: r.nome, cat: r.cat, valor: valorReal(x), real: true, rubrica: r.id, conferir: aConferir(x) }; });
  return { auto: auto.filter(fica), manuais: [...manuais.filter(fica), ...reais], legadas: legadas.filter(fica), trocadas, reais };
}
