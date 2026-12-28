// Escala 5x2: horário de cada funcionário dia a dia (cadastro), rodízio dos sábados,
// folga na semana seguinte ao sábado trabalhado, horário de cobertura, cobertura do caixa e conferências legais
export const DIAS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb']];
export const FUNC_PADRAO = { 1: ['07:00', '20:00'], 2: ['07:00', '20:00'], 3: ['07:00', '20:00'], 4: ['07:00', '20:00'], 5: ['07:00', '20:00'], 6: ['09:30', '15:30'] };
export const DESDE_PADRAO = '2027-01-01';
export const LIMITE_SEMANA = 44 * 60, LIMITE_DIA = 10 * 60;
// EC 141/2026 (fim da 6x1): 42h por semana 60 dias após a promulgação (16/10/2026) e 40h doze meses depois
export const LEI42_PADRAO = '2026-12-15', LEI40_PADRAO = '2027-12-15';
export function limites(iso, ctx) {
  const l42 = (ctx && ctx.lei42) || LEI42_PADRAO, l40 = (ctx && ctx.lei40) || LEI40_PADRAO;
  if (iso >= l40) return { semana: 40 * 60, dia: 8 * 60, nome: '40h' };
  if (iso >= l42) return { semana: 42 * 60, dia: 8 * 60 + 24, nome: '42h' };
  return { semana: 44 * 60, dia: 8 * 60, nome: '44h' };
}

const p2 = (n) => String(n).padStart(2, '0');
export const hm = (s) => { if (s == null || String(s).trim() === '') return null; const [h, m] = String(s).split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
export const mh = (min) => `${p2(Math.floor(min / 60))}:${p2(Math.round(min % 60))}`;
export const fmtH = (min) => `${Math.floor(min / 60)}h${p2(Math.round(min % 60))}`;

// ----- datas -----
export const addDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const dow = (iso) => new Date(iso + 'T12:00:00').getDay();
export const segundaDe = (iso) => addDias(iso, -((dow(iso) + 6) % 7));
export const sabadoDe = (iso) => addDias(segundaDe(iso), 5);
export const sabadoAnterior = (iso) => addDias(segundaDe(iso), -2);
export function sabadosDoAno(ano) {
  const out = []; let d = `${ano}-01-01`;
  while (dow(d) !== 6) d = addDias(d, 1);
  while (d.startsWith(String(ano))) { out.push(d); d = addDias(d, 7); }
  return out;
}

// horário de funcionamento do dia, em minutos
// dia com horário de sábado/feriado (marcado no calendário): {tipo:'sabado', ids:[quem trabalha]}
export const especialEm = (ctx, iso) => { const x = ((ctx && ctx.especiais) || {})[iso]; return x && x.tipo === 'sabado' && !((ctx.fechados || {})[iso]) ? x : null; };
export const funcionamentoDia = (ce, iso) => funcionamento(ce, especialEm(ce, iso) ? 6 : dow(iso));
export function funcionamento(ce, d) {
  const f = ((ce && ce.funcionamento) || {})[d] || FUNC_PADRAO[d];
  return f && f[0] && f[1] ? [hm(f[0]), hm(f[1])] : null;
}

// turno: {e, s, ai, a} em minutos (entrada, saída, início do almoço, duração)
export function turno(c) {
  if (!c || c.folga) return null;
  const e = hm(c.e), s = hm(c.s);
  if (e == null || s == null || s <= e) return null;
  const a = Number(c.a) || 0, ai = a ? (hm(c.ai) ?? e + Math.round((s - e) / 2) - Math.round(a / 2)) : null;
  return { e, s, a, ai, trab: Math.max(0, s - e - a) };
}

// horário dia a dia do cadastro (aceita o formato antigo: entrada/saída únicos + sábado)
export function diasDoCadastro(h) {
  h = h || {};
  if (h.dias && Object.keys(h.dias).length) return h.dias;
  const out = {};
  if (h.entrada && h.saida) for (let d = 1; d <= 5; d++) out[d] = { e: h.entrada, s: h.saida, a: Number(h.almoco ?? 60) || 0, ...(h.almocoIni ? { ai: h.almocoIni } : {}) };
  if (h.sabEntrada && h.sabSaida) out[6] = { e: h.sabEntrada, s: h.sabSaida, a: hm(h.sabSaida) - hm(h.sabEntrada) <= 360 ? 15 : Number(h.almoco ?? 60) || 0 };
  return out;
}
export const pessoaDe = (f) => ({
  id: f.id, nome: f.nome, funcao: f.funcao || 'lavador', atende: f.funcao === 'atendente',
  dias: diasDoCadastro(f.horario), folgaApos: Number((f.horario || {}).folgaApos || 3), cobertura: (f.horario || {}).cobertura || null,
  ferias: f.ferias || [], admissao: f.admissao || null, desligamento: f.desligamento || null,
});
// férias que cobrem a data (se houver)
export const feriasEm = (p, iso) => (p.ferias || []).find((v) => v.ini && v.fim && iso >= v.ini && iso <= v.fim) || null;

// quem cobre as férias por padrão: o outro da mesma função (atendente cobre atendente, lavador cobre lavador),
// quando há só dois naquela função
export function parceiroDe(o, ctx) {
  const mesma = (ctx.pessoas || []).filter((x) => x.id !== o.id && x.atende === o.atende);
  return mesma.length === 1 ? mesma[0].id : null;
}
export const trabalhaSabado = (id, sab, sabados) => ((sabados || {})[sab] || []).includes(id);
const rodizioValendo = (ctx, iso) => iso >= (ctx.desde || DESDE_PADRAO);

// sábado que gera a folga deste dia: o da mesma semana (padrão da lei: 2 folgas por semana)
// ou o da semana anterior (só com acordo/convenção coletiva que autorize compensação no mês)
export const sabadoDaFolga = (iso, ctx) => ((ctx && ctx.folgaRegra) === 'seguinte' ? sabadoAnterior(iso) : sabadoDe(iso));
export const diaDaFolga = (sab, p, ctx) => addDias(sab, (ctx && ctx.folgaRegra) === 'seguinte' ? p.folgaApos + 1 : p.folgaApos - 6);
export const folgaAposSabado = (p, iso, ctx) => rodizioValendo(ctx, iso) && dow(iso) === p.folgaApos && trabalhaSabado(p.id, sabadoDaFolga(iso, ctx), ctx.sabados);

// o que a pessoa faz no dia: {t: turno|null, motivo}
export function diaDe(p, iso, ctx) {
  const d = dow(iso), esp = especialEm(ctx, iso);
  if ((ctx.fechados || {})[iso] || (d === 0 && !esp)) return { t: null, motivo: 'fechado' };
  if (feriasEm(p, iso)) return { t: null, motivo: 'férias' };
  if ((p.admissao && iso < p.admissao) || (p.desligamento && iso > p.desligamento)) return { t: null, motivo: 'fora' };
  if (esp && d !== 6) {
    // feriado/dia especial com horário de sábado: só quem foi marcado trabalha, no horário de sábado da ficha
    return (esp.ids || []).includes(p.id) ? { t: turno(p.dias[6] || { e: '09:30', s: '15:30', a: 15 }), motivo: 'horário de sábado' } : { t: null, motivo: 'folga (feriado)' };
  }
  if (d === 6) {
    const marcado = (ctx.sabados || {})[iso];
    const vai = marcado ? marcado.includes(p.id) : !rodizioValendo(ctx, iso) && !!p.dias[6];
    return vai ? { t: turno(p.dias[6] || { e: '09:30', s: '15:30', a: 15 }), motivo: 'sábado' } : { t: null, motivo: 'folga' };
  }
  // cobre as férias de um colega (indicado nas férias) ou a folga de sábado de um colega da mesma função
  const feriasDe = (ctx.pessoas || []).find((o) => { if (o.id === p.id) return false; const v = feriasEm(o, iso); return v && (v.cobre ? v.cobre === p.id : parceiroDe(o, ctx) === p.id); });
  if (folgaAposSabado(p, iso, ctx)) {
    // quem cobre férias trabalha também no dia da folga do sábado: o dia inteiro vira banco de horas ou extra (como escolhido nas férias)
    // com alguém de férias nunca ficamos com menos de 3: todos trabalham a folga da semana (banco de horas ou extra, como escolhido nas férias)
    const qualquer = feriasDe || (ctx.pessoas || []).find((o) => o.id !== p.id && feriasEm(o, iso));
    if (qualquer) { const t = (feriasDe && turno(p.cobertura)) || turno(p.dias[d]) || turno(p.cobertura); if (t) return { t, motivo: 'folga trabalhada', de: qualquer.id, forma: 'banco' }; }
    return { t: null, motivo: 'folga do sábado' };
  }
  if (feriasDe) { const t = turno(p.cobertura) || turno(p.dias[d]); if (t) return { t, motivo: 'cobre férias', de: feriasDe.id, forma: 'banco' }; }
  if (p.cobertura && (ctx.pessoas || []).some((o) => o.id !== p.id && o.funcao === p.funcao && folgaAposSabado(o, iso, ctx))) {
    const t = turno(p.cobertura); if (t) return { t, motivo: 'cobertura' };
  }
  const t = turno(p.dias[d]);
  return { t, motivo: t ? 'normal' : 'folga' };
}

// o horário do intervalo é só referência (eles revezam no dia): conta presente de entrada a saída
const presente = (t, m) => t && m >= t.e && m < t.s;

// por faixa de 15 min: quantos no total, quantos atendentes (caixa) e quantos lavadores
export function cobertura(iso, ctx) {
  const fn = funcionamentoDia(ctx, iso);
  if (!fn || (ctx.fechados || {})[iso]) return [];
  const ts = ctx.pessoas.map((p) => ({ p, t: diaDe(p, iso, ctx).t })), out = [];
  for (let m = fn[0]; m < fn[1]; m += 15) {
    let tot = 0, at = 0, lv = 0;
    for (const { p, t } of ts) if (presente(t, m)) { tot++; if (p.atende) at++; else lv++; }
    out.push({ m, tot, at, lv });
  }
  return out;
}

// dá para essa pessoa tirar o intervalo revezando com alguém? (alguém presente durante a duração dele,
// entre 1h depois da entrada e 1h antes da saída). caixa: no caso de atendente, se outro atendente cobre
export function intervalo(p, iso, ctx) {
  const { t } = diaDe(p, iso, ctx); if (!t || !t.a) return null;
  const outros = ctx.pessoas.filter((o) => o.id !== p.id).map((o) => ({ o, t: diaDe(o, iso, ctx).t })).filter((x) => x.t);
  const cabe = (filtro) => {
    let corrida = 0;
    for (let m = t.e + 60; m < t.s - 60; m += 15) {
      corrida = outros.some((x) => filtro(x.o) && m >= x.t.e && m < x.t.s) ? corrida + 15 : 0;
      if (corrida >= t.a) return true;
    }
    return false;
  };
  return { a: t.a, alguem: cabe(() => true), caixa: !p.atende || cabe((o) => o.atende) };
}

export function buracos(fatias, teste) {
  const out = []; let cur = null;
  for (const f of fatias) {
    if (teste(f)) { if (cur && cur.fim === f.m) cur.fim = f.m + 15; else { cur = { ini: f.m, fim: f.m + 15 }; out.push(cur); } }
  }
  return out;
}

// horas de uma semana (segunda a sábado) com avisos
export function conferirSemana(p, segunda, ctx) {
  const avisos = [], lim = limites(segunda, ctx); let total = 0, dias = 0, ant = null;
  for (const [d, nome] of DIAS) {
    const iso = addDias(segunda, d - 1), { t } = diaDe(p, iso, ctx);
    if (t) {
      dias++; total += t.trab;
      const span = t.s - t.e;
      if (t.trab > LIMITE_DIA) avisos.push(`${nome}: ${fmtH(t.trab)}, passa de 10h`);
      else if (t.trab > lim.dia) avisos.push(`${nome}: ${fmtH(t.trab)}, acima de ${fmtH(lim.dia)} (só com acordo coletivo ou como hora extra)`);
      if (t.trab > 360 && t.a < 60) avisos.push(`${nome}: acima de 6h pede almoço de 1h`);
      if (t.a > 120) avisos.push(`${nome}: intervalo acima de 2h só com acordo escrito`);
      if (span > 240 && span <= 360 && t.a < 15) avisos.push(`${nome}: de 4h a 6h pede pausa de 15 min`);
      if (ant && 1440 - ant.s + t.e < 660) avisos.push(`${nome}: menos de 11h de descanso desde o dia anterior`);
    }
    ant = t;
  }
  if (total > lim.semana) avisos.push(`${fmtH(total)} na semana, acima de ${lim.nome}`);
  if (dias > 5 && (!ctx || ctx.folgaRegra !== 'seguinte')) avisos.push(`${dias} dias de trabalho: a lei pede 2 folgas por semana`);
  return { total, dias, avisos, limite: lim.semana };
}

// rodízio do ano: distribui os sábados entre as pessoas escolhidas, N por sábado.
// Considera as férias (e admissão/desligamento): quem está fora naquele sábado não entra, e o sábado vai para
// quem tem menos sábados até ali, de preferência da mesma função (um atendente e um lavador por sábado).
const disponivel = (p, iso) => p && !feriasEm(p, iso) && !(p.admissao && iso < p.admissao) && !(p.desligamento && iso > p.desligamento);
export function gerarRodizio(ano, ids, porSabado = 1, desde = '0000', fechados = {}, pessoas = [], jaFeitos = {}) {
  const out = {};
  if (!ids.length) return out;
  const pes = Object.fromEntries(ids.map((id) => [id, pessoas.find((p) => p.id === id) || { id }]));
  const funcao = (id) => (pes[id].funcao || 'lavador');
  const grupos = []; for (const id of ids) { const g = grupos.find((x) => x.f === funcao(id)); if (g) g.ids.push(id); else grupos.push({ f: funcao(id), ids: [id] }); }
  // jaFeitos: sábados que cada um já trabalhou no ano antes de 'desde' (para reorganizar o resto do ano com justiça)
  const cont = Object.fromEntries(ids.map((id) => [id, jaFeitos[id] || 0])), ultimo = Object.fromEntries(ids.map((id, i) => [id, -1000 + i]));
  let n = 0;
  for (const sab of sabadosDoAno(ano)) {
    if (sab < desde || fechados[sab]) continue;
    const livres = ids.filter((id) => !pes[id].ferias || disponivel(pes[id], sab));
    const quem = [], vez = Math.min(porSabado, livres.length);
    const melhor = (lista) => lista.filter((id) => !quem.includes(id)).sort((x, y) => cont[x] - cont[y] || ultimo[x] - ultimo[y])[0];
    for (let k = 0; k < vez; k++) {
      const g = grupos[k % grupos.length];
      const id = melhor(livres.filter((x) => g.ids.includes(x))) || melhor(livres);
      if (!id) break;
      quem.push(id); cont[id]++; ultimo[id] = n;
    }
    out[sab] = quem; n++;
  }
  return out;
}
// troca, nos sábados já marcados, quem estiver de férias por alguém livre (mesma função, quem tem menos sábados no ano)
export function ajustarFerias(sabados, pessoas, desde = '0000') {
  const novo = { ...sabados }, trocas = [];
  const conta = (id, ano) => Object.entries(novo).filter(([s, l]) => s.startsWith(ano) && l.includes(id)).length;
  for (const sab of Object.keys(novo).sort()) {
    if (sab < desde) continue;
    let lista = [...novo[sab]];
    for (const id of [...lista]) {
      const p = pessoas.find((x) => x.id === id);
      if (!p || disponivel(p, sab)) continue;
      const cand = pessoas.filter((o) => !lista.includes(o.id) && disponivel(o, sab) && (o.atende === p.atende))
        .sort((x, y) => conta(x.id, sab.slice(0, 4)) - conta(y.id, sab.slice(0, 4)));
      const sub = cand[0];
      lista = lista.filter((x) => x !== id); if (sub) lista.push(sub.id);
      trocas.push({ sab, sai: id, entra: sub ? sub.id : null });
      novo[sab] = lista;
    }
  }
  return { sabados: novo, trocas };
}
// sábados marcados com alguém que estará de férias
export function conflitosFerias(sabados, pessoas, desde = '0000') {
  const out = [];
  for (const [sab, l] of Object.entries(sabados || {})) if (sab >= desde) for (const id of l) { const p = pessoas.find((x) => x.id === id); if (p && !disponivel(p, sab)) out.push({ sab, id }); }
  return out.sort((a, b) => a.sab.localeCompare(b.sab));
}

// calendário de turnos de uma pessoa entre duas datas (publicado no app do funcionário e usado no ponto)
export function calendario(p, de, ate, ctx) {
  const out = {};
  for (let iso = de; iso <= ate; iso = addDias(iso, 1)) {
    const { t, motivo, forma } = diaDe(p, iso, ctx);
    // folga trabalhada: nada previsto, então todas as horas do dia vão para o banco ou para extra
    // cobrindo férias ou a folga de um colega: o ponto pode ser batido em todo o horário de funcionamento do estacionamento naquele dia
    const fn = t && ['cobre férias', 'folga trabalhada', 'cobertura'].includes(motivo) ? funcionamentoDia(ctx, iso) : null;
    out[iso] = t ? { ini: t.e, fim: t.s, almoco: t.a, previsto: motivo === 'folga trabalhada' ? 0 : t.trab, ...(motivo === 'folga trabalhada' ? { folgaTrab: true, forma: forma || 'banco' } : {}), ...(fn ? { janIni: Math.min(fn[0], t.e), janFim: Math.max(fn[1], t.s), cobre: true } : {}) } : null;
  }
  return out;
}

// ----- férias: 30 dias por período aquisitivo de 12 meses (CLT art. 130; CCT) -----
export const DIAS_FERIAS = 30;
export const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000) + 1;
const somaAnos = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return `${y + n}-${p2(m)}-${p2(d)}`; };
// períodos aquisitivos desde a admissão, com dias gozados (férias tiradas ou marcadas) atribuídos ao período mais antigo em aberto
export function saldoFerias(f, hoje) {
  const lista = [...(f.ferias || [])].filter((v) => v.ini && v.fim).sort((a, b) => (a.ini < b.ini ? -1 : 1));
  const periodos = [];
  if (f.admissao) {
    for (let i = 0; ; i++) {
      const ini = somaAnos(f.admissao, i), fim = addDias(somaAnos(f.admissao, i + 1), -1);
      if (ini > hoje && i > 0) break;
      periodos.push({ ini, fim, completo: fim < hoje, limite: addDias(somaAnos(f.admissao, i + 2), -1), gozados: 0, marcados: 0 });
      if (i > 60) break;
    }
  }
  let resto = lista.map((v) => ({ ...v, dias: Number(v.dias) || diasEntre(v.ini, v.fim) }));
  for (const v of resto) {
    let n = v.dias;
    for (const per of periodos) {
      if (!n) break;
      const livre = DIAS_FERIAS - per.gozados - per.marcados; if (livre <= 0) continue;
      const usa = Math.min(livre, n); n -= usa;
      if (v.fim < hoje) per.gozados += usa; else per.marcados += usa;
    }
  }
  const completos = periodos.filter((p) => p.completo);
  const direito = completos.length * DIAS_FERIAS;
  const gozados = resto.filter((v) => v.fim < hoje).reduce((a, v) => a + v.dias, 0);
  const marcados = resto.filter((v) => v.fim >= hoje).reduce((a, v) => a + v.dias, 0);
  const aberto = completos.find((p) => p.gozados + p.marcados < DIAS_FERIAS);
  const vencidos = completos.filter((p) => p.limite < hoje && p.gozados < DIAS_FERIAS);
  return { periodos, direito, gozados, marcados, saldo: direito - gozados - marcados, vence: aberto ? aberto.limite : null, vencidos, emCurso: periodos.find((p) => !p.completo) || null, lista: resto };
}
// conferências de um período de férias (CLT art. 134)
export function avisosFerias(v, todas) {
  const out = [], dias = diasEntre(v.ini, v.fim);
  if (v.fim < v.ini) out.push('fim antes do início');
  if (dias < 5) out.push('cada período precisa ter pelo menos 5 dias');
  const d = dow(v.ini); if (d === 5 || d === 6) out.push('não pode começar nos 2 dias antes do descanso semanal (sexta ou sábado)');
  if ((todas || []).length > 1 && !(todas || []).some((x) => diasEntre(x.ini, x.fim) >= 14)) out.push('quando dividir, um dos períodos precisa ter pelo menos 14 dias');
  return out;
}
