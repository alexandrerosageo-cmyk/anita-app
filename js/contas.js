// Contas a pagar e a receber, extrato do banco e valores reais do mês.
// Coleções: contas/{id}, extrato/{AAAA-MM} (movs: { id: movimento }), valoresReais/{AAAA-MM} (ver reais.js).
// Quem só tem o perfil "Nota fiscal" com Contas a pagar (X.S.modoNF) não lê meses nem valoresReais: ele muda a conta, e o app do
// administrador leva a mudança para as despesas quando abre (sincronizar). Conta "sigilosa" (salário etc.) quem só tem Contas a pagar não vê.
// Recebe do app.js (ligar) as funções comuns de tela; não guarda dados fora de S.
import * as C from './calc.js?v=2.73.0';
import * as R from './reais.js?v=2.73.0';

let X; // { S, $app, esc, brl, num, fmtN, dataBR, hojeISO, somaMes, nomeMes, toast, moldura, mes, gravarMes, uid, nomeCat, telaDespesas, molduraNF }
export function ligar(ctx) { X = ctx; }

export const SITUACOES = { aberta: 'em aberto', conferir: 'pagamento a conferir', paga: 'paga', cancelada: 'cancelada' };
const mesAntes = (mk) => X.somaMes(mk, -1);
const soContas = () => !!X.S.modoNF;
const quemPaga = () => (soContas() || X.S.fin ? X.S.nfPerfil.nome || '' : null);
const SIGILO_PADRAO = ['folha', 'prolabore'];
export const abas = (ativa) => soContas() ? '' : `<div class="linha abas-desp">${[['despesas', 'Despesas'], ['contas', 'Contas a pagar'], ['extrato', 'Extrato do banco']].map(([k, t]) => `<a class="btn ${k === ativa ? 'sel' : ''}" href="#/${k}">${t}</a>`).join('')}</div>`;

export async function carregarReais(store) { R.definirReais(await store.list('valoresReais').catch(() => [])); }

// ---------- valores reais (cartão em Despesas) ----------
export function cartaoReais(mk, res) {
  const doc = R.reaisDoMes(mk), { esc, brl, S } = X;
  const rs = R.RUBRICAS.filter((r) => doc && (doc.rubricas || {})[r.id]);
  if (!rs.length) return '';
  return `<section class="card" id="valoresReais"><h3>Valores reais <small>no lugar das estimativas do app</small></h3>
    <table class="tab"><thead><tr><th>Rubrica</th><th class="r">Estimativa</th><th class="r">Real</th></tr></thead><tbody>
    ${rs.map((r) => {
    const x = doc.rubricas[r.id], usa = x.usar !== false;
    const antes = usa ? C.r2(res.trocadas.filter((t) => t.rubrica === r.id).reduce((a, t) => a + (Number(t.valor) || 0), 0)) : null;
    return `<tr><td><b>${esc(r.nome)}</b>${(x.itens || []).map((i) => `<small>${i.data ? X.dataBR(i.data).slice(0, 5) + ' · ' : ''}${esc(i.desc)} · ${brl(i.valor)}${i.situacao === 'conferir' ? ' · <span class="alerta">pagamento a conferir</span>' : i.situacao === 'cancelada' ? ' · cancelada' : ''}</small>`).join('')}${S.leitura ? '' : `<button class="btn link mini" data-act="realUsar" data-r="${r.id}">${usa ? 'voltar à estimativa' : 'usar o real'}</button>`}</td>
      <td class="r">${antes ? `<s>${brl(antes)}</s>` : '—'}</td><td class="r">${usa ? `<b>${brl(R.valorReal(x))}</b>` : `<s>${brl(R.valorReal(x))}</s>`}</td></tr>`;
  }).join('')}</tbody></table>
    <p class="mini">Vieram do Baquiano. O lançamento antigo continua guardado e volta a somar se você escolher a estimativa.</p></section>`;
}
async function gravarReais(mk, doc) { const { id, ...d } = doc; await X.S.store.set('valoresReais', mk, d); R.definirReais([...R.listaReais().filter((z) => z.id !== mk), { ...d, id: mk }]); }

// ---------- contas a pagar e a receber ----------
const rascunho = (tipo) => ({ tipo, nome: '', desc: '', cat: 'aluguel', venc: X.hojeISO(), valor: '', situacao: 'aberta', mes: '' });
const mesPadrao = (c) => (c.cat === 'impostos' ? mesAntes(c.venc.slice(0, 7)) : c.venc.slice(0, 7)); // o Simples pago num mês é do mês anterior
export async function telaContas() {
  const { S, esc, brl, dataBR } = X, hoje = X.hojeISO();
  S.contas = soContas() ? await S.store.contasLiberadas() : await S.store.list('contas');
  const tipo = soContas() ? 'pagar' : S.ctTipo || 'pagar', filtro = S.ctFiltro || 'aberta';
  const doTipo = S.contas.filter((c) => c.tipo === tipo);
  const n = (s) => doTipo.filter((c) => c.situacao === s).length;
  const lista = doTipo.filter((c) => c.situacao === filtro).sort((a, b) => (filtro === 'aberta' ? 1 : -1) * a.venc.localeCompare(b.venc));
  const abertas = doTipo.filter((c) => c.situacao === 'aberta'), soma = (l) => C.r2(l.reduce((a, c) => a + (Number(c.valor) || 0), 0));
  const ed = S.ctEd, bx = S.ctBaixa;
  const form = !ed ? '' : `<section class="card editor"><h3>${ed.id ? 'Editar conta' : tipo === 'pagar' ? 'Nova conta a pagar' : 'Nova conta a receber'}</h3>
    <form id="fConta"><label>${tipo === 'pagar' ? 'Para quem' : 'De quem'}<input name="nome" value="${esc(ed.nome)}" required></label>
      <label>Descrição (opcional)<input name="desc" value="${esc(ed.desc || '')}"></label>
      <div class="grade2"><label>Vencimento<input type="date" name="venc" value="${ed.venc}" required></label><label>Valor<input name="valor" inputmode="decimal" value="${X.fmtN(ed.valor)}" placeholder="R$" required></label></div>
      ${tipo === 'pagar' ? `<div class="grade2"><label>Tipo<select name="cat">${S.cfg.categorias.map((c) => `<option value="${c.id}" ${ed.cat === c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
        ${ed.id ? '' : '<label>Repetir por quantos meses<input name="meses" inputmode="numeric" value="1"></label>'}</div>` : ''}
      ${soContas() ? '' : `<label class="chk"><input type="checkbox" name="sigilosa" ${ed.sigilosa ? 'checked' : ''}> Reservada: só quem vê o financeiro completo (salário, férias, retirada)</label>`}
      <button class="btn grande">Salvar</button></form><button class="btn link" data-act="ctCancelar">Cancelar</button></section>`;
  const baixa = !bx ? '' : `<section class="card editor"><h3>${tipo === 'pagar' ? 'Pagar' : 'Receber'}: ${esc(bx.nome)}</h3>
    <form id="fBaixa"><div class="grade2"><label>Data<input type="date" name="data" value="${hoje}" required></label><label>Valor<input name="valor" inputmode="decimal" value="${X.fmtN(bx.valor)}" required></label></div>
      ${tipo === 'pagar' ? `<label>Despesa de qual mês<input type="month" name="mes" value="${mesPadrao(bx)}" required></label><p class="mini">Entra nas despesas desse mês, no lugar da estimativa do mesmo tipo, se houver.</p>` : '<p class="mini">Só marca como recebida. O dinheiro entra no caixa pelo lançamento do dia.</p>'}
      <button class="btn grande">Confirmar</button></form><button class="btn link" data-act="ctCancelar">Cancelar</button></section>`;
  const corpo = `${abas('contas')}
  ${soContas() ? '' : `<div class="linha">${[['pagar', 'A pagar'], ['receber', 'A receber']].map(([k, t]) => `<button class="btn ${tipo === k ? 'sel' : ''}" data-act="ctTipo" data-t="${k}">${t}</button>`).join('')}</div>`}
  <div class="kpis"><div class="kpi"><small>Vencidas</small><b class="neg">${brl(soma(abertas.filter((c) => c.venc < hoje)))}</b></div><div class="kpi"><small>A vencer</small><b>${brl(soma(abertas.filter((c) => c.venc >= hoje)))}</b></div></div>
  ${form || baixa || (S.leitura ? '' : '<div class="linha"><button class="btn grande" data-act="ctNova">+ Nova conta</button></div>')}
  <section class="card"><div class="linha">${Object.entries(SITUACOES).map(([k, t]) => `<button class="btn mini-f ${filtro === k ? 'sel' : ''}" data-act="ctFiltro" data-f="${k}">${t} (${n(k)})</button>`).join('')}</div>
    ${filtro === 'conferir' && lista.length ? '<p class="mini">Vieram do Baquiano com o valor do mês, mas sem confirmação de pagamento. O valor já está no resultado. <b>Foi paga</b> só tira a marca; <b>Não existiu</b> tira o valor.</p>' : ''}
    ${lista.length ? `<table class="tab"><tbody>${lista.map((c) => `<tr><td class="${c.situacao === 'aberta' && c.venc < hoje ? 'neg' : ''}">${dataBR(c.situacao === 'paga' && c.pagoEm ? c.pagoEm : c.venc)}</td>
      <td><b>${esc(c.nome)}</b><small>${esc([c.desc, c.tipo === 'pagar' ? X.nomeCat(c.cat) : '', c.sigilosa ? '🔒 reservada' : '', c.por ? 'por ' + c.por : ''].filter(Boolean).join(' · '))}</small>${S.leitura ? '' : botoes(c)}</td><td class="r">${brl(c.valor)}</td></tr>`).join('')}</tbody></table><p class="somaitens">Total: <b>${brl(soma(lista))}</b></p>` : '<p class="vazio">Nenhuma conta aqui.</p>'}
  </section>`;
  X.$app.innerHTML = soContas() ? X.molduraNF(corpo) : X.moldura(corpo, 'Contas a pagar e a receber');
  const cs = document.querySelector('#fConta [name=cat]'), sg = document.querySelector('#fConta [name=sigilosa]');
  if (cs && sg) cs.onchange = () => { sg.checked = SIGILO_PADRAO.includes(cs.value); };
  const fc = document.getElementById('fConta'); if (fc) fc.onsubmit = (ev) => { ev.preventDefault(); salvarConta(new FormData(fc)).catch(falhou); };
  const fb = document.getElementById('fBaixa'); if (fb) fb.onsubmit = (ev) => { ev.preventDefault(); fb.querySelector('button').disabled = true; baixar(new FormData(fb)).catch(falhou); };
}
const falhou = (e) => X.toast('Não consegui salvar: ' + e.message, true);
const bt = (act, c, t, perigo) => `<button class="btn link mini ${perigo ? 'perigo' : ''}" data-act="${act}" data-id="${c.id}">${t}</button>`;
function botoes(c) {
  if (c.situacao === 'aberta') return bt('ctBaixar', c, c.tipo === 'pagar' ? 'Pagar' : 'Receber') + bt('ctEditar', c, 'Editar') + bt('ctCancelada', c, 'Cancelar', true);
  if (c.situacao === 'conferir') return bt('ctFoiPaga', c, 'Foi paga') + bt('ctNaoExistiu', c, 'Não existiu', true);
  if (c.situacao === 'cancelada' || c.situacao === 'paga') return bt('ctReabrir', c, 'Desfazer');
  return '';
}
async function gravarConta(c) { const { id, ...d } = c; await X.S.store.set('contas', id, d); }

async function salvarConta(fd) {
  const { S } = X, valor = X.num(fd.get('valor')), nome = String(fd.get('nome')).trim();
  if (!(valor > 0)) return X.toast('Informe o valor', true);
  const base = { ...S.ctEd, nome, desc: String(fd.get('desc') || '').trim(), venc: fd.get('venc'), valor, sigilosa: soContas() ? false : fd.get('sigilosa') === 'on', ...(S.ctEd.tipo === 'pagar' ? { cat: fd.get('cat') } : {}) };
  if (base.id) await gravarConta(base);
  else {
    const n = Math.min(24, Math.max(1, Number(fd.get('meses')) || 1)), dia = Number(base.venc.slice(8));
    for (let i = 0; i < n; i++) { const mk = X.somaMes(base.venc.slice(0, 7), i); await gravarConta({ ...base, id: X.uid(), venc: `${mk}-${C.pad(Math.min(dia, C.diasNoMes(mk)))}` }); }
  }
  S.ctEd = null; X.toast('Conta salva'); telaContas();
}

// Paga: vira despesa do mês. Se o mês já tem a despesa fixa (estimativa) do mesmo tipo, o valor pago entra nela, sem criar outra.
const TIPOS_ESTIMADOS = ['aluguel', 'software', 'contador'];
async function baixar(fd) {
  const { S } = X, c = S.ctBaixa, valor = X.num(fd.get('valor')), data = fd.get('data');
  if (!(valor > 0)) return X.toast('Informe o valor', true);
  let paga = { ...c, situacao: 'paga', pagoEm: data, valor, ...(valor !== c.valor ? { valorPrevisto: c.valor } : {}), ...(quemPaga() ? { por: quemPaga() } : {}) };
  if (c.tipo === 'pagar') paga.mes = fd.get('mes');
  if (c.tipo === 'pagar' && !soContas()) paga = await levarParaDespesas(paga);
  await gravarConta(paga); S.ctBaixa = null; X.toast(c.tipo === 'receber' ? 'Conta recebida' : soContas() ? 'Conta paga' : 'Conta paga e lançada nas despesas'); telaContas();
}
// Deixa as despesas iguais à situação da conta: tira o lançamento de um pagamento desfeito ou mudado e põe o do pagamento atual.
// mesLancado = mês em que a conta está nas despesas. Rodar de novo não repete nada. gravar=false: só na memória (acesso de visualização).
async function levarParaDespesas(c, gravar = true) {
  const { mesLancado, ...r } = c;
  if (mesLancado) {
    const M = await X.mes(mesLancado), i = (M.despesas || []).findIndex((d) => d.contaId === c.id);
    if (i >= 0) {
      const d = M.despesas[i];
      if (d.valorEstimado != null) { d.valor = d.valorEstimado; delete d.valorEstimado; delete d.contaId; delete d.pagoEm; d.forn = ''; } else M.despesas.splice(i, 1);
      if (gravar) await X.gravarMes(mesLancado);
    }
  }
  if (c.situacao !== 'paga' || !c.mes) return r;
  const M = await X.mes(c.mes); M.despesas = M.despesas || [];
  if (!M.despesas.some((d) => d.contaId === c.id)) {
    const fixa = TIPOS_ESTIMADOS.includes(c.cat) ? M.despesas.find((d) => d.fixa && d.cat === c.cat && !d.contaId) : null;
    if (fixa) Object.assign(fixa, { valorEstimado: fixa.valor, valor: c.valor, forn: c.nome, contaId: c.id, pagoEm: c.pagoEm });
    else M.despesas.push({ id: 'ct' + c.id, data: c.pagoEm.slice(0, 7) === c.mes ? c.pagoEm : `${c.mes}-${C.pad(C.diasNoMes(c.mes))}`, cat: c.cat, forn: c.nome, desc: c.desc || '', valor: c.valor, contaId: c.id, pagoEm: c.pagoEm });
    if (gravar) await X.gravarMes(c.mes);
  }
  return { ...r, mesLancado: c.mes };
}
async function reabrir(c) {
  if (c.origem === 'baquiano') { await conferirImportada(c, 'conferir'); return; }
  const { pagoEm, mes, valorPrevisto, por, ...r } = c;
  const aberta = { ...r, situacao: 'aberta', valor: valorPrevisto ?? c.valor };
  await gravarConta(soContas() || c.tipo !== 'pagar' ? aberta : await levarParaDespesas(aberta));
}
// conta que veio do Baquiano: o valor já está em valoresReais; aqui só muda a situação dele
function reaisComSituacao(c) {
  const doc = c.mes ? R.reaisDoMes(c.mes) : null; if (!doc) return null;
  const novo = JSON.parse(JSON.stringify(doc)); let mudou = false;
  for (const x of Object.values(novo.rubricas || {})) for (const i of x.itens || []) if (i.id === c.id && i.situacao !== c.situacao) { i.situacao = c.situacao; mudou = true; }
  return mudou ? novo : null;
}
async function conferirImportada(c, situacao) {
  const nova = { ...c, situacao, pagoEm: situacao === 'paga' ? c.venc : null, por: quemPaga() };
  if (!soContas()) { const doc = reaisComSituacao(nova); if (doc) await gravarReais(c.mes, doc); }
  await gravarConta(nova);
}
// Ao abrir o app de administração: leva para as despesas o que foi pago, desfeito ou conferido por quem só tem Contas a pagar.
export async function sincronizar() {
  const { S } = X, gravar = !S.leitura;
  for (const c of await S.store.list('contas').catch(() => [])) {
    try {
      let nova = c;
      if (c.sigilosa == null) nova = { ...nova, sigilosa: c.origem !== 'baquiano' && SIGILO_PADRAO.includes(c.cat) };
      if (c.origem === 'baquiano') {
        const doc = reaisComSituacao(c);
        if (doc) { if (gravar) await gravarReais(c.mes, doc); else R.definirReais([...R.listaReais().filter((z) => z.id !== c.mes), doc]); }
      } else if (c.tipo === 'pagar') {
        const querMes = c.situacao === 'paga' ? c.mes : undefined;
        const lancada = c.mesLancado && ((await X.mes(c.mesLancado)).despesas || []).find((d) => d.contaId === c.id);
        if ((c.mesLancado || undefined) !== querMes || (lancada && (lancada.valor !== c.valor || lancada.pagoEm !== c.pagoEm))) nova = await levarParaDespesas(nova, gravar);
      }
      if (nova !== c && gravar) await gravarConta(nova);
    } catch (e) { console.warn('conta não sincronizada', c.id, e); }
  }
}

// ---------- extrato do banco ----------
export async function telaExtrato(mk) {
  const { S, esc, brl } = X, docs = S.extratoMeses || (S.extratoMeses = (await S.store.list('extrato')).sort((a, b) => a.id.localeCompare(b.id)));
  const ult = docs.length ? docs[docs.length - 1].id : X.hojeISO().slice(0, 7);
  mk = mk || S.ctxExt || ult; S.ctxExt = mk;
  const movs = Object.values((docs.find((d) => d.id === mk) || {}).movs || {}).sort((a, b) => a.data.localeCompare(b.data));
  const soma = (f) => C.r2(movs.filter(f).reduce((a, m) => a + m.valor, 0));
  const corpo = `${abas('extrato')}
  <div class="navdata"><a class="btn ic" href="#/extrato/${X.somaMes(mk, -1)}">‹</a><b class="titmes">${X.nomeMes(mk)}</b><a class="btn ic" href="#/extrato/${X.somaMes(mk, 1)}">›</a></div>
  <div class="kpis"><div class="kpi"><small>Entradas</small><b>${brl(soma((m) => m.natureza === 'entrada' && !m.mutuo))}</b></div><div class="kpi"><small>Saídas</small><b>${brl(soma((m) => m.natureza === 'saida' && !m.mutuo))}</b></div>
    <div class="kpi"><small>Empréstimos (entrou − saiu)</small><b>${brl(C.r2(soma((m) => m.mutuo && m.natureza === 'entrada') - soma((m) => m.mutuo && m.natureza === 'saida')))}</b></div></div>
  <section class="card"><h3>Movimentos <small>${movs.length}</small></h3>
    <p class="mini">Movimento do banco, só para consulta. <b>Não soma no resultado do mês</b>: a receita vem do caixa do dia, e as despesas, dos lançamentos.</p>
    ${movs.length ? `<table class="tab"><tbody>${movs.map((m) => `<tr><td>${X.dataBR(m.data).slice(0, 5)}</td><td><b>${esc(m.desc)}</b><small>${esc([m.mutuo ? 'Empréstimo com o IEGG' : m.cat, m.conta].filter(Boolean).join(' · '))}</small></td><td class="r ${m.natureza === 'entrada' ? 'pos' : ''}">${m.natureza === 'entrada' ? '' : '−'}${brl(m.valor)}</td></tr>`).join('')}</tbody></table>`
    : `<p class="vazio">Sem movimento neste mês.${docs.length && !docs.some((d) => d.id === mk) ? ` O último mês com movimento é <a href="#/extrato/${ult}">${X.nomeMes(ult)}</a>.` : ''}</p>`}
  </section>`;
  X.$app.innerHTML = X.moldura(corpo, 'Extrato do banco');
}

// ---------- botões ----------
export const ACOES_LEITURA = ['ctTipo', 'ctFiltro'];
export async function acao(act, el) {
  const { S } = X, c = el.dataset.id && (S.contas || []).find((x) => x.id === el.dataset.id);
  switch (act) {
    case 'realUsar': {
      if (soContas()) return true;
      const mk = S.ctxDesp, doc = JSON.parse(JSON.stringify(R.reaisDoMes(mk))), x = doc.rubricas[el.dataset.r];
      x.usar = x.usar === false; await gravarReais(mk, doc); await X.telaDespesas(mk); return true;
    }
    case 'ctTipo': S.ctTipo = el.dataset.t; S.ctEd = S.ctBaixa = null; break;
    case 'ctFiltro': S.ctFiltro = el.dataset.f; break;
    case 'ctNova': S.ctEd = rascunho(S.ctTipo || 'pagar'); break;
    case 'ctCancelar': S.ctEd = S.ctBaixa = null; break;
    case 'ctEditar': S.ctEd = { ...c }; S.ctBaixa = null; break;
    case 'ctBaixar': S.ctBaixa = c; S.ctEd = null; break;
    case 'ctCancelada': if (!confirm(`Cancelar a conta de ${c.nome}?`)) return true; await gravarConta({ ...c, situacao: 'cancelada' }); break;
    case 'ctFoiPaga': await conferirImportada(c, 'paga'); break;
    case 'ctNaoExistiu': if (!confirm(`Tirar do resultado a conta de ${c.nome}, de ${X.brl(c.valor)}?`)) return true; await conferirImportada(c, 'cancelada'); break;
    case 'ctReabrir': if (!confirm('Desfazer e voltar a conta para a situação anterior?')) return true; await reabrir(c); break;
    default: return false;
  }
  await telaContas(); if (['ctEditar', 'ctBaixar', 'ctNova'].includes(act)) window.scrollTo(0, 0);
  return true;
}
