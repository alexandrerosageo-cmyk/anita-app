import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/calc.js';
import { definirReais } from '../js/reais.js';

const cfg = { impostoPct: 6, faixasDia: [], faixasMes: [], sabadoMin: 2, sabadoPct: 0, vigencia: '9999-12-31' };
const mes = () => ({ semAuto: true, dias: { '05': { pg: { pix: 10000 } } }, despesas: [
  { id: 'a', cat: 'folha', desc: 'Salários', valor: 4000 }, { id: 'b', cat: 'folha', desc: 'Férias', valor: 1000 },
  { id: 'c', cat: 'aluguel', desc: 'Aluguel/IPTU/Água', valor: 5000 }, { id: 'd', cat: 'vt', desc: 'VT', valor: 900 },
] });
const conta = (mk, M) => C.resultadoMes(C.apuraMes(mk, M, cfg, []), M, cfg, []);
const real = (id, valor, extra = {}) => ({ [id]: { itens: [{ id: 'x' + id, desc: id, valor, situacao: 'paga' }], ...extra } });

test('sem valor real, nada muda', () => {
  definirReais([]);
  assert.equal(conta('2025-06', mes()).total, 10900);
});

test('valor real entra no lugar da estimativa; férias e VT ficam; o lançamento antigo não muda', () => {
  definirReais([{ id: '2025-06', rubricas: { ...real('salarios', 4200.5), ...real('aluguel', 5600.4), ...real('encargos', 300.25) } }]);
  const M = mes(), antes = JSON.stringify(M), r = conta('2025-06', M);
  assert.equal(r.total, C.r2(4200.5 + 5600.4 + 300.25 + 1000 + 900));
  assert.deepEqual(r.trocadas.map((t) => t.id), ['a', 'c']);
  assert.equal(JSON.stringify(M), antes);
  assert.equal(conta('2025-07', mes()).total, 10900); // outro mês não é afetado
});

test('voltar à estimativa e conta cancelada', () => {
  definirReais([{ id: '2025-06', rubricas: real('aluguel', 5600.4, { usar: false }) }]);
  assert.equal(conta('2025-06', mes()).total, 10900);
  definirReais([{ id: '2025-06', rubricas: { aluguel: { itens: [{ id: 'x', valor: 5600.4, situacao: 'cancelada' }] } } }]);
  assert.equal(conta('2025-06', mes()).total, 10900);
});

test('mês com folha automática: o salário e o imposto calculados saem; de dez/2026 em diante a guia lançada vale', () => {
  const M = { dias: { '05': { pg: { pix: 10000 } } }, despesas: [] };
  definirReais([]);
  assert.equal(conta('2026-12', M).total, 600);
  assert.equal(conta('2026-12', { ...M, despesas: [{ id: 'g', cat: 'impostos', desc: 'Simples', valor: 750 }] }).total, 750);
  definirReais([{ id: '2026-11', rubricas: { ...real('salarios', 6000.55), ...real('impostos', 700) } }]);
  const r = conta('2026-11', M);
  assert.equal(r.total, 6700.55);
  assert.ok(!r.auto.some((a) => a.desc === 'Salários' || a.desc.startsWith('Impostos')));
});
