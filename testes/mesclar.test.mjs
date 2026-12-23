import test from 'node:test';
import assert from 'node:assert/strict';
import { mesclar, igual } from '../js/mesclar.js';

test('cada um mudou uma parte do mês: ficam as duas', () => {
  const base = { dias: { '01': { pg: { din: 10 } } }, despesas: [{ id: 'a', valor: 1 }], folha: { x: { salMes: 100 } } };
  const meu = { ...base, dias: { '01': { pg: { din: 10 } }, '02': { pg: { din: 20 } } } };
  const deles = { ...base, despesas: [{ id: 'a', valor: 1 }, { id: 'b', valor: 2 }], folha: { x: { salMes: 120 } } };
  assert.deepEqual(mesclar(base, meu, deles), { dias: meu.dias, despesas: deles.despesas, folha: deles.folha });
});
test('listas com id: junta incluídas, respeita excluídas e alteradas', () => {
  const base = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }];
  assert.deepEqual(mesclar(base, [{ id: 'a', v: 9 }, { id: 'c', v: 1 }, { id: 'meu', v: 5 }], [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 3 }, { id: 'deles', v: 7 }]),
    [{ id: 'a', v: 9 }, { id: 'c', v: 3 }, { id: 'deles', v: 7 }, { id: 'meu', v: 5 }]);
  assert.deepEqual(mesclar(base, base, [{ id: 'a', v: 1 }]), [{ id: 'a', v: 1 }]);
  assert.deepEqual(mesclar(base, [...base, { id: 'z', v: 1 }], [{ id: 'a', v: 1 }]), [{ id: 'a', v: 1 }, { id: 'z', v: 1 }]);
});
test('mudança do mesmo campo: vale a minha; sem mudança minha, vale a gravada', () => {
  assert.deepEqual(mesclar({ v: 1 }, { v: 2 }, { v: 3 }), { v: 2 });
  assert.deepEqual(mesclar({ v: 1 }, { v: 1 }, { v: 3 }), { v: 3 });
  assert.deepEqual(mesclar({ v: 1, w: 1 }, { w: 1 }, { v: 1, w: 2 }), { w: 2 });
  assert.ok(igual({ a: 1, b: undefined }, { a: 1 }));
});
