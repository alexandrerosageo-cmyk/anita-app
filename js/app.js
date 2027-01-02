import * as C from './calc.js?v=2.77.0';
import { montarPlanilha, nomeArquivoBackup } from './planilha.js?v=2.77.0';
import * as A from './analise.js?v=2.77.0';
import * as V from './convenio.js?v=2.77.0';
import * as K from './cct.js?v=2.77.0';
import * as P from './ponto.js?v=2.77.0';
import * as E from './escala.js?v=2.77.0';
import * as CT from './contas.js?v=2.77.0';
const PDFM = () => import('./pdfmini.js?v=2.77.0');
import { EMAIL_BACKUP } from './firebase-config.js?v=2.77.0';
import { antesDeSair, avisar, esperarEntrada, noBaquiano } from './baquiano.js?v=2.77.0';
import { criarStore, salvarConfigFirebase, interpretarConfig, lerConfigFirebase, usarFirebasePadrao } from './store.js?v=2.77.0';

const VERSAO = '2.77.0';
const $app = document.getElementById('app');
const S = { nfArqs: {}, store: null, cfg: null, funcs: [], frota: [], meses: {}, tipoSel: 'paga', salvando: 0 };

// ---------- utilidades ----------
const ehPermissao = (e) => e && (e.code === 'permission-denied' || /insufficient permissions/i.test(e.message || ''));
function telaErroPermissao(e) {
  const u = S.store && S.store.usuario && S.store.usuario();
  return `<div class="card erro-perm"><h3>O Firebase recusou o acesso</h3>
    <p>Conta conectada: <b>${esc((u && u.email) || 'nenhuma')}</b>${e && e.caminho ? `<br><small>Ao ${esc(e.op || 'ler')}: ${esc(e.caminho)}</small>` : ''}</p>
    <p class="mini">Isso acontece quando esse e-mail não está na lista das <b>Regras do Firestore</b> (Firebase → Firestore Database → Regras), ou quando as regras foram alteradas.</p>
    <div class="linha"><button class="btn" data-act="sair">Sair e entrar com outra conta</button><button class="btn link" onclick="location.reload()">Tentar de novo</button></div></div>`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (s) => { if (typeof s === 'number') return s; const t = String(s || '').trim().replace(/\s/g, ''); if (!t) return 0; const v = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t; return Number(v) || 0; };
const fmtN = (n) => (n ? String(n).replace('.', ',') : '');
const pct = (n) => `${String(n).replace('.', ',')}%`;
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}`; };
const mkDe = (iso) => iso.slice(0, 7);
const SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (mk) => { const [y, m] = mk.split('-').map(Number); return `${MES[m - 1]} ${y}`; };
const dataBR = (iso) => iso.split('-').reverse().join('/');
const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}`; };
const somaMes = (mk, n) => { let [y, m] = mk.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${C.pad(m)}`; };
const funcsAtivos = (iso) => S.funcs.filter((f) => C.ativoEm(f, iso)).sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome));
const nomeFunc = (id) => (S.funcs.find((f) => f.id === id) || {}).nome || id;
const mesmoRotulo = (pr) => pr.nome.replace(/\s/g, '') === brl(pr.valor).replace(/\s/g, '');
// agrupa os botões pelo tipo de lavagem (1ª palavra: Expressa, Completa, Premium…), em ordem de valor
const normTxt = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function gruposPreco() {
  const lista = S.cfg.precos.map((pr, i) => [pr, i]).sort((a, b) => (Number(a[0].valor) || 0) - (Number(b[0].valor) || 0));
  const SERV = ['expressa', 'simples', 'completa', 'premium', 'especial'];
  const g = {};
  for (const it of lista) { const w = normTxt(it[0].nome).split(/\s+/)[0]; const k = SERV.includes(w) ? w : ''; (g[k] = g[k] || []).push(it); }
  const nomes = Object.keys(g).filter((k) => k && g[k].length >= 2);
  const outros = Object.keys(g).filter((k) => !nomes.includes(k)).flatMap((k) => g[k]);
  const out = nomes.map((k) => ({ nome: g[k][0][0].nome.split(/\s+/)[0], itens: g[k] })).sort((a, b) => a.itens[0][0].valor - b.itens[0][0].valor);
  if (outros.length) out.push({ nome: out.length ? 'Outros' : '', itens: outros });
  return out;
}
// quantas lavagens deste botão já foram lançadas no dia aberto (no tipo selecionado)
function contaLancadas(pr) {
  if (!S.ctxDia) return 0;
  const dia = (S.meses[S.ctxDia.mk] || { dias: {} }).dias[S.ctxDia.dd] || {};
  return (dia.lav || []).filter((l) => l.t === S.tipoSel && (l.desc ? l.desc === pr.nome : (S.tipoSel === 'paga' && Math.abs((Number(l.v) || 0) - Number(pr.valor)) < 0.005))).length;
}

// tabela como a ficha do balcão: colunas = tipo de lavagem, linhas = tamanho do veículo
function tabelaPrecos() {
  const TAM = [['normal', 'Normais'], ['suv', "SUV's"], ['pick', 'Pick-Ups']];
  const tamDe = (pr) => { const n = normTxt(pr.nome); return /pick/.test(n) ? 'pick' : /suv/.test(n) ? 'suv' : /normal/.test(n) ? 'normal' : null; };
  const grupos = gruposPreco().filter((g) => g.nome && g.nome !== 'Outros');
  const usados = new Set();
  const cel = {};
  for (const g of grupos) for (const [pr, i] of g.itens) { const t = tamDe(pr); if (t && !cel[g.nome + t]) { cel[g.nome + t] = [pr, i]; usados.add(i); } }
  const qtd = (pr) => contaLancadas(pr);
  const botao = ([pr, i], rot) => { const n = qtd(pr); return `<button class="preco t-${S.tipoSel} ${grupoPreco(pr)}" data-act="addLav" data-i="${i}">${n ? `<em class="qtd">${n}</em>` : ''}<b>${esc(rot)}</b><small>${brl(pr.valor)}</small></button>`; };
  const resto = S.cfg.precos.map((pr, i) => [pr, i]).filter(([, i]) => !usados.has(i)).sort((a, b) => a[0].valor - b[0].valor);
  if (!grupos.length) return `<div class="precos">${resto.map((it) => botao(it, it[0].nome)).join('')}</div>`;
  return `<div class="matriz" style="grid-template-columns: auto repeat(${grupos.length}, 1fr)">
    <span></span>${grupos.map((g) => `<span class="mcol">${esc(g.nome)}</span>`).join('')}
    ${TAM.map(([t, rot]) => `<span class="mlin">${rot}</span>${grupos.map((g) => cel[g.nome + t] ? botao(cel[g.nome + t], cel[g.nome + t][0].valor.toFixed(2).replace('.', ',')) : '<span></span>').join('')}`).join('')}
  </div>${resto.length ? `<div class="precos outros">${resto.map((it) => botao(it, it[0].nome)).join('')}</div>` : ''}`;
}
const nomeSemServico = (nome, serv) => { const r = String(nome).replace(new RegExp('^' + serv + '\\s*', 'i'), '').trim(); return r || nome; };
// grupo do veículo pelo nome do botão: Normal (azul claro), SUV (médio), Pick-Up (escuro)
const grupoPreco = (pr) => { const n = (pr.nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return /pick/.test(n) ? 'g-pick' : /suv/.test(n) ? 'g-suv' : /normal/.test(n) ? 'g-normal' : ''; };
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function toast(msg, erro) {
  const t = document.createElement('div'); t.className = 'toast' + (erro ? ' erro' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}
function status(txt) { const el = document.getElementById('status'); if (el) el.textContent = txt; }

// ---------- dados ----------
// Despesas da planilha: até out/2026 viram lançamentos em bloco (com tipo); de nov/2026 em diante são lançadas à mão
const ULTIMO_MES_PLANILHA = '2026-10';
const CATS_FOLHA = [
  { id: 'folha', nome: 'Salários, férias e 13º' }, { id: 'vt', nome: 'Vale-transporte' },
  { id: 'premios', nome: 'Prêmios e comissões' }, { id: 'impostos', nome: 'Impostos' }, { id: 'divulgacao', nome: 'Divulgação' },
];
function tipoDaPlanilha(desc) {
  const d = normTxt(desc);
  if (/^salario|ferias|13|encargo/.test(d)) return 'folha';
  if (/^vt\b|vale.?transp/.test(d)) return 'vt';
  if (/premio|comiss/.test(d)) return 'premios';
  if (/imposto/.test(d)) return 'impostos';
  if (/aluguel|iptu|agua/.test(d)) return 'aluguel';
  if (/produto/.test(d)) return 'produtos';
  if (/software/.test(d)) return 'software';
  if (/contador/.test(d)) return 'contador';
  if (/\balex\b|pro.?labore|retirada/.test(d)) return 'prolabore';
  if (/extratora|maquina|compressor|conserto|manutenc|ppci/.test(d)) return 'manutencao';
  if (/banner|divulg|propaganda/.test(d)) return 'divulgacao';
  if (/luz|energia|internet|telefone/.test(d)) return 'luz';
  return 'outros';
}
const MES_PARCIAL_PLANILHA = '2026-11'; // traz da planilha só o que não sai da folha/caixa do app
const TIPOS_AUTO = ['folha', 'vt', 'premios', 'impostos'];
function migrarDespesasPlanilha(mk, M) {
  if (!M) return false;
  if (!(M.despesasLegado || []).length) {
    if (M.despesasLegado) { delete M.despesasLegado; return true; }
    if (mk <= ULTIMO_MES_PLANILHA && !M.semAuto && Object.keys(M.dias || {}).length) { M.semAuto = true; return true; } // meses da planilha nunca somam folha automática
    return false;
  }
  if (mk <= MES_PARCIAL_PLANILHA) {
    const parcial = mk > ULTIMO_MES_PLANILHA;
    M.despesas = M.despesas || [];
    M.despesasLegado.forEach((x, i) => {
      const id = `pl${mk.replace('-', '')}${i}`, cat = tipoDaPlanilha(x.desc), valor = Number(x.valor) || 0;
      if (parcial && TIPOS_AUTO.includes(cat)) return;                       // vem da folha/caixa do app
      if (M.despesas.some((d) => d.id === id || (normTxt(d.desc) === normTxt(x.desc) && Math.abs((Number(d.valor) || 0) - valor) < 0.01))) return; // já lançada
      M.despesas.push({ id, data: `${mk}-01`, cat, forn: '', desc: x.desc, valor, ...(x.obs ? { obs: x.obs } : {}), origem: 'planilha' });
    });
    if (!parcial) M.semAuto = true; // folha, VT e impostos já estão nas linhas da planilha
  }
  delete M.despesasLegado;
  return true;
}

// como cada documento estava quando li: ao gravar, vai só o que mudei (duas pessoas podem mexer no mesmo mês; ver mesclar.js)
const copia = (o) => JSON.parse(JSON.stringify(o));
const lido = { meses: {}, funcs: {}, cfg: null };
function guardarMes(mk, M) { if (!M.dias) M.dias = {}; S.meses[mk] = M; lido.meses[mk] = copia(M); S.lidoEm[mk] = Date.now(); }
// ao trocar de tela, relê o mês aberto há mais de 1 minuto, para mostrar o que outra pessoa lançou
function esquecerAntigos() {
  let algum = false;
  for (const mk of Object.keys(S.meses)) if (!S.pendente[mk] && Date.now() - (S.lidoEm[mk] || 0) > 60000) { delete S.meses[mk]; algum = true; }
  if (algum) { S.todosCarregados = false; S.despEd = null; }
}
async function mes(mk) {
  if (!S.meses[mk]) {
    guardarMes(mk, (await S.store.get('meses', mk)) || { dias: {} });
    if (migrarDespesasPlanilha(mk, S.meses[mk])) salvarMes(mk);
    if (mk > C.ULTIMO_PREMIO_PLANILHA) {
      // prêmio copiado da planilha num mês ainda aberto: volta a ser calculado pela regra
      let mud = false; const Mx = S.meses[mk];
      for (const [id, fo] of Object.entries(Mx.folha || {})) {
        const leg = (Mx.folhaLegado || []).find((e) => e.id === id);
        if (fo.premioOrigem === 'planilha' || (fo.premioManual != null && leg && leg.premio != null && Math.abs(fo.premioManual - leg.premio) < 0.01)) { delete fo.premioManual; delete fo.premioOrigem; mud = true; }
      }
      if (mud) salvarMes(mk);
    }
    // Alex é pró-labore: corrige lançamentos fixos antigos que entraram como "Outros"
    let fix = false;
    for (const d of S.meses[mk].despesas || []) if (d.fixa && d.cat === 'outros' && /\balex\b/i.test(d.desc || '')) { d.cat = 'prolabore'; fix = true; }
    if (fix) salvarMes(mk);
  }
  if (!S.meses[mk].dias) S.meses[mk].dias = {};
  return S.meses[mk];
}
const timers = {};
S.pendente = {}; S.lidoEm = {}; S.versao = {}; S.salvoEm = {}; S.erroSalvar = {};
const horaAgora = () => { const d = new Date(); return `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`; };
function msgErroSalvar(e) { return ehPermissao(e) ? `Sem permissão para gravar (${(S.store.usuario() || {}).email || 'sem login'}). Saia e entre de novo.` : 'Não consegui salvar: ' + e.message; }
function salvarMes(mk) {
  S.pendente[mk] = true; S.versao[mk] = (S.versao[mk] || 0) + 1; delete S.erroSalvar[mk];
  status('Alterações não salvas'); atualizarBarraSalvar();
  clearTimeout(timers[mk]);
  timers[mk] = setTimeout(() => gravarMes(mk).catch(() => {}), 1500); // proteção: grava sozinho se você esquecer
}
async function gravarMes(mk) {
  clearTimeout(timers[mk]);
  try {
    const v = S.versao[mk], meu = copia(S.meses[mk]);
    S.pendente[mk] = true;
    await S.store.setMesclando('meses', mk, lido.meses[mk], meu);
    lido.meses[mk] = meu;
    if (S.versao[mk] === v) S.pendente[mk] = false; // se mudou durante a gravação, a próxima leva o resto
    S.salvoEm[mk] = horaAgora(); delete S.erroSalvar[mk];
    status('Salvo ✓'); atualizarBarraSalvar();
    agendarPortal();
  } catch (e) {
    S.erroSalvar[mk] = msgErroSalvar(e); status('Erro ao salvar'); atualizarBarraSalvar(); toast(S.erroSalvar[mk], true);
    throw e;
  }
}
function barraSalvar(mk) {
  const erro = S.erroSalvar[mk], pend = S.pendente[mk];
  return `<div class="salvarbar ${erro ? 'erro' : pend ? 'pend' : 'ok'}" id="salvarbar">
    <span>${erro ? '⚠️ ' + esc(erro) : pend ? 'Alterações não salvas' : S.salvoEm[mk] ? `Salvo às ${S.salvoEm[mk]} ✓` : 'Tudo salvo ✓'}</span>
    <button class="btn" data-act="salvarDia">💾 Salvar dia</button></div>`;
}
function atualizarBarraSalvar() {
  const el = document.getElementById('salvarbar'); if (!el || !S.ctxDia) return;
  const tmp = document.createElement('div'); tmp.innerHTML = barraSalvar(S.ctxDia.mk);
  const novo = tmp.firstElementChild;
  el.className = novo.className;                         // só texto e cor: o botão continua o mesmo elemento
  el.querySelector('span').innerHTML = novo.querySelector('span').innerHTML;
}
window.addEventListener('beforeunload', (ev) => { if (Object.values(S.pendente).some(Boolean)) { ev.preventDefault(); ev.returnValue = ''; } });
// conta de funcionário (usuário@anitaparking.app) nunca abre o app de administração
const ehContaFuncionario = () => S.store.modo === 'firebase' && /@anitaparking\.app$/i.test(((S.store.usuario() || {}).email) || '');
function telaSemAcessoFunc(msg) {
  $app.innerHTML = `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Estacionamento Anita</b></span></div></header>
  <main><section class="card"><h3>Acesso não liberado</h3><p>${esc(msg || 'Seu usuário existe, mas o acesso ao ponto ainda não foi liberado. Avise o Alexandre.')}</p><p class="mini">Conectado como ${esc(((S.store.usuario() || {}).email || '').replace('@anitaparking.app', ''))}</p><button class="btn" data-act="sairFunc">Sair</button></section></main>`;
}

// ---------- sócio com acesso de visualização ----------
const ACOES_LIVRES = new Set(['sairFunc', 'imprimir', 'escSemana', 'portalMes', 'sair', 'anTipo', 'anAplicar', 'detToggle', 'toggleContador', 'tipo', 'excelBaixar', 'exportar', 'copiarSulgas', 'copiarSulgasAberto', 'convCopiar', 'comAbrir', 'comIr', 'comAbrirFunc', 'comTodos', 'nfArq', 'nfFiltro', 'nfPermitir', 'nfIr', 'cxTipo', 'enviarPdf', 'calDia', ...CT.ACOES_LEITURA]);
async function verificarSocio() {
  const so = await S.store.perfilSocio();
  S.socio = so || null;
  if (so && !so.podeEditar) ativarLeitura();
}
function ativarLeitura() {
  if (S.leitura) return;
  S.leitura = true; document.body.classList.add('leitura');
  const bloqueia = () => Promise.reject(new Error('Seu acesso é só de visualização.'));
  for (const m of ['set', 'setMesclando', 'del', 'setHora', 'marcarLido', 'addPonto', 'updPonto', 'delPonto', 'criarAcesso', 'trocarSenha']) if (S.store[m]) S.store[m] = bloqueia;
}
async function montarSeguranca() {
  const box = document.getElementById('cardSeguranca'); if (!box) return;
  const eu = ((S.store.usuario() || {}).email || '').toLowerCase();
  const admins = (S.cfg.admins || []).map((x) => String(x).toLowerCase());
  const log = (await S.store.consulta('logAcessos', [], ['em', 'desc'], 40).catch(() => [])).sort((a, b) => msDe(b.em) - msDe(a.em));
  const aparelho = (ua) => /iphone|ipad/i.test(ua) ? 'iPhone' : /android/i.test(ua) ? ((ua.match(/;\s*([^;)]+)\)\s*AppleWebKit/) || [])[1] || 'Android') : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : 'outro';
  const papelTxt = { admin: '🔑 administrador', socio: '👁 sócio', funcionario: '👷 funcionário', notafiscal: '🧾 notas fiscais', financeiro: '💰 financeiro', bloqueado: '⛔ bloqueado', 'pin-errado': '⚠️ PIN errado' };
  box.innerHTML = `<h3>🔒 Segurança do acesso</h3>
    ${S.alertaRegras ? `<p class="erro">⚠️ <b>As regras do Firebase não estão protegendo os dados.</b> Em ${horaBR(new Date(S.alertaRegras.em).getTime())} o acesso de ${esc(S.alertaRegras.quem)} conseguiu ler dados de administrador. Publique as regras (Equipe → Ponto e acesso → Copiar regras → Firebase → Firestore → Regras → Publicar) e depois toque em <button class="btn link mini" data-act="segLimparAlerta">já publiquei</button>.</p>` : ''}
    <p><b>Administradores</b> <small>só estes e-mails abrem a área de administração, mesmo que algo falhe nas regras do Firebase</small></p>
    ${admins.map((a) => `<div class="item-folha"><span class="fixo-desc">${esc(a)}${a === eu ? ' <small>(você)</small>' : ''}</span>${a === eu ? '' : `<button class="btn link mini perigo" data-act="segTirarAdmin" data-email="${esc(a)}">remover</button>`}</div>`).join('') || '<p class="mini">Nenhum ainda.</p>'}
    <form id="fSegAdmin" class="linha livre"><input type="email" name="email" placeholder="e-mail de outro administrador" required><button class="btn link">Incluir</button></form>
    <p style="margin-top:.8rem"><b>PIN de administrador</b> <small>${S.cfg.adminPin ? '✅ ativo: aparelho novo só entra como administrador com o PIN' : '⚠️ não definido'}</small></p>
    <form id="fSegPin" class="linha livre"><input type="password" name="pin" inputmode="numeric" minlength="4" maxlength="8" placeholder="PIN de 4 a 8 números" required autocomplete="off"><button class="btn">${S.cfg.adminPin ? 'Trocar PIN' : 'Definir PIN'}</button>${S.cfg.adminPin ? '<button type="button" class="btn link mini perigo" data-act="segTirarPin">tirar PIN</button>' : ''}</form>
    <p class="mini">Este aparelho fica liberado. Em qualquer outro celular, mesmo com o seu e-mail e senha, a área de administração só abre com o PIN. Assim, uma senha salva ou vista em outro aparelho não basta.</p>
    <details style="margin-top:.6rem"><summary><b>Últimos acessos</b> <small>${log.length}</small></summary>
      <div class="tab-rol"><table class="tab"><thead><tr><th>Quando</th><th>Usuário</th><th>Entrou como</th><th>Aparelho</th></tr></thead><tbody>
      ${log.map((l) => `<tr class="${l.papel === 'bloqueado' || l.papel === 'pin-errado' ? 'neg' : ''}"><td>${horaBR(l.em)}</td><td>${esc((l.email || '').replace('@anitaparking.app', ''))}</td><td>${papelTxt[l.papel] || esc(l.papel)}${l.motivo ? `<small>${esc(l.motivo)}</small>` : ''}</td><td>${esc(aparelho(l.aparelho || ''))}</td></tr>`).join('') || '<tr><td colspan="4">Nenhum registro ainda.</td></tr>'}
      </tbody></table></div>
      <p class="mini">Se aparecer o seu e-mail entrando por um aparelho que não é o seu, troque a sua senha e defina o PIN.</p></details>`;
  const fa = document.getElementById('fSegAdmin');
  fa.onsubmit = async (ev) => { ev.preventDefault(); const e = String(new FormData(fa).get('email')).trim().toLowerCase(); if (/@anitaparking\.app$/.test(e)) return toast('Contas de funcionário não podem ser administradoras', true); S.cfg.admins = [...new Set([...admins, e])]; await salvarCfg(); toast('Administrador incluído'); montarSeguranca(); };
  const fp = document.getElementById('fSegPin');
  fp.onsubmit = async (ev) => { ev.preventDefault(); const pin = String(new FormData(fp).get('pin')).trim(); if (!/^[0-9]{4,8}$/.test(pin)) return toast('Use de 4 a 8 números', true); const sal = Math.random().toString(36).slice(2) + Date.now().toString(36); S.cfg.adminPin = { sal, hash: await hashTxt(sal + ':' + pin) }; await salvarCfg(); confiarAparelho(eu); toast('PIN definido. Este aparelho já está liberado.'); montarSeguranca(); };
}
async function montarSocios() {
  const box = document.getElementById('listaSocios'); if (!box) return;
  const lista = await S.store.list('socios').catch(() => []);
  box.innerHTML = lista.length ? lista.map((x) => `<div class="item-folha"><span class="fixo-desc"><b>${esc(x.nome || x.id)}</b> · ${esc(x.id)}</span><label class="chk"><input type="checkbox" data-socio-edita="${esc(x.id)}" ${x.podeEditar ? 'checked' : ''}> pode editar</label><button class="btn link mini perigo" data-act="removerSocio" data-email="${esc(x.id)}">remover</button></div>`).join('') : 'Nenhum sócio cadastrado.';
  const fm = document.getElementById('fSocio');
  if (fm) fm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fm), email = String(fd.get('email')).trim().toLowerCase(), senha = String(fd.get('senha')), nome = String(fd.get('nome')).trim();
    fm.querySelector('button').disabled = true;
    let aviso = '';
    try { await S.store.criarAcesso(email, senha); }
    catch (e) { if (/email-already-in-use/.test(e.code || e.message)) aviso = ' (esse e-mail já tinha conta: ele entra com a senha que já usa)'; else { fm.querySelector('button').disabled = false; return toast('Não consegui criar: ' + e.message, true); } }
    await S.store.set('socios', email, { nome, email, podeEditar: false, criado: new Date().toISOString() });
    toast(`Sócio cadastrado: ${nome}${aviso}`); fm.reset(); fm.querySelector('button').disabled = false; montarSocios();
  };
}
async function salvarCfg() { const meu = copia(S.cfg); await S.store.setMesclando('config', 'app', lido.cfg, meu); lido.cfg = meu; agendarPortal(); }
async function salvarFunc(f) { const meu = copia(f); await S.store.setMesclando('funcionarios', f.id, lido.funcs[f.id], meu); lido.funcs[f.id] = meu; }
async function salvarFrota() { await S.store.set('frota', 'lista', { veiculos: S.frota }); }

const CFG_PADRAO = {
  vigencia: '2026-12-01',
  faixasDia: [{ min: 3, pct: 4.5, nome: 'Meta 1' }, { min: 8, pct: 5, nome: 'Meta 2' }, { min: 10, pct: 5.25, nome: 'Meta 3' }],
  sabadoMin: 2, sabadoPct: 4.5,
  faixasMes: [{ min: 140, valor: 50 }, { min: 160, valor: 60 }, { min: 200, valor: 80 }, { min: 240, valor: 100 }],
  presencaMin: 80, sulgasValor: 50.98, impostoPct: 6, metaDia: 10,
  precos: [39.9, 44.9, 54.9, 64.9, 69.9, 74.9, 79.9, 89.9].map((v) => ({ nome: brl(v), valor: v })),
  despesasFixas: [],
};
const CATEGORIAS_PADRAO = () => [
  { id: 'produtos', nome: 'Produtos de lavagem' }, { id: 'manutencao', nome: 'Manutenção e consertos' },
  { id: 'aluguel', nome: 'Aluguel / IPTU / Água' }, { id: 'luz', nome: 'Energia / Internet / Telefone' },
  { id: 'contador', nome: 'Contador' }, { id: 'software', nome: 'Software' },
  { id: 'prolabore', nome: 'Pró-labore / retiradas' }, { id: 'outros', nome: 'Outros' },
];
const PAGAMENTOS_PADRAO = () => C.PAGAMENTOS.map(([k, nome]) => ({ k, nome, ativo: k !== 'papel', detalhar: k === 'mens' }));

async function carregarBase() {
  S.cfg = { ...CFG_PADRAO, ...((await S.store.get('config', 'app')) || {}) };
  if (!Array.isArray(S.cfg.pagamentos) || !S.cfg.pagamentos.length) S.cfg.pagamentos = PAGAMENTOS_PADRAO();
  if (!Array.isArray(S.cfg.categorias) || !S.cfg.categorias.length) S.cfg.categorias = CATEGORIAS_PADRAO();
  for (const c of CATS_FOLHA) if (!S.cfg.categorias.some((x) => x.id === c.id)) S.cfg.categorias.push(c);
  S.cfg.fornecedores = S.cfg.fornecedores || [];
  try { S.alertaRegras = await S.store.get('alertas', 'regras'); } catch (e) { S.alertaRegras = null; }
  S.cfg.materiais = S.cfg.materiais || [];
  if (S.cfg.categorias.some((c) => c.id === 'prolabore')) for (const f of S.cfg.despesasFixas || []) if (!f.cat && /\balex\b/i.test(f.desc || '')) f.cat = 'prolabore';
  lido.cfg = copia(S.cfg);
  S.funcs = await S.store.list('funcionarios');
  lido.funcs = Object.fromEntries(S.funcs.map((f) => [f.id, copia(f)]));
  S.frota = ((await S.store.get('frota', 'lista')) || {}).veiculos || [];
  S.meses = {}; S.extratoMeses = null;
  await CT.carregarReais(S.store);
  await CT.sincronizar();
  S.acessos = await S.store.list('equipeAcesso').catch(() => []);
}

// ---------- inicialização ----------
// decide quem entrou. Nunca cai no modo administrador "por padrão": o administrador é confirmado no servidor.
// devolve 'admin' (ou o perfil financeiro, S.fin) quando a tela de administração pode abrir; nos outros casos já abriu a tela certa
async function decidirPerfil() {
  const email = ((S.store.usuario() || {}).email || '').toLowerCase();
  let perfil;
  try { perfil = await S.store.perfil(); }
  catch (e) { return telaSemConexao(); }
  if (perfil && perfil.funcId) { S.store.registrarAcesso('funcionario', { funcId: perfil.funcId }); sondarRegras('funcionario ' + perfil.funcId); iniciarFuncionario(perfil); return 'func'; }
  if (ehContaFuncionario()) { telaSemAcessoFunc(); return 'nada'; }
  let pnf = null; try { pnf = await S.store.perfilNF(); } catch (e) { return telaSemConexao(); }
  if (pnf && pnf.financeiro === true) {
    const ok = await S.store.confirmarAdmin(); // as regras do Firebase já deixam? (true / false / null sem conexão)
    if (ok === null) return telaSemConexao();
    if (ok) { S.fin = true; S.nfPerfil = pnf; S.store.registrarAcesso('financeiro'); return 'admin'; }
  }
  if (pnf) { S.store.registrarAcesso('notafiscal'); sondarRegras('perfil nota fiscal'); iniciarNF(pnf); return 'nf'; }
  try { await verificarSocio(); } catch (e) { return telaSemConexao(); }
  if (S.store.modo !== 'firebase') return 'admin';
  const ok = await S.store.confirmarAdmin();
  let conhecidos = []; try { conhecidos = JSON.parse(localStorage.getItem('anita.admins') || '[]'); } catch (e) { /* vazio */ }
  if (ok === null) {
    if (conhecidos.includes(email) && aparelhoConfiavel(email)) return 'admin'; // sem internet, mas já confirmado neste aparelho
    telaSemConexao(); return 'nada';
  }
  if (ok === false) { S.store.registrarAcesso('bloqueado'); telaSemAcessoFunc('Este usuário não tem acesso ao app. Fale com o Alexandre.'); return 'nada'; }
  // 2ª barreira, que não depende das regras do Firebase: só entra quem está na lista de administradores do app (ou é sócio)
  let cfg = null; try { cfg = await S.store.lerServidor('config', 'app'); } catch (e) { cfg = null; }
  const admins = ((cfg && cfg.admins) || []).map((x) => String(x).toLowerCase());
  if (!S.socio) {
    if (!admins.length && !ehContaFuncionario()) { // primeira vez: quem está entrando agora passa a ser o administrador
      try { await S.store.set('config', 'app', { ...(cfg || {}), admins: [email] }); admins.push(email); } catch (e) { /* segue */ }
    }
    if (!admins.includes(email)) { S.store.registrarAcesso('bloqueado', { motivo: 'fora da lista de administradores' }); telaSemAcessoFunc('Este usuário não tem acesso de administrador. Fale com o Alexandre.'); return 'nada'; }
  }
  // 3ª barreira: aparelho novo precisa do PIN de administrador (protege contra senha salva ou vista em outro celular)
  if (cfg && cfg.adminPin && !aparelhoConfiavel(email)) { const certo = await pedirPinAdmin(cfg.adminPin, email); if (!certo) return 'nada'; }
  if (!conhecidos.includes(email)) localStorage.setItem('anita.admins', JSON.stringify([...conhecidos, email]));
  S.store.registrarAcesso(S.socio ? 'socio' : 'admin');
  return 'admin';
}
// ---------- PIN de administrador por aparelho ----------
async function hashTxt(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function aparelhoConfiavel(email) { try { return (JSON.parse(localStorage.getItem('anita.aparelhoAdmin') || '[]')).includes(email); } catch (e) { return false; } }
function confiarAparelho(email) { try { const l = JSON.parse(localStorage.getItem('anita.aparelhoAdmin') || '[]'); if (!l.includes(email)) l.push(email); localStorage.setItem('anita.aparelhoAdmin', JSON.stringify(l)); } catch (e) { /* sem armazenamento */ } }
function pedirPinAdmin(pin, email) {
  return new Promise((ok) => {
    let tentativas = 0;
    $app.innerHTML = `<div class="login"><img class="logo-login" src="icons/logo.png" alt=""><h1>Aparelho novo</h1>
      <form id="fPin" class="card"><p>Você entrou como <b>${esc(email)}</b>, que é administrador. Para usar este aparelho, digite o <b>PIN de administrador</b>.</p>
      <label>PIN<input type="password" name="pin" inputmode="numeric" autocomplete="off" required></label><p class="erro" id="pinErro" hidden></p>
      <button class="btn grande">Confirmar</button></form><button class="btn link" data-act="sairFunc">Não sou eu · sair</button></div>`;
    const fm = document.getElementById('fPin');
    fm.onsubmit = async (ev) => {
      ev.preventDefault();
      const h = await hashTxt(pin.sal + ':' + String(new FormData(fm).get('pin')).trim());
      if (h === pin.hash) { confiarAparelho(email); ok(true); return; }
      tentativas++; S.store.registrarAcesso('pin-errado');
      if (tentativas >= 3) { await S.store.sair(); location.reload(); ok(false); return; }
      const e = document.getElementById('pinErro'); e.hidden = false; e.textContent = `PIN incorreto (${3 - tentativas} tentativa${3 - tentativas === 1 ? '' : 's'}).`;
    };
  });
}
// sonda: se um funcionário consegue ler a configuração do administrador, as regras do Firebase não estão publicadas.
// Nesse caso deixa um alerta para o administrador ver (só é possível gravar justamente porque as regras estão abertas).
async function sondarRegras(quem) {
  if (S.store.modo !== 'firebase') return;
  try { await S.store.lerServidor('config', 'app'); } catch (e) { return; } // bloqueado = regras ok
  try { await S.store.set('alertas', 'regras', { quem, em: new Date().toISOString() }); } catch (e) { /* sem alerta */ }
}
function telaSemConexao() {
  $app.innerHTML = `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Estacionamento Anita</b></span></div></header>
  <main><section class="card"><h3>Sem conexão</h3><p>Não consegui confirmar o seu acesso agora. Confira a internet e tente de novo.</p><button class="btn" onclick="location.reload()">Tentar de novo</button> <button class="btn link" data-act="sairFunc">Sair</button></section></main>`;
  return 'nada';
}
async function iniciar() {
  window.__anitaOk = true;
  const embutido = noBaquiano();
  if (embutido) antesDeSair(() => Promise.all(Object.keys(S.pendente).filter((mk) => S.pendente[mk]).map(gravarMes)));
  S.store = criarStore(embutido);
  $app.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    let logado = await S.store.init();
    if (embutido) {
      const token = await esperarEntrada();
      if (!token) return avisar('anita:falhou');
      try { await S.store.entrarComToken(token); logado = true; } catch (e) { console.error(e); return avisar('anita:falhou'); }
      avisar('anita:dentro');
    }
    if (S.store.modo === 'firebase' && !logado) return telaLogin(S.store.sessaoExpirou ? 'Sua sessão expirou (a senha pode ter sido trocada). Entre de novo.' : '');
    if ((await decidirPerfil()) !== 'admin') return;
  } catch (e) {
    $app.innerHTML = `<div class="card"><h2>Não consegui conectar ao Firebase</h2><p>${esc(e.message)}</p>
      <button class="btn" data-act="desconectar">Voltar ao modo local</button></div>`;
    return;
  }
  try { await carregarBase(); atualizarPortaisAoAbrir(); }
  catch (e) { S.rota = 'ajustes'; $app.innerHTML = moldura(ehPermissao(e) ? telaErroPermissao(e) : `<div class="card erro">Erro ao carregar: ${esc(e.message)}</div>`); return; }
  window.addEventListener('hashchange', rotear);
  rotear(); if (S.fin) vigiarPedidosNF();
}

function telaLogin(erro) {
  $app.innerHTML = `<div class="login">
    <img class="logo-login" src="icons/logo.png" alt="Anita Parking"><h1>Estacionamento Anita</h1>
    <form id="fLogin" class="card">
      <label>E-mail ou usuário<input type="text" name="email" autocomplete="username" autocapitalize="none" required></label>
      <label>Senha<input type="password" name="senha" autocomplete="current-password" required></label>
      ${erro ? `<p class="erro">${esc(erro)}</p>` : ''}
      <button class="btn grande">Entrar</button>
    </form>
    <button class="btn link" data-act="desconectar">Usar sem Firebase (modo local)</button></div>`;
  document.getElementById('fLogin').onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    try {
      await S.store.entrar(P.emailDeUsuario(fd.get('email')), fd.get('senha'));
    } catch (e) { return telaLogin('E-mail ou senha incorretos.'); }
    try {
      if ((await decidirPerfil()) !== 'admin') return;
      await carregarBase(); atualizarPortaisAoAbrir(); window.addEventListener('hashchange', rotear); rotear(); if (S.fin) vigiarPedidosNF();
    }
    catch (e) { $app.innerHTML = moldura(`<div class="card erro">Erro ao carregar: ${esc(e.message)}</div>`); }
  };
}

// ---------- perfil financeiro (S.fin): vê e edita o financeiro; o lançamento do dia só é consulta ----------
// Os mesmos limites estão nas regras do Firebase (REGRAS_FIRESTORE); aqui é só para a tela não oferecer o que seria recusado.
const FIN_EDITA = ['nfs', 'pendentes', 'emitidas', 'mes', 'analise', 'equipe', 'demo', 'pagtopdf', 'despesas', 'contas', 'extrato'];
const FIN_CONSULTA = ['hoje', 'sulgas', 'sulgaspdf', 'convpdf'];

// ---------- roteamento ----------
async function rotear() {
  if (S.verComo && !(location.hash || '').startsWith('#/')) return; // âncoras dentro da tela do funcionário
  if (S.verComo && S.verComo.tipo === 'nf' && !(location.hash || '').startsWith('#/vercomo/') && !(location.hash || '').startsWith('#/equipe')) { await telaNF(); return; }
  if (S.verComo && (S.verComo.tipo === 'f' || ((location.hash || '').startsWith('#/equipe') && S.verComo.tipo === 'nf')) && !(location.hash || '').startsWith('#/vercomo/')) restaurarVerComo();
  document.title = 'Estacionamento Anita';
  const [, rota = 'hoje', a, b] = (location.hash || (S.fin ? '#/nfs' : '#/hoje')).split('/');
  if (S.fin) {
    if (![...FIN_EDITA, ...FIN_CONSULTA].includes(rota)) { location.hash = '#/nfs'; return; }
    S.leitura = FIN_CONSULTA.includes(rota); document.body.classList.toggle('leitura', S.leitura);
  }
  S.rota = rota;
  esquecerAntigos();
  try {
    if (S.fin && ['nfs', 'pendentes', 'emitidas'].includes(rota)) await telaNF();
    else if (rota === 'hoje') await telaDia(a || hojeISO());
    else if (rota === 'mes') await telaMes(a || mkDe(hojeISO()));
    else if (rota === 'equipe') await telaEquipe(a || mkDe(hojeISO()));
    else if (rota === 'demo') await telaDemo(a, b);
    else if (rota === 'cct') await telaCCT();
    else if (rota === 'ferias') await telaFerias();
    else if (rota === 'comunicados') await telaComunicados();
    else if (rota === 'nfs') await telaNFAdmin(a);
    else if (rota === 'compras') await telaComprasAdmin();
    else if (rota === 'caixa') await telaCaixaAdmin(a);
    else if (rota === 'ponto') await telaPontoEquipe(a || mkDe(hojeISO()));
    else if (rota === 'banco') await telaBanco(a || mkDe(hojeISO()));
    else if (rota === 'verificar') await telaVerificar(a || somaMes(mkDe(hojeISO()), -1));
    else if (rota === 'vercomo') await telaVerComo(a);
    else if (rota === 'calendario') await telaCalendario(a || (mkDe(hojeISO()) < '2027-01' ? '2027-01' : mkDe(hojeISO())));
    else if (rota === 'escala') await telaEscala(a || (mkDe(hojeISO()) < '2027-01' ? '2027-01' : mkDe(hojeISO())));
    else if (rota === 'sulgas') { if (a) await telaSulgas(a); else await telaSulgasAberto(); }
    else if (rota === 'despesas') await telaDespesas(a || mkDe(hojeISO()));
    else if (rota === 'contas') await CT.telaContas();
    else if (rota === 'extrato') await CT.telaExtrato(a);
    else if (rota === 'convpdf') await telaConvPdf(a);
    else if (rota === 'sulgaspdf') await telaSulgasPdf(a || 'aberto');
    else if (rota === 'pagtopdf') await telaPagtoPdf(a || somaMes(mkDe(hojeISO()), -1));
    else if (rota === 'analise') await telaAnalise(a || 'mes', b || `${mkDe(hojeISO())}-01`);
    else if (rota === 'ajustes') await telaAjustes();
    else location.hash = '#/hoje';
  } catch (e) { console.error(e); $app.innerHTML = moldura(ehPermissao(e) ? telaErroPermissao(e) : `<div class="card erro">Erro: ${esc(e.message)}${e.caminho ? ` <small>(${esc(e.caminho)})</small>` : ''}</div>`); }
  window.scrollTo(0, 0);
}

const NAV_FIN = [['nfs', '📑', 'Notas'], ['mes', '📊', 'Mês'], ['analise', '📈', 'Análise'], ['equipe', '👥', 'Folha'], ['despesas', '🧾', 'Despesas'], ['sulgas', '🚐', 'Sulgás']];
function moldura(corpo, titulo) {
  const r = S.rota;
  const nav = [['hoje', '📝', 'Hoje'], ['mes', '📊', 'Mês'], ['analise', '📈', 'Análise'], ['equipe', '👥', 'Equipe'], ['despesas', '🧾', 'Despesas'], ['sulgas', '🚐', 'Sulgás'], ['nfs', '📑', 'NF'], ['compras', '🛒', 'Compras']];
  if (S.fin) nav.splice(0, nav.length, ...NAV_FIN);
  return `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Estacionamento Anita</b>${titulo ? `<small>${titulo}</small>` : ''}${S.store && S.store.modo === 'firebase' && S.store.usuario() ? `<small class="quem">👤 ${esc(S.store.usuario().email || '')}</small>` : ''}</span></div><span class="topo-dir">${S.leitura ? '<span class="tag-leitura">👁 visualização</span>' : ''}<span id="status" class="status">${S.store.modo === 'local' ? 'modo local' : ''}</span>${S.fin ? '<button class="btn link claro" data-act="sairFunc">Sair</button>' : `<a href="#/ajustes" class="engrenagem ${r === 'ajustes' ? 'ativo' : ''}" aria-label="Ajustes">⚙️</a>`}</span></header>
  <main>${S.alertaRegras && !S.socio && !S.fin ? '<a class="alerta-regras" href="#/ajustes">⚠️ As regras de segurança do Firebase não estão publicadas: funcionários conseguem ver dados de administrador. Toque para ver como resolver.</a>' : ''}${corpo}</main>
  ${navHTML(nav, r)}`;
}
const navHTML = (nav, r) => `<nav class="nav">${nav.map(([k, i, t]) => `<a href="#/${k}" class="${r === k || ((r === 'demo' || r === 'cct' || r === 'ponto' || r === 'escala' || r === 'calendario' || r === 'banco' || r === 'verificar' || r === 'ferias' || r === 'comunicados') && k === 'equipe') || ((r === 'contas' || r === 'extrato') && k === 'despesas') || ((r === 'pendentes' || r === 'emitidas') && k === 'nfs') ? 'ativo' : ''}"><span>${i}</span>${t}</a>`).join('')}</nav>`;

// ---------- TELA: dia ----------
async function telaDia(iso) {
  if (S.ctxDia && S.ctxDia.iso !== iso) { S.abrirPlanilha = false; }
  if (S.ctxDia && S.ctxDia.iso !== iso) { S.detAberto = null; if (S.pendente[S.ctxDia.mk]) gravarMes(S.ctxDia.mk).catch(() => {}); }
  const mk = mkDe(iso), dd = iso.slice(8);
  const M = await mes(mk);
  S.ctxDia = { iso, mk, dd };
  if (!S.leitura) { const d0 = M.dias[dd]; if (d0 && d0.convSab && d0.convSab.res && d0.convSab.res.regra !== cfgConv().regra && !(S.cfg.convSab || {}).regraRevista) await gravarConvenio(iso, d0.convSab.carros, { arquivo: d0.convSab.arquivo, ignorados: d0.convSab.ignorados }); }
  const dia = M.dias[dd] || {};
  const nova = C.regraNova(iso, S.cfg);
  const p = C.premioDia(dia, iso, S.cfg);
  const prox = nova ? C.proximaFaixa(p.contados, iso, S.cfg) : null;
  // formulário de totais só para dias da planilha que já têm lavagens contadas; o resto lança carro a carro
  const legadoAgregado = !!(dia.pagas || dia.valor || dia.cort || dia.sulgas);
  const pres = C.presencaDia(M.dias[dd] || (C.ehSabado(iso) ? null : {}), iso, S.funcs, (M.folhaLegado || []).map((e) => e.id), S.cfg);
  const funcs = funcsAtivos(iso);
  for (const id of Object.keys(pres)) if (!funcs.find((f) => f.id === id)) { const f = S.funcs.find((x) => x.id === id); if (f) funcs.push(f); }
  const lav = Array.isArray(dia.lav) ? dia.lav : [];
  // quem está de férias não recebe a premiação do dia: a parte dele é dividida entre os que trabalharam
  const presDia = Object.values(pres).filter((x) => x === 'T').length, nFerDia = nova && presDia ? C.feriasQueTrabalhariam(iso, pres, S.funcs, S.cfg) : 0;
  const fatorFer = (pp) => (nFerDia ? C.r2(pp.porPessoa * (presDia + nFerDia) / presDia) : pp.porPessoa);
  const metaDia = Number(S.cfg.metaDia) || 10;
  const prog = Math.min(100, (p.contados / metaDia) * 100);

  const corpo = `
  <div class="navdata">
    <a class="btn ic" href="#/hoje/${somaDias(iso, -1)}">‹</a>
    <label class="datapick"><b>${SEM[C.diaSemana(iso)]}</b> ${dataBR(iso)}<input type="date" value="${iso}" data-act="irData"></label>
    <a class="btn ic" href="#/hoje/${somaDias(iso, 1)}">›</a>
  </div>
  <div class="sublinha">${iso !== hojeISO() ? `<a class="hojelink" href="#/hoje/${hojeISO()}">voltar para hoje</a>` : '<span></span>'}
    ${C.ehDomingo(iso) || C.ehSabado(iso) ? '' : `<label class="chk feriado"><input type="checkbox" data-act="feriado" ${dia.feriado ? 'checked' : ''}> Feriado</label>`}</div>

  <section class="card destaque nivel${p.faixa.nivel}">
    <div class="placar">
      <div><span class="grande">${p.contados}</span><small>veículos contados</small></div>
      <div><span class="grande">${brl(fatorFer(p))}</span><small>prêmio por pessoa${nova ? '' : ' · regra antiga'}${nFerDia ? ` · inclui a parte de ${nFerDia} de férias` : ''}</small></div>
    </div>
    ${nova ? `<div class="barra"><i style="width:${prog}%"></i><em style="left:${(3 / metaDia) * 100}%"></em><em style="left:${(8 / metaDia) * 100}%"></em></div>
    <p class="faixa"><b>${esc(p.faixa.nome)}</b>${p.faixa.pct ? ` · ${pct(p.faixa.pct)} de ${brl(p.base)}` : ''}${prox ? ` · faltam <b>${prox.faltam}</b> para ${pct(prox.pct)}` : (p.faixa.nivel >= 3 ? ' · meta da equipe batida! 🎉' : '')}</p>`
    : `<p class="faixa">${p.antiga ? `<b>Regra antiga</b> · ${pct(p.antiga.pct)} de ${brl(p.valorPagas)} = ${brl(p.antiga.lav)}${p.antiga.sul ? ` + Sulgás ${brl(p.antiga.sul)}` : ''}${p.pagas <= ((S.cfg.regraAntiga || {}).limite || 7) ? ` · com ${((S.cfg.regraAntiga || {}).limite || 7) + 1} pagas sobe para ${((S.cfg.regraAntiga || {}).limite || 7) + 1}%` : ''}` : 'Regra antiga (valor importado da planilha)'}</p>
       <p class="mini">Regulamento novo a partir de ${dataBR(S.cfg.vigencia)}. Pela regra nova seria ${brl(C.premioDiaNova(dia, iso, S.cfg))}.</p>`}
    <p class="mini">Pagas ${p.pagas} · Cortesias ${p.cort} · Sulgás ${p.sulgas}${p.retornos ? ` · Retornos ${p.retornos} (não contam)` : ''} · Lavagens pagas ${brl(p.valorPagas)}</p>
  </section>

  ${legadoAgregado ? `
  <section class="card planilha">
    <details ${S.abrirPlanilha ? 'open' : ''} data-planilha><summary><b>Da planilha:</b> ${dia.pagas || 0} pagas (${brl(dia.valor)}) · ${dia.cort || 0} cortesias · ${dia.sulgas || 0} Sulgás <small>tocar para corrigir</small>
      ${dia.precos ? `<div class="composicao">${Object.entries(dia.precos).sort((a, b) => b[0] - a[0]).map(([v, n]) => `<span>${n}× ${esc(((S.cfg.precos || []).find((p) => Math.abs(p.valor - v) < 0.005) || {}).nome || brl(Number(v)))}</span>`).join('')}</div>` : ''}</summary>
    <div class="grade2">
      <label>Pagas<input inputmode="numeric" data-campo="pagas" value="${dia.pagas || ''}"></label>
      <label>Valor das pagas<input inputmode="decimal" data-campo="valor" value="${fmtN(dia.valor)}"></label>
      <label>Cortesias<input inputmode="numeric" data-campo="cort" value="${dia.cort || ''}"></label>
      <label>Sulgás<input inputmode="numeric" data-campo="sulgas" value="${dia.sulgas || ''}"></label>
    </div>
    <p class="mini">Lavagens lançadas abaixo somam a estes totais. Para lançar tudo carro a carro, zere os campos.</p></details>
  </section>` : ''}
  <section class="card">
    <h3>Lançar lavagem${legadoAgregado ? ' <small>além das da planilha</small>' : ''}</h3>
    <div class="seg" role="tablist">${['paga', 'cortesia', 'sulgas', 'retorno'].map((t) => `<button data-act="tipo" data-t="${t}" class="${S.tipoSel === t ? 'on t-' + t : ''}">${C.TIPOS[t].nome}</button>`).join('')}</div>
    ${S.tipoSel === 'sulgas' ? `
      <div class="linha"><input id="ticketSul" inputmode="numeric" placeholder="Nº do ticket" autocomplete="off" style="max-width:8.5rem"><input id="placaSul" list="frotaList" placeholder="Placa do veículo Sulgás" autocapitalize="characters" autocomplete="off">
      <button class="btn" data-act="addSulgas">+ Sulgás ${brl(S.cfg.sulgasValor)}</button></div>
      <p id="infoPlaca" class="mini">Digite a placa: o motorista cadastrado aparece aqui.</p>
      <div id="novoMot" hidden>
        <div class="linha"><input id="motSul" list="motList" placeholder="Motorista desta lavagem" autocomplete="off"><input id="modSul" placeholder="Modelo (opcional)" style="max-width:8rem"></div>
        <label class="chk mini" id="motPadraoBox" hidden><input type="checkbox" id="motPadrao"> salvar como motorista padrão desta placa</label>
      </div>
      <datalist id="motList">${[...new Set(S.frota.map((v) => v.nome).filter(Boolean))].sort().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <datalist id="frotaList">${S.frota.map((v) => `<option value="${esc(v.placa)}">${esc(v.nome || '')} ${esc(v.modelo || '')}</option>`).join('')}</datalist>`
    : `${S.tipoSel === 'cortesia' ? `<div class="linha cort"><input id="cortNome" list="cortList" placeholder="Quem recebeu a cortesia?" autocomplete="off" value="${esc(S.cortNome || '')}"></div>
      <datalist id="cortList">${((S.cfg.nomes || {}).cortesia || []).map((m) => `<option value="${esc(m.nome)}">`).join('')}</datalist>
      <p class="mini">Escreva o nome e toque no serviço feito.</p>` : ''}
      ${tabelaPrecos()}
      ${S.tipoSel === 'paga' ? `<div class="linha"><input id="outroValor" inputmode="decimal" placeholder="Outro valor (com desconto)"><button class="btn" data-act="addOutro">+ Adicionar</button></div>` : `<p class="mini">${S.tipoSel === 'cortesia' ? 'Cortesia conta como carro, mas entra com valor zero.' : 'Retorno (refeito por reclamação) não conta para meta nem para a base.'}</p>`}`}
    ${lav.length ? `<ol class="lavs">${lav.map((l, i) => `<li class="t-${l.t}"><span>${C.TIPOS[l.t].nome}${l.fat ? ' <span class="tag">cobrada</span>' : ''}${l.ticket ? ' · tk ' + esc(l.ticket) : ''}${l.placa ? ' · ' + esc(l.placa) : ''}${l.t === 'sulgas' && (l.mot || motoristaDe(l.placa)) ? ' · <b class="mot">' + esc(l.mot || motoristaDe(l.placa)) + '</b>' : ''}${l.cliente ? ' · <b class="mot">' + esc(l.cliente) + '</b>' : ''}${l.desc ? ' · ' + esc(l.desc) : ''}</span><b>${l.t === 'paga' || l.t === 'sulgas' ? brl(l.v) : '—'}</b>${l.t === 'sulgas' ? `<button class="x" data-act="editSul" data-i="${i}" aria-label="editar">✎</button>` : l.t === 'cortesia' ? `<button class="x" data-act="editCort" data-i="${i}" aria-label="editar">✎</button>` : ''}<button class="x" data-act="delLav" data-i="${i}" aria-label="remover">✕</button></li>`).join('')}</ol>` : (legadoAgregado ? '' : '<p class="vazio">Nenhuma lavagem lançada neste dia.</p>')}
  </section>

  <section class="card">
    <h3>Caixa do dia <small>${brl(p.receita)} · estacionamento ${brl(p.estacionamento)}</small></h3>
    <div class="grade2">${camposDoDia(dia).map((c) => campoCaixa(c, dia)).join('')}</div>
    ${S.detAberto && campos().some((c) => c.k === S.detAberto && c.detalhar) ? blocoDet(dia, S.detAberto) : ''}
  </section>

  ${C.ehDomingo(iso) && !funcs.length ? '' : `
  <section class="card">
    <h3>Equipe do dia</h3>
    <p class="mini">Prêmio diário só para quem trabalhou (T). F = falta, J = férias/atestado/afastamento, – = folga.</p>
    ${funcs.map((f) => `<div class="pres"><span>${esc(f.nome)}<small>${esc(f.funcao || '')}</small></span><div class="seg mini">${['T', 'F', 'J', 'X'].map((s) => `<button data-act="pres" data-id="${f.id}" data-s="${s}" class="${(pres[f.id] || 'X') === s ? 'on s-' + s : ''}">${C.PRESENCA[s].curto}</button>`).join('')}</div></div>`).join('')}
  </section>`}

  ${C.ehSabado(iso) || dia.feriado || dia.convSab ? blocoConvenio(dia, iso) : ''}

  <section class="card">
    <h3>Observações</h3>
    <textarea data-campo="obs" rows="2" placeholder="Mensalista novo, ocorrência, etc.">${esc(dia.obs || '')}</textarea>
  </section>`;
  $app.innerHTML = moldura(corpo + barraSalvar(mk), 'Lançamento do dia');
  S.ctxDia = { iso, mk, dd };
}

// ---------- convênio de sábados/feriados ----------
const cfgConv = () => { const c = { ...V.CONV_PADRAO, ...(S.cfg.convSab || {}) }; if (!S.cfg.convSab || !S.cfg.convSab.regraRevista) { c.regra = 'periodo'; } return c; };
function blocoConvenio(dia, iso) {
  const c = cfgConv(), cv = dia.convSab;
  if (!cv) return `<section class="card conv"><h3>Convênio ${esc(c.nome)}</h3>
    <p class="mini">Suba o relatório do sistema do estacionamento (Excel, CSV) ou cole o texto copiado da tela. O app separa os carros com "${esc(c.filtro)}" na tabela de preço e calcula as vagas por hora.</p>
    <label class="btn arquivo">📄 Subir relatório<input type="file" id="convArq" accept=".xlsx,.xls,.csv,.txt,.htm,.html" hidden></label>
    <details><summary class="mini">ou colar o texto</summary><textarea id="convTxt" rows="5" placeholder="Cole aqui as linhas copiadas do relatório (com o cabeçalho)"></textarea><button class="btn" data-act="convColar">Calcular</button></details>
  </section>`;
  const r = cv.res, mudou = ['valorDia', 'vagas', 'valorExtra', 'regra'].some((k) => String(r.cfg[k]) !== String(c[k]));
  const maxH = Math.max(c.vagas, ...r.horas.map((h) => h.max));
  return `<section class="card conv"><h3>Convênio ${esc(c.nome)} <small>${brl(r.total)}</small></h3>
    <div class="placar conv-placar"><div><span class="grande">${r.carros}</span><small>carros do convênio</small></div><div><span class="grande">${r.pico}</span><small>pico simultâneo${r.momentoPico ? ' às ' + r.momentoPico : ''}</small></div><div><span class="grande ${r.extras ? 'neg' : ''}">${r.extras}</span><small>carros extras</small></div></div>
    <div class="horas">${r.horas.map((h) => `<div class="hbar ${h.max > r.cfg.vagas ? 'acima' : ''}" title="${h.rotulo}: ${h.max} simultâneos"><i style="height:${(h.max / maxH) * 100}%"></i><b>${h.max}</b><small>${h.rotulo}</small></div>`).join('')}<em style="bottom:${(r.cfg.vagas / maxH) * 100}%"><span>${r.cfg.vagas} vagas</span></em></div>
    <table class="tab desp"><tbody>
      <tr><td>Valor do dia (até ${r.cfg.vagas} vagas simultâneas)</td><td class="r">${brl(r.valorDia)}</td></tr>
      <tr><td>Extras: ${r.extras} × ${brl(r.cfg.valorExtra)} <small>${esc(V.REGRAS[r.regra] || r.regra)}</small></td><td class="r">${brl(r.valorExtras)}</td></tr>
      <tr class="tot"><td>Total a cobrar</td><td class="r">${brl(r.total)}</td></tr>
    </tbody></table>
    <p class="mini">Período considerado: ${esc(r.cfg.inicio || c.inicio)} às ${esc(r.cfg.fechamento || c.fechamento)}${r.fora ? ` · ${r.fora} carro(s) fora do período não contam` : ''}${(r.momentosExtra || []).length ? ` · passou das ${r.cfg.vagas} vagas às ${r.momentosExtra.join(', ')}` : ''}.</p>
    ${r.semSaida ? `<p class="mini alerta">${r.semSaida} carro(s) sem horário de saída: considerados até ${esc(c.fechamento)}.</p>` : ''}
    ${mudou ? `<p class="mini alerta">Os valores do convênio mudaram em Ajustes depois deste cálculo. <button class="btn link mini" data-act="convRecalc">Recalcular</button></p>` : ''}
    <p class="mini">Lançado em Convênios no caixa do dia. Arquivo: ${esc(cv.arquivo || 'texto colado')}${cv.ignorados ? ` · ${cv.ignorados} linha(s) de outras tabelas ignoradas` : ''}.</p>
    <details><summary class="mini">Ver os ${r.carros} carros</summary><table class="tab"><tbody>${[...cv.carros].sort((a, b) => a.e - b.e).map((x) => `<tr><td>${esc(x.placa)}</td><td>${V.fmtHora(x.e)} → ${x.s == null ? '?' : V.fmtHora(Math.min(x.s, 1439))}</td><td><small>${esc(x.ticket || '')}</small></td></tr>`).join('')}</tbody></table></details>
    <div class="linha"><a class="btn pdfbtn" href="#/convpdf/${iso}">📄 PDF para o parceiro</a><label class="btn arquivo">Trocar relatório<input type="file" id="convArq" accept=".xlsx,.xls,.csv,.txt,.htm,.html" hidden></label><button class="btn link perigo" data-act="convRemover">Remover</button></div>
  </section>`;
}

// ---------- PDF do convênio (página para imprimir / salvar em PDF) ----------
function folhaConvDia(iso, dia) {
  const cv = dia.convSab, r = cv.res, c = cfgConv();
  const extra = new Set(r.placasExtra || []);
  const maxH = Math.max(r.cfg.vagas, ...r.horas.map((h) => h.max), 1);
  const perm = (x) => x.s == null ? '—' : (() => { const m = Math.round(Math.min(x.s, 1439) - x.e); return `${Math.floor(m / 60)}h${C.pad(m % 60)}`; })();
  return `<section class="pdf-pag">
    <header class="pdf-cab"><div class="pdf-marca"><img src="icons/logo.png" alt=""><div><b>ANITA PARKING ESTACIONAMENTO LTDA.</b><small>CNPJ 29.215.496/0001-00 · Porto Alegre/RS</small></div></div><div class="pdf-tit">Convênio ${esc(c.nome)}<small>${C.ehSabado(iso) ? 'Sábado' : 'Feriado'}, ${dataBR(iso)}</small></div></header>
    <div class="pdf-resumo">
      <div><span>${r.carros}</span><small>carros do convênio</small></div>
      <div><span>${r.pico}</span><small>pico simultâneo${r.momentoPico ? ' (' + r.momentoPico + ')' : ''}</small></div>
      <div><span>${r.extras}</span><small>carros extras</small></div>
      <div class="tot"><span>${brl(r.total)}</span><small>total do dia</small></div>
    </div>
    <table class="pdf-tab conta"><tbody>
      <tr><td>Valor do dia (até ${r.cfg.vagas} vagas simultâneas, das ${esc(r.cfg.inicio || c.inicio)} às ${esc(r.cfg.fechamento || c.fechamento)})</td><td>${brl(r.valorDia)}</td></tr>
      <tr><td>Carros extras: ${r.extras} × ${brl(r.cfg.valorExtra)}${(r.momentosExtra || []).length ? ` (passou das ${r.cfg.vagas} vagas às ${r.momentosExtra.join(', ')})` : ''}</td><td>${brl(r.valorExtras)}</td></tr>
      <tr class="t"><td>Total a pagar</td><td>${brl(r.total)}</td></tr>
    </tbody></table>
    <h4>Carros simultâneos por hora</h4>
    <div class="pdf-horas">${r.horas.map((h) => `<div class="${h.max > r.cfg.vagas ? 'acima' : ''}"><b>${h.max}</b><i style="height:${(h.max / maxH) * 100}%"></i><small>${h.rotulo}</small></div>`).join('')}<em style="bottom:calc(${(r.cfg.vagas / maxH) * 100}% * .78 + 1.1rem)"><span>${r.cfg.vagas} vagas</span></em></div>
    <h4>Carros do convênio (${cv.carros.length})</h4>
    <table class="pdf-tab"><thead><tr><th>#</th><th>Placa</th><th>Entrada</th><th>Saída</th><th>Permanência</th><th>Ticket</th><th></th></tr></thead><tbody>
    ${[...cv.carros].sort((a, b) => a.e - b.e).map((x, i) => `<tr class="${extra.has(x.placa) ? 'ext' : ''}"><td>${i + 1}</td><td><b>${esc(x.placa)}</b></td><td>${V.fmtHora(x.e)}</td><td>${x.s == null ? '—' : V.fmtHora(Math.min(x.s, 1439))}</td><td>${perm(x)}</td><td>${esc(x.ticket || '')}</td><td>${extra.has(x.placa) ? 'extra' : ''}</td></tr>`).join('')}
    </tbody></table>
    <p class="pdf-nota">Gerado em ${dataBR(hojeISO())} a partir do relatório do sistema de estacionamento${cv.arquivo ? ` (${esc(cv.arquivo)})` : ''}. Extras: cada vez que um carro entra com as ${r.cfg.vagas} vagas já ocupadas, dentro do período, conta 1 extra.</p>
  </section>`;
}

async function telaConvPdf(ref) {
  const ehMes = /^\d{4}-\d{2}$/.test(ref);
  const mk = ehMes ? ref : mkDe(ref), M = await mes(mk);
  const dias = Object.entries(M.dias).filter(([dd, d]) => d.convSab && (ehMes || `${mk}-${dd}` === ref)).sort();
  const c = cfgConv();
  if (!dias.length) { $app.innerHTML = moldura('<div class="card">Sem cálculo do convênio para este período.</div>'); return; }
  const tot = dias.reduce((a, [, d]) => a + d.convSab.res.total, 0);
  const capa = ehMes ? `<section class="pdf-pag">
    <header class="pdf-cab"><div class="pdf-marca"><img src="icons/logo.png" alt=""><div><b>ANITA PARKING ESTACIONAMENTO LTDA.</b><small>CNPJ 29.215.496/0001-00 · Porto Alegre/RS</small></div></div><div class="pdf-tit">Convênio ${esc(c.nome)}<small>Fechamento de ${nomeMes(mk)}</small></div></header>
    <table class="pdf-tab"><thead><tr><th>Data</th><th>Dia</th><th>Carros</th><th>Pico</th><th>Extras</th><th>Valor do dia</th><th>Extras R$</th><th>Total</th></tr></thead><tbody>
    ${dias.map(([dd, d]) => { const r = d.convSab.res, iso = `${mk}-${dd}`; return `<tr><td>${dataBR(iso)}</td><td>${C.ehSabado(iso) ? 'sábado' : 'feriado'}</td><td>${r.carros}</td><td>${r.pico}</td><td>${r.extras}</td><td>${brl(r.valorDia)}</td><td>${brl(r.valorExtras)}</td><td><b>${brl(r.total)}</b></td></tr>`; }).join('')}
    <tr class="t"><td colspan="7">Total a pagar em ${nomeMes(mk)}</td><td>${brl(tot)}</td></tr></tbody></table>
    <p class="pdf-nota">Detalhamento de cada dia nas páginas seguintes.</p></section>` : '';
  const voltar = ehMes ? `#/mes/${mk}` : `#/hoje/${ref}`;
  $app.innerHTML = `<div class="pdf-barra naoimprime"><a class="btn" href="${voltar}">‹ Voltar</a><button class="btn grande-inline" data-act="imprimir">🖨️ Imprimir / salvar PDF</button></div>
    <p class="mini centro naoimprime">No celular: toque em "Imprimir / salvar PDF" e escolha <b>Salvar como PDF</b> (ou compartilhe direto pelo WhatsApp/e-mail).</p>
    <div class="pdf">${capa}${dias.map(([dd, d]) => folhaConvDia(`${mk}-${dd}`, d)).join('')}</div>`;
  document.title = `Convênio ${c.nome} ${ehMes ? nomeMes(mk) : dataBR(ref).replace(/\//g, '-')}`;
  window.scrollTo(0, 0);
}

// grava o resultado do convênio num dia e lança o total em "Convênios" do caixa
async function gravarConvenio(iso, carros, extra) {
  const mk = mkDe(iso), dd = iso.slice(8), M = await mes(mk);
  const dia = M.dias[dd] = M.dias[dd] || {};
  const c = cfgConv();
  const res = V.calcular(carros, c);
  dia.convSab = { arquivo: extra.arquivo || '', enviado: new Date().toISOString(), ignorados: extra.ignorados || 0, carros, res };
  if (!C.ehSabado(iso)) dia.feriado = true;
  dia.det = dia.det || {};
  const lst = dia.det.conv = (dia.det.conv || []).filter((x) => !x.auto);
  if (!lst.length && (dia.pg || {}).conv && !dia.convAutoAntes) lst.push({ nome: 'Convênio (lançado à mão)', valor: dia.pg.conv });
  lst.push({ nome: `${c.nome} (${C.ehSabado(iso) ? 'sábado' : 'feriado'})`, valor: res.total, obs: `${res.carros} carros · pico ${res.pico} · ${res.extras} extras`, auto: true });
  dia.convAutoAntes = true;
  recalcDet(dia, 'conv');
  salvarMes(mk);
  return res;
}

async function processarConvenio(linhas, arquivo) {
  const { carros, ignorados } = V.extrairCarros(linhas, cfgConv().filtro);
  if (!carros.length) { toast(`Nenhum carro com "${cfgConv().filtro}" na tabela de preço.`, true); return; }
  const porData = {};
  for (const x of carros) (porData[x.data] = porData[x.data] || []).push(x);
  const datas = Object.keys(porData).sort();
  const atual = S.ctxDia.iso;
  if (datas.length === 1 && datas[0] !== atual && !confirm(`O relatório é do dia ${dataBR(datas[0])}. Lançar nesse dia?`)) return;
  if (datas.length > 1 && !confirm(`O relatório tem ${datas.length} dias (${datas.map((d) => dataBR(d).slice(0, 5)).join(', ')}). Lançar cada um no seu dia?`)) return;
  let tot = 0;
  for (const d of datas) tot += (await gravarConvenio(d, porData[d].map(({ data, ...r }) => r), { arquivo, ignorados: datas.length === 1 ? ignorados.outros : 0 })).total;
  toast(datas.length > 1 ? `${datas.length} dias lançados · ${brl(tot)}` : `Convênio calculado: ${brl(tot)}`);
  if (datas.length === 1 && datas[0] !== atual) location.hash = '#/hoje/' + datas[0]; else telaDia(atual);
}

// ---------- frota Sulgás ----------
const normPlaca = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const veiculo = (pl) => S.frota.find((x) => normPlaca(x.placa) === normPlaca(pl));
const motoristaDe = (pl) => (veiculo(pl) || {}).nome || '';
function mostrarPlaca(deTroca) {
  const inp = document.getElementById('placaSul'); if (!inp) return;
  const pl = normPlaca(inp.value), info = document.getElementById('infoPlaca'), box = document.getElementById('novoMot');
  const mot = document.getElementById('motSul'), mod = document.getElementById('modSul'), padrao = document.getElementById('motPadraoBox');
  if (pl.length < 7) { info.textContent = 'Digite a placa: o motorista cadastrado aparece aqui.'; info.className = 'mini'; box.hidden = true; mot.value = ''; mot.dataset.auto = ''; return; }
  const v = veiculo(pl);
  box.hidden = false;
  if (v && v.nome) {
    if (!deTroca && (!mot.value || mot.dataset.auto === '1')) { mot.value = v.nome; mot.dataset.auto = '1'; }
    mod.hidden = true;
    const trocou = mot.value.trim() && mot.value.trim() !== v.nome;
    info.innerHTML = `✅ Cadastrado: <b>${esc(v.nome)}</b>${v.modelo ? ' · ' + esc(v.modelo) : ''}${v.cor ? ' · ' + esc(v.cor) : ''}${trocou ? ' · <span class="alerta">nesta lavagem: ' + esc(mot.value.trim()) + '</span>' : ' · pode trocar o nome abaixo'}`;
    info.className = 'mini ok'; padrao.hidden = !trocou;
  } else {
    if (mot.dataset.auto === '1') { mot.value = ''; mot.dataset.auto = ''; }
    mod.hidden = false; padrao.hidden = true;
    info.textContent = v ? 'Placa cadastrada, mas sem motorista. Informe abaixo:' : 'Placa nova na frota. Informe o motorista:'; info.className = 'mini alerta';
  }
}

// ---------- campos do caixa e detalhamento por nome ----------
const campos = () => S.cfg.pagamentos;
const campoNome = (k) => (campos().find((c) => c.k === k) || {}).nome || k;
const detLista = (dia, k) => (dia.det && Array.isArray(dia.det[k]) ? dia.det[k] : []);
const camposDoDia = (dia) => campos().filter((c) => c.ativo !== false || (dia.pg || {})[c.k] || detLista(dia, c.k).length);
function campoCaixa(c, dia) {
  const v = (dia.pg || {})[c.k];
  // débito: digita-se o total da maquininha/relatório e o app desconta o que entrou em dinheiro
  if (c.k === 'deb' && !c.detalhar) {
    const bruto = (dia.pgBruto || {}).deb, din = (dia.pg || {}).din || 0;
    return `<label>${esc(c.nome)}<input inputmode="decimal" data-pg="deb" value="${fmtN(bruto ?? v)}">${bruto != null ? `<small class="calc-deb">${brl(bruto)} − dinheiro ${brl(din)} = <b>${brl(v || 0)}</b></small>` : '<small class="calc-deb">o dinheiro do dia é descontado</small>'}</label>`;
  }
  if (!c.detalhar) return `<label>${esc(c.nome)}${c.ativo === false ? ' <small>(desativado)</small>' : ''}<input inputmode="decimal" data-pg="${c.k}" value="${fmtN(v)}"></label>`;
  const l = detLista(dia, c.k);
  return `<label>${esc(c.nome)}<button type="button" class="btn campo-btn ${S.detAberto === c.k ? 'on' : ''}" data-act="detToggle" data-k="${c.k}">${v ? brl(v) : 'Lançar'}<small>${l.length ? `${l.length} pagamento${l.length > 1 ? 's' : ''}` : 'toque para detalhar'}</small></button></label>`;
}
function blocoDet(dia, k) {
  const l = detLista(dia, k);
  const semDetalhe = !l.length && (dia.pg || {})[k];
  const sug = (S.cfg.nomes || {})[k] || [];
  return `<div class="mens">
    <h4>${esc(campoNome(k))}: pagamentos por nome</h4>
    ${semDetalhe ? `<p class="mini">Este dia tem ${brl(dia.pg[k])} sem detalhamento. Ao incluir o primeiro nome, o total passa a ser a soma da lista.</p>` : ''}
    ${l.length ? `<ol class="lavs">${l.map((m, i) => `<li><span>${esc(m.nome)}${m.obs ? `<small>${esc(m.obs)}</small>` : ''}</span><b>${brl(m.valor)}</b><button class="x" data-act="delDet" data-i="${i}" aria-label="remover">✕</button></li>`).join('')}</ol>
      <p class="mini" style="text-align:right">Total: <b>${brl(l.reduce((a, m) => a + (Number(m.valor) || 0), 0))}</b></p>` : ''}
    <div class="linha"><input id="detNome" list="detNomes" placeholder="Nome" autocomplete="off"><input id="detValor" inputmode="decimal" placeholder="R$" style="max-width:6rem"><button class="btn" data-act="addDet">+</button></div>
    <input id="detObs" placeholder="Obs. (opcional: placa, mês de referência, forma de pgto)" class="obs">
    <datalist id="detNomes">${sug.map((m) => `<option value="${esc(m.nome)}">${m.valor ? brl(m.valor) : ''}</option>`).join('')}</datalist>
  </div>`;
}
function recalcDet(dia, k) {
  dia.pg = dia.pg || {};
  const t = C.r2(detLista(dia, k).reduce((a, m) => a + (Number(m.valor) || 0), 0));
  if (t) dia.pg[k] = t; else delete dia.pg[k];
  if (!detLista(dia, k).length && dia.det) { delete dia.det[k]; if (!Object.keys(dia.det).length) delete dia.det; }
}
async function lembrarNome(k, nome, valor) {
  S.cfg.nomes = S.cfg.nomes || {};
  const lista = S.cfg.nomes[k] = S.cfg.nomes[k] || [];
  const ex = lista.find((m) => m.nome.toLowerCase() === nome.toLowerCase());
  if (ex) { if (ex.valor === valor) return; ex.valor = valor; } else lista.push({ nome, valor });
  lista.sort((a, b) => a.nome.localeCompare(b.nome));
  try { await salvarCfg(); } catch (e) { /* sugestões são só conveniência */ }
}

function diaAtual(criar = true) {
  const { mk, dd } = S.ctxDia; const M = S.meses[mk];
  if (!M.dias[dd] && criar) M.dias[dd] = {};
  return M.dias[dd];
}
function fixarPresenca(dia) {
  if (!dia.presenca || !Object.keys(dia.presenca).length) dia.presenca = { ...C.presencaDia(C.ehSabado(S.ctxDia.iso) ? dia : (dia || {}), S.ctxDia.iso, S.funcs, (S.meses[S.ctxDia.mk].folhaLegado || []).map((e) => e.id), S.cfg) };
}
function addLav(item) {
  const dia = diaAtual();
  if (!Array.isArray(dia.lav)) dia.lav = [];
  delete dia.legado; delete dia.premioLeg; // dia passa a ser do app: prêmio recalculado pela fórmula
  fixarPresenca(dia);
  dia.lav.push(item); salvarMes(S.ctxDia.mk); telaDia(S.ctxDia.iso);
  if (navigator.vibrate) navigator.vibrate(15);
}

// ---------- TELA: mês ----------
function graficoMes(ap) {
  const n = ap.lista.length, w = 14, h = 110, max = Math.max(12, ...ap.lista.map((l) => l.contados));
  const y = (v) => h - (v / max) * (h - 12);
  const meta = Number(S.cfg.metaDia) || 10;
  const bars = ap.lista.map((l, i) => {
    const cls = C.ehDomingo(l.iso) ? 'dom' : `n${Math.max(0, l.faixa.nivel)}`;
    return `<a href="#/hoje/${l.iso}"><rect class="${cls}" x="${i * w + 2}" y="${y(l.contados)}" width="${w - 4}" height="${h - y(l.contados)}" rx="2"><title>${dataBR(l.iso)}: ${l.contados} veículos</title></rect></a>
    ${l.d % 5 === 0 || l.d === 1 ? `<text x="${i * w + w / 2}" y="${h + 11}">${l.d}</text>` : ''}`;
  }).join('');
  return `<svg class="grafico" viewBox="0 0 ${n * w} ${h + 14}" preserveAspectRatio="none">
    <line x1="0" x2="${n * w}" y1="${y(meta)}" y2="${y(meta)}" class="meta"/><text class="metatxt" x="2" y="${y(meta) - 2}">meta ${meta}</text>${bars}</svg>`;
}

async function telaMes(mk) {
  const M = await mes(mk);
  const ap = C.apuraMes(mk, M, S.cfg, S.funcs);
  const res = C.resultadoMes(ap, M, S.cfg, S.funcs);
  const fm = ap.faixaMes, prox = ap.proxMes;
  const minMes = S.cfg.faixasMes[0].min;
  const alvo = prox ? prox.min : (fm ? fm.min : minMes);
  const progMes = Math.min(100, (ap.tot.contados / (prox ? prox.min : Math.max(ap.tot.contados, 1))) * 100);
  const ativosMes = Object.values(ap.porFunc).filter((p) => p.T);
  const maxPf = ativosMes.reduce((a, p) => Math.max(a, p.premioTotal), 0);

  const corpo = `
  <div class="navdata">
    <a class="btn ic" href="#/mes/${somaMes(mk, -1)}">‹</a><b class="titmes">${nomeMes(mk)}</b><a class="btn ic" href="#/mes/${somaMes(mk, 1)}">›</a>
  </div>
  <p><a class="btn link" href="#/verificar/${mk}">🔎 Pente fino do mês (procurar duplicados)</a></p>
  <div class="kpis seis">
    <div class="kpi"><small>Receita</small><b>${brl(ap.tot.receita)}</b></div>
    <div class="kpi destaque-contador clic" data-act="toggleContador"><small>Ao contador</small><b>${brl(C.aoContador(ap))}</b>${S.contadorAberto ? `<small>Receita ${brl(ap.tot.receita)} − dinheiro ${brl(C.dinheiroMes(ap))}</small>` : ''}</div>
    <div class="kpi"><small>Despesas</small><b>${brl(res.total)}</b></div>
    <div class="kpi"><small>Resultado</small><b class="${res.resultado < 0 ? 'neg' : 'pos'}">${brl(res.resultado)}</b></div>
    <div class="kpi"><small>Estacionamento</small><b>${brl(ap.tot.estacionamento)}</b></div>
    <div class="kpi"><small>Lavagens pagas</small><b>${brl(ap.tot.valorPagas)}</b></div>
  </div>

  <section class="card">
    <h3>Meta do mês <small>${ap.tot.contados} veículos contados</small></h3>
    ${ap.regraNova ? `
      <div class="barra mes"><i style="width:${progMes}%"></i></div>
      <p class="faixa">${fm ? `<b>Meta mensal ${fm.nivel}</b> · bônus ${brl(fm.valor)} por pessoa` : `<b>Abaixo da meta mensal</b> (mínimo ${minMes})`}${prox ? ` · faltam <b>${prox.min - ap.tot.contados}</b> para ${brl(prox.valor)}` : ''}</p>
      <p class="mini">Pagas ${ap.tot.pagas} · Cortesias ${ap.tot.cort} · Sulgás ${ap.tot.sulgas}${ap.tot.retornos ? ` · Retornos ${ap.tot.retornos}` : ''} · Base de cálculo ${brl(ap.tot.base)}</p>
      <p>Prêmio até agora (quem trabalhou todos os dias): <b>${brl(maxPf)}</b></p>`
    : `<p>Prêmio pago pela regra antiga: <b>${brl(ap.tot.premioPessoaDia)}</b> por pessoa.</p>
       ${(() => { const bn = (C.faixaMes(ap.tot.contados, S.cfg) || {}).valor || 0; const tn = C.r2(ap.tot.simNova + bn); const dif = C.r2(tn - ap.tot.premioPessoaDia);
         return `<p>Pela regra nova seria: <b>${brl(tn)}</b> por pessoa <small>(${dif >= 0 ? '+' : '−'}${brl(Math.abs(dif))})</small></p>
         <p class="mini">${brl(ap.tot.simNova)} em prêmios diários${bn ? ` + bônus de ${brl(bn)}` : ' · sem bônus mensal'} · pagas ${ap.tot.pagas} · cortesias ${ap.tot.cort} · Sulgás ${ap.tot.sulgas}. Considera quem trabalhou todos os dias.</p>`; })()}`}
    ${graficoMes(ap)}
  </section>

  ${campos().filter((c) => c.detalhar || c.k === 'sulg').map((c) => {
    const pags = ap.lista.flatMap((l) => detLista(l.dia || {}, c.k).map((m) => ({ ...m, iso: l.iso })));
    const total = ap.lista.reduce((a, l) => a + (Number(((l.dia || {}).pg || {})[c.k]) || 0), 0);
    if (!total && !pags.length) return '';
    const semDet = C.r2(total - pags.reduce((a, m) => a + (Number(m.valor) || 0), 0));
    if (!pags.length) {
      // sem detalhe por nome (ex.: pagamentos da Sulgás): lista os dias em que entrou dinheiro
      const dias = ap.lista.filter((l) => Number(((l.dia || {}).pg || {})[c.k]) > 0);
      return `<section class="card"><h3>${esc(c.k === 'sulg' ? 'Pagamentos da Sulgás' : c.nome)} <small>${brl(total)} no mês</small></h3>
        <table class="tab"><tbody>${dias.map((l) => `<tr data-href="#/hoje/${l.iso}"><td>${c.k === 'sulg' ? 'Pagamento recebido' : 'Recebido'}${(l.dia.obs || '').trim() ? `<small>${esc(l.dia.obs)}</small>` : ''}</td><td>${dataBR(l.iso).slice(0, 5)}</td><td class="r">${brl(Number(l.dia.pg[c.k]))}</td></tr>`).join('')}</tbody></table>
        ${c.k === 'sulg' ? '<p class="mini">Valores lançados no dia em "Sulgás (recebimento)". <a href="#/sulgas">Ver fechamentos da Sulgás</a></p>' : ''}</section>`;
    }
    return `<section class="card"><h3>${esc(c.nome)} <small>${brl(total)} no mês</small></h3>
      ${pags.length ? `<table class="tab"><tbody>${pags.sort((a, b) => a.nome.localeCompare(b.nome) || a.iso.localeCompare(b.iso)).map((m) => `<tr data-href="#/hoje/${m.iso}"><td>${esc(m.nome)}${m.obs ? `<small>${esc(m.obs)}</small>` : ''}</td><td>${dataBR(m.iso).slice(0, 5)}</td><td class="r">${brl(m.valor)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${semDet > 0.009 ? `<p class="mini">${brl(semDet)} lançados sem nome (dias importados ou sem detalhe).</p>` : ''}</section>`;
  }).join('')}

  ${(() => {
    const dias = ap.lista.filter((l) => l.dia && l.dia.convSab);
    if (!dias.length) return '';
    const tot = dias.reduce((a, l) => a + l.dia.convSab.res.total, 0);
    return `<section class="card"><h3>Convênio ${esc(cfgConv().nome)} <small>${brl(tot)} a faturar</small></h3>
      <table class="tab"><thead><tr><th>Dia</th><th>Carros</th><th>Pico</th><th>Extras</th><th>Total</th></tr></thead><tbody>
      ${dias.map((l) => { const r = l.dia.convSab.res; return `<tr data-href="#/hoje/${l.iso}"><td>${C.pad(l.d)} <small>${C.ehSabado(l.iso) ? 'sáb' : 'feriado'}</small></td><td>${r.carros}</td><td>${r.pico}</td><td class="${r.extras ? 'neg' : ''}">${r.extras}</td><td>${brl(r.total)}</td></tr>`; }).join('')}
      </tbody></table>
      <div class="linha"><a class="btn pdfbtn" href="#/convpdf/${mk}">📄 PDF do mês para o parceiro</a><button class="btn link" data-act="convCopiar">Copiar resumo</button></div></section>`;
  })()}

  ${(() => {
    const cs = ap.lista.flatMap((l) => ((l.dia || {}).lav || []).filter((x) => x.t === 'cortesia').map((x) => ({ ...x, iso: l.iso })));
    if (!cs.length) return '';
    const porNome = {}; for (const c of cs) { const k = c.cliente || '(sem nome)'; porNome[k] = (porNome[k] || 0) + 1; }
    return `<section class="card"><h3>Cortesias <small>${cs.length} no mês</small></h3>
      <table class="tab"><tbody>${cs.map((c) => `<tr data-href="#/hoje/${c.iso}"><td>${dataBR(c.iso).slice(0, 5)}</td><td><b>${esc(c.cliente || '(sem nome)')}</b>${c.desc ? `<small>${esc(c.desc)}</small>` : ''}</td><td class="r"><small>${porNome[c.cliente || '(sem nome)'] > 1 ? porNome[c.cliente || '(sem nome)'] + 'ª no mês' : ''}</small></td></tr>`).join('')}</tbody></table></section>`;
  })()}

  <section class="card">
    <h3>Dias</h3>
    <table class="tab"><thead><tr><th>Dia</th><th>Carros</th><th>Base</th><th>Faixa</th><th>Prêmio/p.</th></tr></thead><tbody>
    ${ap.lista.filter((l) => l.temDados || !C.ehDomingo(l.iso)).map((l) => `<tr data-href="#/hoje/${l.iso}" class="${l.temDados ? '' : 'semdados'}">
      <td>${C.pad(l.d)} <small>${SEM[C.diaSemana(l.iso)].slice(0, 3)}</small></td><td>${l.contados || ''}</td><td>${l.base ? brl(l.base) : ''}</td>
      <td>${l.regra === 'nova' ? `<span class="tag n${l.faixa.nivel}">${l.faixa.pct ? pct(l.faixa.pct) : '—'}</span>` : ''}</td><td>${l.porPessoa ? brl(l.valorPessoa ?? l.porPessoa) : ''}${l.nFer ? '<small>com a parte de férias</small>' : ''}</td></tr>`).join('')}
    </tbody></table>
  </section>

  <section class="card">
    <h3>Despesas e resultado <a class="tag" href="#/despesas/${mk}">lançar / detalhar →</a></h3>
    ${blocoGruposDesp(res, ap.tot.receita)}
    <h4>Detalhe</h4>
    <table class="tab desp"><tbody>
      <tr><td>Receitas</td><td class="r"><b>${brl(ap.tot.receita)}</b></td><td class="r">100%</td></tr>
      ${res.auto.map((d) => `<tr><td>${esc(d.desc)} <span class="tag">auto</span></td><td class="r">${d.valor < 0 ? '+' + brl(-d.valor) : '−' + brl(d.valor)}</td><td class="r pct">${pctRec(d.valor, ap.tot.receita)}</td></tr>`).join('')}
      ${res.legadas.map((d) => `<tr><td>${esc(d.desc)}${d.obs ? `<small>${esc(d.obs)}</small>` : ''}</td><td class="r">−${brl(d.valor)}</td><td class="r pct">${pctRec(d.valor, ap.tot.receita)}</td></tr>`).join('')}
      ${porTipo(res.manuais).map((g) => `<tr data-href="#/despesas/${mk}"><td>${esc(g.nome)}<small>${g.n} lançamento${g.n > 1 ? 's' : ''}</small></td><td class="r">−${brl(g.valor)}</td><td class="r pct">${pctRec(g.valor, ap.tot.receita)}</td></tr>`).join('')}
      <tr class="tot"><td>Resultado</td><td class="r"><b>${brl(res.resultado)}</b></td><td>${ap.tot.receita ? Math.round(res.resultado / ap.tot.receita * 100) + '%' : ''}</td></tr>
    </tbody></table>
    ${res.legadas.length ? '<p class="mini">Despesas sem tipo vieram da planilha.</p>' : ''}
  </section>`;
  $app.innerHTML = moldura(corpo, 'Painel do mês');
  S.ctxMes = mk;
}

// horário dia a dia na ficha do funcionário
function fichaHorario(f) {
  const dias = E.diasDoCadastro(f.horario), h = f.horario || {}, cb = h.cobertura || {};
  const lin = (pre, x, rot) => `<tr><td>${rot}</td><td><input type="time" class="hora-in" name="${pre}e" value="${x.e || ''}"></td><td><input type="time" class="hora-in" name="${pre}s" value="${x.s || ''}"></td><td><input type="time" class="hora-in" name="${pre}ai" value="${x.ai || ''}"></td><td><input class="hora-in" name="${pre}a" inputmode="numeric" style="width:3.2rem" value="${x.a ?? ''}"></td></tr>`;
  return `<h4>Horário de trabalho <small>deixe em branco os dias de folga</small></h4>
    <div class="rola"><table class="tab ponto-tab"><thead><tr><th></th><th>Entrada</th><th>Saída</th><th>Intervalo (ref.)</th><th>min</th></tr></thead><tbody>
    ${E.DIAS.map(([d, n]) => lin('d' + d, dias[d] || {}, n)).join('')}
    ${lin('cb', cb, 'Cobrindo folga')}
    </tbody></table></div>
    <div class="grade2"><label>Folga pelo sábado trabalhado<select name="hFolgaApos">${E.DIAS.slice(0, 5).map(([d, n]) => `<option value="${d}" ${Number(h.folgaApos || 3) === d ? 'selected' : ''}>${n} ${cfgEscala().folgaRegra === 'seguinte' ? 'da semana seguinte' : 'da mesma semana'}</option>`).join('')}</select></label></div>
    <p class="mini">Sábado: o horário vale só nos sábados em que ele estiver na escala (a partir de ${dataBR(cfgEscala().desde)}). "Cobrindo folga" é o horário dele no dia em que um colega da mesma função folga pelo sábado (em branco = horário normal). Intervalo: a duração em minutos é o que conta (60 de almoço; 15 de pausa em jornadas de 4h a 6h); o horário de início é só referência, porque eles revezam no dia.</p>`;
}
function lerFichaHorario(fd) {
  const dia = (pre) => { const e = fd.get(pre + 'e'), s = fd.get(pre + 's'); if (!e || !s) return null; const a = fd.get(pre + 'a'); const x = { e, s, a: a === '' || a == null ? (E.hm(s) - E.hm(e) > 360 ? 60 : E.hm(s) - E.hm(e) > 240 ? 15 : 0) : num(a) }; const ai = fd.get(pre + 'ai'); if (ai) x.ai = ai; return x; };
  const dias = {}; for (const [d] of E.DIAS) { const x = dia('d' + d); if (x) dias[d] = x; }
  return { dias, folgaApos: Number(fd.get('hFolgaApos')) || 3, cobertura: dia('cb') };
}

// ---------- premiação fechada antes do fim do mês ----------
// M.premioAte = último dia contado na premiação paga no dia 1º. Os dias depois dele (e o bônus mensal, que depende do
// mês inteiro) entram no pagamento do mês seguinte. Ajusta ap.porFunc: premioDiario/bonus/premioTotal = o que se paga agora.
// corte automático: último dia com lavagens lançadas, se depois dele ainda houver dia de trabalho no mês (não conta domingo
// nem dia em que não abrimos). Recalculado até o dia do pagamento; depois fica guardado (M.premioAteAuto).
function ultimoDiaLancado(mk, M) {
  const dias = (M && M.dias) || {};
  for (let d = C.diasNoMes(mk); d >= 1; d--) { const x = dias[C.pad(d)]; if (x && ((Array.isArray(x.lav) && x.lav.length) || Number(x.pagas) || Number(x.cort) || Number(x.sulgas))) return `${mk}-${C.pad(d)}`; }
  return null;
}
function corteAuto(mk, M) {
  const u = ultimoDiaLancado(mk, M); if (!u) return null;
  const fech = cfgEscala().fechados || {}, ult = `${mk}-${C.pad(C.diasNoMes(mk))}`;
  for (let iso = E.addDias(u, 1); iso <= ult; iso = E.addDias(iso, 1)) if (new Date(iso + 'T12:00').getDay() !== 0 && !fech[iso]) return u; // ainda falta dia de trabalho
  return null;
}
async function corteEfetivo(mk, M) {
  if (!M) return null;
  if (!S.leitura && hojeISO() <= C.diaPagamento(mk) && !(M.folhaLegado || []).length) {
    const a = corteAuto(mk, M) || null;
    if ((M.premioAteAuto || null) !== a) { if (a) M.premioAteAuto = a; else delete M.premioAteAuto; salvarMes(mk); gravarMes(mk).catch(() => {}); }
  }
  const ult = `${mk}-${C.pad(C.diasNoMes(mk))}`, c = M.premioAte || M.premioAteAuto || null;
  return c && c < ult ? c : null;
}
async function ajustarCorte(mk, M, ap) {
  const corte = await corteEfetivo(mk, M);
  const mkA = somaMes(mk, -1), MA = await mes(mkA).catch(() => null);
  const corteA = await corteEfetivo(mkA, MA);
  if (!corte && !corteA) return ap;
  const apA = corteA ? C.apuraMes(mkA, MA, S.cfg, S.funcs) : null;
  const ids = new Set([...Object.keys(ap.porFunc), ...(apA ? Object.keys(apA.porFunc) : [])]);
  for (const id of ids) {
    const pf = ap.porFunc[id] = ap.porFunc[id] || { id, T: 0, F: 0, J: 0, previstos: 0, presencaPct: 0, premioDiario: 0, bonus: 0, premioTotal: 0, elegivelBonus: false, dias: [] };
    const soma = (l) => C.r2(l.reduce((a, d) => a + (Number(d.valor) || 0), 0));
    const meus = corte ? soma((pf.dias || []).filter((d) => d.iso <= corte)) : C.r2(pf.premioDiario);
    const pfA = apA && apA.porFunc[id], restoA = pfA ? soma((pfA.dias || []).filter((d) => d.iso > corteA)) : 0, bonusA = pfA ? C.r2(pfA.bonus || 0) : 0;
    const bonusMeu = corte ? 0 : C.r2(pf.bonus || 0);
    pf.corte = { ate: corte, adiado: corte ? C.r2(pf.premioDiario - meus) : 0, bonusAdiado: corte ? C.r2(pf.bonus || 0) : 0, doAnterior: restoA, bonusAnterior: bonusA, deAte: corteA ? [E.addDias(corteA, 1), `${mkA}-${C.pad(C.diasNoMes(mkA))}`] : null };
    pf.premioDiario = C.r2(meus + restoA); pf.bonus = C.r2(bonusMeu + bonusA); pf.premioTotal = C.r2(pf.premioDiario + pf.bonus);
  }
  ap.corte = { ate: corte, anterior: corteA, mkA };
  return ap;
}
const txtCorte = (c) => (!c ? '' : [c.ate && (c.adiado || c.bonusAdiado) ? `contada até ${dataBR(c.ate).slice(0, 5)}; ${brl(C.r2(c.adiado + c.bonusAdiado))} ficam para o próximo pagamento` : '', c.deAte && (c.doAnterior || c.bonusAnterior) ? `inclui ${dataBR(c.deAte[0]).slice(0, 5)} a ${dataBR(c.deAte[1]).slice(0, 5)}${c.bonusAnterior ? ' e o bônus' : ''} do mês anterior: ${brl(C.r2(c.doAnterior + c.bonusAnterior))}` : ''].filter(Boolean).join(' · '));
// ---------- PDF: pagamento do dia 1º para o financeiro ----------
async function telaPagtoPdf(mk) {
  const M = await mes(mk), ap = await ajustarCorte(mk, M, C.apuraMes(mk, M, S.cfg, S.funcs));
  if ((M.folhaLegado || []).length && !M.folhaApp) prepararFolhaDaPlanilha(M, mk);
  const mkProx = somaMes(mk, 1), Mp = await mes(mkProx), diaPg = C.diaPagamento(mk);
  const lista = S.funcs.filter((f) => { const pf = ap.porFunc[f.id]; return C.ativoEm(f, `${mk}-15`) || (pf && (pf.T || pf.F || pf.J || pf.premioDiario)) || ((M.folha || {})[f.id]); }).sort((a, b) => a.nome.localeCompare(b.nome));
  const linhas = lista.map((f) => {
    const pf = ap.porFunc[f.id] || { T: 0, F: 0, J: 0, previstos: 0, presencaPct: 0, premioDiario: 0, bonus: 0, premioTotal: 0, elegivelBonus: false, dias: [] };
    const fo = (M.folha || {})[f.id] || {}, r = C.folhaFunc(f, pf, folhaMes(M, mk, f.id), S.cfg, mk, S.funcs), vt = C.folhaFunc(f, null, folhaProx(Mp, f.id), S.cfg, mkProx, S.funcs);
    const det = [...(fo.extras || []).filter((e) => Number(e.valor)).map((e) => `+ ${e.desc || 'extra'} ${brl(e.valor)}`), ...(fo.descontos || []).filter((e) => Number(e.valor)).map((e) => `− ${e.desc || 'desconto'} ${brl(e.valor)}`)];
    const extras = [...(r.fixos || []).filter((x) => x.ativo && x.sinal === '+').map((x) => ({ desc: x.desc, valor: x.valor })), ...(fo.extras || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc || 'Extra', valor: Number(e.valor) }))];
    const descontos = [...(r.fixos || []).filter((x) => x.ativo && !x.vt && x.sinal !== '+').map((x) => ({ desc: x.desc, valor: x.valor })), ...(fo.descontos || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc || 'Desconto', valor: Number(e.valor) }))];
    if (pf.corte && txtCorte(pf.corte)) det.unshift(`premiação ${txtCorte(pf.corte)}`);
    const vaPix = vaPorPix(Mp) && vt.temVa ? vt.va : 0;
    return { f, r, vt, vaPix, total: C.r2(r.variavel + vt.vtLiq + vaPix), det, diario: C.r2(pf.premioDiario || 0), bonus: C.r2(pf.bonus || 0), extras, descontos, corteTxt: pf.corte ? txtCorte(pf.corte) : '', diasTrab: pf.T || 0 };
  });
  const soma = (fn) => C.r2(linhas.reduce((a, l) => a + fn(l), 0)), temVA = linhas.some((l) => l.vt.temVa);
  document.title = `Pagamento ${dataBR(diaPg)} - Anita`;
  // guarda o que foi impresso para mostrar a cada funcionário no app do ponto
  if (!S.leitura) {
    M.pagamentoPdf = { gerado: new Date().toISOString(), diaPg, mkVt: mkProx, linhas: Object.fromEntries(linhas.map((l) => [l.f.id, { premio: l.r.premio, diario: l.diario, bonus: l.bonus, extras: l.extras, descontos: l.descontos, vt: l.vt.vtLiq, vtBruto: l.vt.vt, vtDesc: l.vt.vtDesc, vtDescFerias: l.vt.vtDescFerias || 0, vtDias: l.vt.vtDias, vtDia: l.vt.vtDia, va: l.vt.va, vaDias: l.vt.vaDias, vaFerDias: l.vt.vaFerDias || 0, temVa: !!l.vt.temVa, vaPix: !!l.vaPix, corte: l.corteTxt, diasTrab: l.diasTrab, gratifFora: gratifFora(M, mk), total: l.total }])) };
    salvarMes(mk); gravarMes(mk).catch(() => {}).then(() => publicarPortais(true)).then((n) => { if (n && !(S.errosPortal || []).length) toast(`Demonstrativo publicado no app de ${n} funcionário${n === 1 ? '' : 's'}`); }).catch((e) => toast('Não consegui publicar no app dos funcionários: ' + e.message, true));
  }
  $app.innerHTML = `<div class="pdf-barra naoimprime"><a class="btn" href="#/equipe/${mk}">‹ Voltar</a><button class="btn grande-inline" data-act="enviarPdf" disabled>📲 Enviar PDF</button><button class="btn" data-act="imprimir">🖨️</button></div>
    <p class="mini centro naoimprime">"Enviar PDF" abre o WhatsApp (ou outro app) com o arquivo já anexado. 🖨️ imprime.</p>
    <div class="pdf"><section class="pdf-pag">
      <header class="pdf-cab"><div class="pdf-marca"><img src="icons/logo.png" alt=""><div><b>ANITA PARKING ESTACIONAMENTO LTDA.</b><small>CNPJ 29.215.496/0001-00 · Porto Alegre/RS</small></div></div><div class="pdf-tit">Pagamentos de ${dataBR(diaPg)}<small>Prêmios, extras e descontos de ${nomeMes(mk)} + VT de ${nomeMes(mkProx)}</small></div></header>
      <table class="pdf-tab"><thead><tr><th>Funcionário</th><th>Valor total</th><th>Chave PIX</th><th>Prêmio</th><th>Extras</th><th>Desc.</th><th>VT ${nomeMes(mkProx).slice(0, 3)}</th>${temVA ? `<th>VA ${nomeMes(mkProx).slice(0, 3)} <small>${vaPorPix(Mp) ? 'PIX' : 'cartão'}</small></th>` : ''}</tr></thead><tbody>
      ${linhas.map((l) => `<tr><td><b>${esc(l.f.nome)}</b>${l.det.length ? `<small>${esc(l.det.join(' · '))}</small>` : ''}</td><td class="total-pg"><b>${brl(l.total)}</b></td><td class="pix">${l.f.pix ? esc(l.f.pix) : '<span class="neg">sem PIX no cadastro</span>'}</td><td>${brl(l.r.premio)}${l.bonus ? `<small>diário ${brl(l.diario)} + bônus ${brl(l.bonus)}</small>` : ''}</td><td>${l.r.extras ? brl(l.r.extras) : '—'}</td><td>${l.r.descontos ? '−' + brl(l.r.descontos) : '—'}</td><td>${brl(l.vt.vtLiq)}<small>${l.vt.vtDias} × ${brl(l.vt.vtDia)}${l.vt.vtDesc ? ` − desconto ${brl(l.vt.vtDesc)}` : ''}</small></td>${temVA ? `<td>${l.vt.temVa ? `${brl(l.vt.va)}<small>${l.vt.vaDias} dias</small>` : '—'}</td>` : ''}</tr>`).join('')}
      <tr class="tot"><td>Total</td><td><b>${brl(soma((l) => l.total))}</b></td><td></td><td>${brl(soma((l) => l.r.premio))}</td><td>${brl(soma((l) => l.r.extras))}</td><td>${soma((l) => l.r.descontos) ? '−' + brl(soma((l) => l.r.descontos)) : '—'}</td><td>${brl(soma((l) => l.vt.vtLiq))}</td>${temVA ? `<td>${brl(soma((l) => l.vt.va))}</td>` : ''}</tr>
      </tbody></table>
      <p class="pdf-nota">Pagar até ${dataBR(diaPg)} por PIX, na chave indicada de cada funcionário. Salários não incluídos (pagos à parte).${temVA ? (vaPorPix(Mp) ? ' O VA está somado no PIX.' : ' O VA não entra no PIX: é creditado no cartão de benefício.') : ''} VT e VA pelos dias de trabalho do calendário da escala. Gerado em ${dataBR(hojeISO())}.</p>
      <div class="pdf-assinatura">${S.cfg.assinatura ? `<img src="${S.cfg.assinatura}" alt="">` : '<div class="espaco"></div>'}<span><b>${esc(S.cfg.assinaturaNome || 'Alexandre Rosa')}</b><br>Responsável · Anita Parking Estacionamento</span></div>
    </section></div>`;
  window.scrollTo(0, 0);
  S.pdfPronto = null;
  S.pdfTexto = `Pagamentos de ${dataBR(diaPg)} (prêmios de ${nomeMes(mk)} + VT de ${nomeMes(mkProx)}): total ${brl(soma((l) => l.total))}. Valores e chaves PIX no PDF.`;
  pdfPagamento({ linhas, soma, mk, mkProx, diaPg, temVA, vaPix: vaPorPix(Mp) }).then((bytes) => {
    S.pdfPronto = new File([bytes], `Pagamentos ${dataBR(diaPg).replace(/\//g, '-')}.pdf`, { type: 'application/pdf' });
    const b = document.querySelector('[data-act=enviarPdf]'); if (b) b.disabled = false;
  }).catch((e) => { const b = document.querySelector('[data-act=enviarPdf]'); if (b) b.textContent = 'PDF indisponível'; console.error(e); });
}
// PDF do pagamento do dia 1º (paisagem), montado no aparelho
async function pdfPagamento({ linhas, soma, mk, mkProx, diaPg, temVA, vaPix }) {
  const { PdfMini, jpegDe } = await PDFM();
  const d = new PdfMini({ paisagem: true }), M = 32, L = d.W - 2 * M, AZ = '#0a2540', CINZA = '#666666';
  let logo = null, ass = null;
  try { logo = await jpegDe('icons/logo.png', 240); } catch (e) { /* sem logo */ }
  try { if (S.cfg.assinatura) ass = await jpegDe(S.cfg.assinatura, 500); } catch (e) { /* sem assinatura */ }
  if (logo) d.imagem(logo, M, 26, 46, 46);
  d.texto(M + 56, 44, 'ANITA PARKING ESTACIONAMENTO LTDA.', { tam: 11, negrito: true, cor: AZ });
  d.texto(M + 56, 58, 'CNPJ 29.215.496/0001-00 · Porto Alegre/RS', { tam: 8.5, cor: CINZA });
  d.texto(M + L, 42, `Pagamentos de ${dataBR(diaPg)}`, { tam: 16, negrito: true, cor: AZ, alinha: 'dir' });
  d.texto(M + L, 57, `Prêmios, extras e descontos de ${nomeMes(mk)} + VT de ${nomeMes(mkProx)}`, { tam: 9, alinha: 'dir' });
  d.linha(M, 80, M + L, 80, { cor: '#f2b632', espessura: 2 });
  const cols = temVA ? [{ t: 'Funcionário', w: 170 }, { t: 'Valor total', w: 80, dir: true }, { t: 'Chave PIX', w: 140 }, { t: 'Prêmio', w: 105, dir: true }, { t: 'Extras', w: 60, dir: true }, { t: 'Desc.', w: 60, dir: true }]
    : [{ t: 'Funcionário', w: 190 }, { t: 'Valor total', w: 82, dir: true }, { t: 'Chave PIX', w: 150 }, { t: 'Prêmio', w: 110, dir: true }, { t: 'Extras', w: 70, dir: true }, { t: 'Desc.', w: 70, dir: true }];
  if (temVA) { cols.push({ t: `VT ${nomeMes(mkProx).slice(0, 3)}`, w: 76, dir: true }); cols.push({ t: `VA ${nomeMes(mkProx).slice(0, 3)} (${vaPix ? 'PIX' : 'cartão'})`, w: L - cols.reduce((a, c) => a + c.w, 0), dir: true }); }
  else cols.push({ t: `VT ${nomeMes(mkProx).slice(0, 3)}`, w: L - cols.reduce((a, c) => a + c.w, 0), dir: true });
  let y = 92;
  const cab = () => { d.retangulo(M, y, L, 18, { preenche: AZ }); let x = M; for (const c of cols) { d.texto(c.dir ? x + c.w - 5 : x + 5, y + 12.5, c.t, { tam: 8.5, negrito: true, cor: '#ffffff', alinha: c.dir ? 'dir' : 'esq' }); x += c.w; } y += 18; };
  const cel = (i, x, v, o = {}) => { const c = cols[i]; d.texto(c.dir ? x + c.w - 5 : x + 5, o.y, d.caber(v, c.w - 10, o.tam || 9, o.neg), { tam: o.tam || 9, negrito: o.neg, cor: o.cor, alinha: c.dir ? 'dir' : 'esq' }); };
  cab();
  linhas.forEach((l, i) => {
    if (y > d.H - 110) { d.novaPagina(); y = 36; cab(); }
    const h = 30; if (i % 2) d.retangulo(M, y, L, h, { preenche: '#f4f6f9' });
    let x = M; const y1 = y + 12, y2 = y + 24;
    const vals = [
      [l.f.nome, { neg: true }, l.det.join(' · ')],
      [brl(l.total), { neg: true, tam: 10.5 }, ''],
      [l.f.pix || 'sem PIX no cadastro', { cor: l.f.pix ? '#000000' : '#b42318' }, ''],
      [brl(l.r.premio), {}, l.bonus ? `diário ${brl(l.diario)} + bônus ${brl(l.bonus)}` : ''],
      [l.r.extras ? brl(l.r.extras) : '—', {}, ''],
      [l.r.descontos ? '−' + brl(l.r.descontos) : '—', {}, ''],
      [brl(l.vt.vtLiq), {}, `${l.vt.vtDias} × ${brl(l.vt.vtDia)}${l.vt.vtDesc ? ` − ${brl(l.vt.vtDesc)}` : ''}`],
      ...(temVA ? [[l.vt.temVa ? brl(l.vt.va) : '—', {}, l.vt.temVa ? `${l.vt.vaDias} dias` : '']] : []),
    ];
    vals.forEach(([v, o, sub], j) => { cel(j, x, v, { ...o, y: y1 }); if (sub) cel(j, x, sub, { y: y2, tam: 7.5, cor: CINZA }); x += cols[j].w; });
    y += h;
  });
  // total
  d.linha(M, y, M + L, y, { cor: AZ, espessura: 1 });
  let x = M; const yt = y + 14;
  [['Total', true], [brl(soma((l) => l.total)), true], ['', false], [brl(soma((l) => l.r.premio)), true], [brl(soma((l) => l.r.extras)), true], [soma((l) => l.r.descontos) ? '−' + brl(soma((l) => l.r.descontos)) : '—', true], [brl(soma((l) => l.vt.vtLiq)), true], ...(temVA ? [[brl(soma((l) => l.vt.va)), true]] : [])]
    .forEach(([v, neg], j) => { cel(j, x, v, { y: yt, neg, tam: 9.5 }); x += cols[j].w; });
  y += 30;
  d.texto(M, y, `Pagar até ${dataBR(diaPg)} por PIX, na chave indicada de cada funcionário. Salários não incluídos (pagos à parte). Gerado em ${dataBR(hojeISO())}.`, { tam: 8.5, cor: CINZA });
  if (temVA) { y += 12; d.texto(M, y, `${vaPix ? 'O VA está somado no PIX (valor total).' : 'O VA não entra no PIX: é creditado no cartão de benefício.'} VT e VA calculados pelos dias de trabalho do calendário da escala.`, { tam: 8.5, cor: CINZA }); }
  // assinatura
  if (y > d.H - 90) { d.novaPagina(); y = 36; }
  y += 10;
  if (ass) { const hh = 40, w = Math.min(170, (ass.w / ass.h) * hh); d.imagem(ass, M + L - 190 + (190 - w) / 2, y, w, hh); }
  y += 44; d.linha(M + L - 190, y, M + L, y, { cor: '#333333', espessura: 0.8 });
  d.texto(M + L - 95, y + 12, S.cfg.assinaturaNome || 'Alexandre Rosa', { tam: 9, negrito: true, alinha: 'centro' });
  d.texto(M + L - 95, y + 23, 'Responsável · Anita Parking Estacionamento', { tam: 8, cor: CINZA, alinha: 'centro' });
  return d.gerar();
}

// ---------- TELA: equipe / folha ----------
// cadastro: cada lançamento fixo explicado (sobre o que incide e quanto soma ou desconta por mês)
function fixosExplicados(f) {
  const lista = f.fixos || [];
  if (!lista.length) return '<p class="mini">Ex.: + Gratificação de caixa 10% do salário base · + Insalubridade 20% do salário mínimo · − VT 6% do salário base.</p>';
  const sal = Number(f.salario) || 0;
  let mais = 0, menos = 0;
  const linhas = lista.map((x, i) => {
    const r = C.calcFixo(x, sal, S.cfg, null), vt = C.ehFixoVT(x);
    const sobre = r.tipo === 'valor' ? 'valor fixo' : `${pct(r.pct)} do ${r.base === 'minimo' ? `salário mínimo nacional (${brl(r.baseValor)})` : `salário base (${brl(r.baseValor)})`}`;
    const nota = vt ? `limitado ao VT do mês: com ${brl(f.vtDia || 0)} por dia, desconta no máximo o que ele recebe de VT` : r.base === 'minimo' ? 'não muda se o salário dele mudar; acompanha o salário mínimo' : r.tipo === 'pct' ? 'acompanha o salário base' : '';
    if (r.sinal === '+') mais += r.valor; else menos += r.valor;
    const sel = r.tipo === 'pct' ? `<select class="mini-sel" data-fixobase="${f.id}" data-i="${i}"><option value="salario" ${r.base === 'salario' ? 'selected' : ''}>do salário base</option><option value="minimo" ${r.base === 'minimo' ? 'selected' : ''}>do salário mínimo</option></select>` : '';
    return `<tr><td><b>${r.sinal === '-' ? '− Desconto' : '+ Acrescenta'}: ${esc(x.desc)}</b><small>${sobre}${nota ? ` · ${nota}` : ''}</small>${sel}</td>
      <td class="r ${r.sinal === '-' ? 'neg' : 'pos'}"><b>${r.sinal === '-' ? '−' : '+'} ${brl(r.valor)}</b><small>por mês</small></td><td><button class="x" data-act="delFixo" data-id="${f.id}" data-i="${i}">✕</button></td></tr>`;
  }).join('');
  const liq = C.r2(mais - menos);
  return `<table class="tab desp fixos-exp"><tbody>${linhas}
    <tr class="tot"><td>Efeito no mês <small>acrescenta ${brl(mais)} · desconta ${brl(menos)}</small></td><td class="r ${liq < 0 ? 'neg' : 'pos'}"><b>${liq < 0 ? '−' : '+'} ${brl(Math.abs(liq))}</b></td><td></td></tr></tbody></table>
    <p class="mini">Valores de um mês cheio com o salário base de ${brl(sal)}. Entram todo mês na folha de ${esc((f.nome || '').split(' ')[0])} (na tela da Equipe dá para não lançar num mês). Bases pela CCT e pela lei: caixa 10% do salário (cl. 6ª); insalubridade 20% do salário mínimo nacional (cl. 9ª); VT até 6% do salário base, nunca mais que o VT do mês.</p>`;
}
// folha do mês seguinte (VT/VA adiantados) com a escolha de pagar ou não o VA: no mês todo (Mp.vaNao) ou por pessoa (vaOff)
const vaPorPix = (Mp) => !(Mp && Mp.vaCartao);
// gratificações fixas (caixa, insalubridade…) fora do PIX do dia 1º: no primeiro mês (dez/2026) elas vêm na folha do contador
const gratifFora = (M, mk) => (M && M.gratifFora != null ? !!M.gratifFora : mk <= '2026-12');
const folhaMes = (M, mk, fid) => ({ ...(((M && M.folha) || {})[fid] || {}), semGratif: gratifFora(M, mk) });
const folhaProx = (Mp, fid) => { const fo = ((Mp && Mp.folha) || {})[fid] || {}; const { vaOff, ...resto } = fo; return { ...resto, vaFerias: fo.vaFerias != null ? fo.vaFerias : !!(Mp && Mp.vaFerias) }; };
async function telaEquipe(mk) {
  const M = await mes(mk);
  const ap = await ajustarCorte(mk, M, C.apuraMes(mk, M, S.cfg, S.funcs));
  // meses da planilha abrem já editáveis: os valores importados viram o ponto de partida
  const daPlanilha = (M.folhaLegado || []).length && !M.folhaApp;
  if (daPlanilha) prepararFolhaDaPlanilha(M, mk);
  let folha = '';
  {
    const fm = ap.faixaMes;
    const lista = S.funcs.filter((f) => { const pf = ap.porFunc[f.id]; return C.ativoEm(f, `${mk}-15`) || (pf && (pf.T || pf.F || pf.J || pf.premioDiario)) || ((M.folha || {})[f.id]); }).sort((a, b) => a.nome.localeCompare(b.nome));
    const linhas = lista.map((f) => {
      const pf = ap.porFunc[f.id] || { T: 0, F: 0, J: 0, previstos: 0, presencaPct: 0, premioDiario: 0, bonus: 0, premioTotal: 0, elegivelBonus: false, dias: [] };
      const fo = (M.folha || {})[f.id] || {};
      return { f, pf, fo, r: C.folhaFunc(f, pf, folhaMes(M, mk, f.id), S.cfg, mk, S.funcs) };
    });
    // VT do mês seguinte (pago junto no dia 1º)
    const mkProx = somaMes(mk, 1), Mp = await mes(mkProx), diaPg = C.diaPagamento(mk);
    for (const l of linhas) l.vtProx = C.folhaFunc(l.f, null, folhaProx(Mp, l.f.id), S.cfg, mkProx, S.funcs);
    const soma = (k) => C.r2(linhas.reduce((a, l) => a + l.r[k], 0));
    const nM = nomeMes(mk).split(' ')[0], nP = nomeMes(mkProx).split(' ')[0], diaPgAnt = `${mk}-01`;
    const resumo = `<section class="card"><h3>Folha de ${nM} <small>custo do mês${daPlanilha ? ' · valores vindos da planilha, todos editáveis abaixo' : ''}</small></h3>
      <div class="rola"><table class="tab resumo-folha"><thead><tr><th>Nome</th><th>Salário</th><th>Premiação</th><th>Extras</th><th>Desc.</th><th>Total</th><th>VT de ${nM}<small>pago em ${dataBR(diaPgAnt).slice(0, 5)}</small></th></tr></thead><tbody>
      ${linhas.map(({ f, r }) => `<tr data-ancora="func-${f.id}" class="clic"><td><b>${esc(f.nome)}</b><small>${r.diasTrab} dias</small></td><td>${brl(r.salario)}</td><td>${brl(r.premio)}</td><td>${r.extras ? brl(r.extras) : '—'}</td><td>${r.descontos ? '−' + brl(r.descontos) : '—'}</td><td><b>${brl(r.total)}</b></td><td>${brl(r.vt)}<small>${r.vtDias} dias</small></td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${brl(soma('salario'))}</td><td>${brl(soma('premio'))}</td><td>${brl(soma('extras'))}</td><td>${soma('descontos') ? '−' + brl(soma('descontos')) : '—'}</td><td>${brl(soma('total'))}</td><td>${brl(soma('vt'))}</td></tr>
      </tbody></table></div>
      <p class="mini">Custo de ${nM}: <b>${brl(C.r2(soma('total') + soma('vt')))}</b> (salários, premiação, extras e descontos de ${nM} + o VT de ${nM}, que foi pago adiantado em ${dataBR(diaPgAnt)}).</p></section>`;
    const somaP = (fn) => C.r2(linhas.reduce((a, l) => a + fn(l), 0)), temVA = mkProx >= (S.cfg.vaDesde || C.VA_PADRAO.vaDesde);
    const pixDia1 = (l) => C.r2(l.r.variavel + l.vtProx.vtLiq + (vaPorPix(Mp) && l.vtProx.temVa ? l.vtProx.va : 0));
    // prévia do demonstrativo que o funcionário vai ver no app (igual ao que o PDF publica)
    const pgPrevia = (l) => {
      const fo = l.fo || {}, fx = (l.r.fixos || []).filter((x) => x.ativo && !x.vt);
      return { mk, mkVt: mkProx, diaPg, premio: l.r.premio, diario: C.r2(l.pf.premioDiario || 0), bonus: C.r2(l.pf.bonus || 0), diasTrab: l.pf.T || 0, corte: l.pf.corte ? txtCorte(l.pf.corte) : '',
        extras: [...fx.filter((x) => x.sinal === '+').map((x) => ({ desc: x.desc, valor: x.valor })), ...(fo.extras || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc || 'Extra', valor: Number(e.valor) }))],
        descontos: [...fx.filter((x) => x.sinal !== '+').map((x) => ({ desc: x.desc, valor: x.valor })), ...(fo.descontos || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc || 'Desconto', valor: Number(e.valor) }))],
        vt: l.vtProx.vtLiq, vtBruto: l.vtProx.vt, vtDesc: l.vtProx.vtDesc, vtDescFerias: l.vtProx.vtDescFerias || 0, vtDias: l.vtProx.vtDias, vtDia: l.vtProx.vtDia,
        va: l.vtProx.temVa ? l.vtProx.va : 0, vaDias: l.vtProx.vaDias, vaFerDias: l.vtProx.vaFerDias || 0, vaPix: vaPorPix(Mp), gratifFora: gratifFora(M, mk), total: pixDia1(l) };
    };
    const origem = (l) => { const man = ((Mp.folha || {})[l.f.id] || {}).vtDias != null, esc2 = C.diasEscala(l.f, mkProx, S.cfg, S.funcs) != null, fer = C.diasFeriasNoMes(l.f, mkProx);
      return `${man ? `<span class="alerta">✎ dias digitados à mão</span> <button class="btn link mini" data-act="vtAuto" data-f="${l.f.id}" data-mk="${mkProx}">usar o calendário</button>` : esc2 ? 'dias pelo calendário' : '<span class="neg">sem escala: dias úteis</span>'}${fer ? ` · 🏖 ${fer} dias de férias em ${nP}` : ''}`; };
    const pagamento = `<section class="card pagamento"><h3>💵 Pagamento de ${dataBR(diaPg)}</h3>
      <p class="mini">No dia ${dataBR(diaPg)} vão juntos: o que foi <b>trabalhado em ${nM}</b> (premiação, extras, descontos) e o <b>adiantamento de ${nP}</b> (VT e VA${vaPorPix(Mp) ? ', os dois por PIX' : ' — VT por PIX e VA no cartão'}, pelos dias que cada um vai trabalhar em ${nP}).</p>
      ${temVA ? `<label class="chk va-chk"><input type="checkbox" data-vapix="${mkProx}" ${vaPorPix(Mp) ? 'checked' : ''} ${S.leitura ? 'disabled' : ''}> <b>VA de ${nP} pago por PIX</b>, somado no PIX do dia 1º <small>(desmarque quando o VA passar a ir no cartão de benefício)</small></label>` : ''}
      <label class="chk va-chk"><input type="checkbox" data-gratif="${mk}" ${gratifFora(M, mk) ? '' : 'checked'} ${S.leitura ? 'disabled' : ''}> <b>Incluir as gratificações fixas no PIX</b> (caixa, insalubridade…) <small>${gratifFora(M, mk) ? `Desmarcado: neste pagamento elas ficam de fora (vêm na folha do contador).` : 'Marcado: entram como extras no PIX do dia 1º.'}</small></label>
      <div class="va-chk corte-chk"><label>Premiação de ${nM} contada até <input type="date" data-premioate="${mk}" value="${(ap.corte && ap.corte.ate) || ''}" min="${mk}-01" max="${mk}-${C.pad(C.diasNoMes(mk))}" ${S.leitura ? 'disabled' : ''}></label> ${M.premioAte ? `<button class="btn link mini" data-act="premioAteLimpa" data-mk="${mk}">voltar ao automático</button>` : ap.corte && ap.corte.ate ? '<small>(automático: último dia com lavagens lançadas)</small>' : ''}
        <small>${ap.corte && ap.corte.ate ? `Os dias depois de ${dataBR(ap.corte.ate).slice(0, 5)} e o bônus mensal de ${nM} entram no pagamento de ${dataBR(C.diaPagamento(mkProx))}.` : `${nM} inteiro: todos os dias de trabalho do mês estão lançados. Se faltar lançar algum dia, o app conta até o último dia com lavagens e o restante (com o bônus mensal) entra no pagamento seguinte.`}${ap.corte && ap.corte.anterior ? ` Este pagamento já inclui os dias de ${nomeMes(ap.corte.mkA).split(' ')[0]} depois de ${dataBR(ap.corte.anterior).slice(0, 5)}.` : ''}</small></div>
      ${temVA && linhas.some((l) => C.diasFeriasNoMes(l.f, mkProx)) ? `<label class="chk va-chk"><input type="checkbox" data-vaferias="${mkProx}" ${Mp.vaFerias ? 'checked' : ''} ${S.leitura ? 'disabled' : ''}> <b>Pagar VA também nos dias de férias</b> em ${nP} <small>(a CCT só obriga pelos dias trabalhados; marcado, quem tira férias recebe o VA dos dias em que trabalharia. Dá para marcar ou desmarcar por pessoa na coluna VA)</small></label>` : ''}
      <div class="rola"><table class="tab resumo-folha pg2"><thead>
        <tr class="grupo"><th></th><th colspan="3">Trabalhado em ${nM}</th><th colspan="${temVA ? 3 : 2}">Adiantado para ${nP}</th><th></th></tr>
        <tr><th>Nome</th><th>Premiação</th><th>Extras</th><th>Desc.</th><th>Dias em ${nP}</th><th>VT <small>PIX</small></th>${temVA ? `<th>VA <small>${vaPorPix(Mp) ? 'PIX' : 'cartão'}</small></th>` : ''}<th>PIX no dia 1º</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr><td><b>${esc(l.f.nome)}</b><small>${origem(l)}</small></td><td>${brl(l.r.premio)}${l.pf && l.pf.corte && txtCorte(l.pf.corte) ? `<small>${txtCorte(l.pf.corte)}</small>` : ''}</td><td>${l.r.extras ? brl(l.r.extras) : '—'}</td><td>${l.r.descontos ? '−' + brl(l.r.descontos) : '—'}</td>
        <td class="adi"><input class="mini-in" inputmode="numeric" data-folha-prox="${l.f.id}" value="${l.vtProx.vtDias}" title="dias de trabalho em ${nomeMes(mkProx)} (VT e VA)"></td>
        <td class="adi">${brl(l.vtProx.vtLiq)}<small>${l.vtProx.vtDias} × ${brl(l.vtProx.vtDia)}${l.vtProx.vtDesc ? `<br>− desconto do VT ${brl(l.vtProx.vtDesc)}${l.vtProx.vtDescFerias ? ` (proporcional aos dias trabalhados: ${l.vtProx.vtDias} de ${l.vtProx.vtDescFerias})` : ''}` : ''}</small></td>
        ${temVA ? `<td class="adi">${l.vtProx.temVa ? brl(l.vtProx.va) : '—'}<small>${l.vtProx.vaDias} dias${l.vtProx.vaFerDias ? ` (${l.vtProx.vaFerDias} de férias)` : ''}</small>${l.f.semVa ? '<small>sem VA no cadastro</small>' : C.diasFeriasNoMes(l.f, mkProx) && l.vtProx.temVa != null ? `<label class="chk mini"><input type="checkbox" data-vaferiasf="${l.f.id}" data-mk="${mkProx}" ${folhaProx(Mp, l.f.id).vaFerias ? 'checked' : ''} ${S.leitura ? 'disabled' : ''}> VA nas férias</label>` : ''}</td>` : ''}
        <td><b>${brl(pixDia1(l))}</b></td></tr>
        <tr class="sub"><td colspan="${temVA ? 8 : 7}"><details class="prev-func"><summary>👁 Ver como aparece no app de ${esc(l.f.nome.split(' ')[0])}</summary>${tabPagto(pgPrevia(l))}</details></td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${brl(somaP((l) => l.r.premio))}</td><td>${brl(somaP((l) => l.r.extras))}</td><td>${somaP((l) => l.r.descontos) ? '−' + brl(somaP((l) => l.r.descontos)) : '—'}</td><td></td><td>${brl(somaP((l) => l.vtProx.vtLiq))}</td>${temVA ? `<td>${brl(somaP((l) => l.vtProx.va))}</td>` : ''}<td><b>${brl(somaP(pixDia1))}</b></td></tr>
      </tbody></table></div>
      <p class="mini">Os dias de ${nP} contam sábados, folgas trabalhadas e feriados com horário de sábado; não contam férias, folgas e dias fechados. Mudou o calendário ou as férias, muda aqui. Salários de ${nM} (${brl(somaP((l) => l.r.salario))}) são pagos à parte.</p>
      <p class="mini">Ao gerar o PDF para o financeiro, cada funcionário passa a ver no app o demonstrativo do que vai receber (em "Meus pagamentos", e em destaque no dia do pagamento).</p>
      <div class="linha"><a class="btn pdfbtn" href="#/pagtopdf/${mk}">📄 PDF para o financeiro (com PIX)</a></div></section>`;
    folha = pagamento + resumo + linhas.map(({ f, pf, fo, r }) => {
      const motivo = !ap.regraNova ? 'regra antiga: sem bônus' : !fm ? 'equipe abaixo da meta mensal' : (pf.elegivelBonus ? `meta mensal ${fm.nivel}` : `presença ${Math.round(pf.presencaPct * 100)}% < ${S.cfg.presencaMin}%`);
      const item = (k, e, i, sinal) => `<div class="item-folha"><span>${sinal}</span><input data-fitem="${f.id}" data-k="${k}" data-i="${i}" data-c="desc" value="${esc(e.desc)}" placeholder="Descrição"><input data-fitem="${f.id}" data-k="${k}" data-i="${i}" data-c="valor" inputmode="decimal" value="${fmtN(e.valor)}" class="v"><button class="x" data-act="delFolha" data-id="${f.id}" data-k="${k}" data-i="${i}">✕</button></div>`;
      return `<section class="card func" id="func-${f.id}">
        <h3>${esc(f.nome)} <small>${esc(f.funcao || 'função não definida')}</small></h3>
        <p class="mini">Trabalhou ${pf.T} · Faltas ${pf.F} · Justificadas ${pf.J}${pf.previstos ? ` · Presença ${Math.round(pf.presencaPct * 100)}%` : ''}</p>
        <div class="grade-folha">
          <label>Salário do mês (R$)<input data-folha="${f.id}" data-k="salMes" inputmode="decimal" value="${fmtN(r.salMes)}"></label>
          <label>Dias trabalhados (de 30)<input data-folha="${f.id}" data-k="diasTrab" inputmode="numeric" value="${r.diasTrab}"></label>
          <div class="calc">= salário <b>${brl(r.salario)}</b></div>
          <label>Prêmio do mês (R$)<input data-folha="${f.id}" data-k="premioManual" inputmode="decimal" value="${fo.premioManual != null ? fmtN(fo.premioManual) : ''}" placeholder="${fmtN(pf.premioTotal) || '0'}"></label>
          <div class="calc span2">${fo.premioManual != null ? `<span class="alerta">${fo.premioOrigem === 'planilha' ? 'valor da planilha' : 'valor digitado'}</span> · calculado pelo app:  ${brl(pf.premioTotal)} <button class="btn link mini" data-act="premioAuto" data-id="${f.id}">usar o calculado</button>` : `calculado: diário ${brl(pf.premioDiario)}${ap.regraNova ? ` + bônus ${brl(pf.bonus)} (${motivo})` : ' (regra antiga)'} <a href="#/demo/${mk}/${f.id}" class="tag">demonstrativo</a>`}</div>
          <label>VT de ${nomeMes(mk).split(' ')[0]} (pago em ${dataBR(mk + '-01').slice(0, 5)}): dias<input data-folha="${f.id}" data-k="vtDias" inputmode="numeric" value="${r.vtDias}"></label>
          <label>VT: valor por dia (R$)<input data-folha="${f.id}" data-k="vtDia" inputmode="decimal" value="${fmtN(r.vtDia)}"></label>
          <div class="calc">= VT <b>${brl(r.vt)}</b></div>
        </div>
        ${r.fixos.length ? `<h4>Lançamentos fixos</h4>${r.fixos.map((x) => `<div class="item-folha ${x.ativo ? '' : 'riscado'}"><span>${x.sinal === '+' ? '+' : '−'}</span><span class="fixo-desc">${esc(x.desc)} <span class="tag">fixo${x.pct != null ? ` ${pct(x.pct)} do ${x.base === 'minimo' ? 'sal. mínimo' : 'sal. base'}${x.limite != null && x.valor >= x.limite ? ' · limitado ao VT' : ''}` : ''}${x.vt ? ' · sai do VT pago no dia 1º' : ''}</span></span><b>${brl(x.valor)}</b><button class="btn link mini" data-act="fixoMes" data-id="${f.id}" data-i="${x.i}">${x.ativo ? 'não lançar' : 'lançar'}</button></div>`).join('')}` : ''}
        <h4>Extras</h4>
        ${(fo.extras || []).map((e, i) => item('extras', e, i, '+')).join('') || '<p class="mini">Nenhum extra neste mês.</p>'}
        <button class="btn link" data-act="addFolhaItem" data-id="${f.id}" data-k="extras">+ Extra</button>
        <h4>Descontos</h4>
        ${(fo.descontos || []).map((e, i) => item('descontos', e, i, '−')).join('') || '<p class="mini">Nenhum desconto neste mês.</p>'}
        <button class="btn link" data-act="addFolhaItem" data-id="${f.id}" data-k="descontos">+ Desconto</button>
        <div class="total-folha"><span>Total a pagar</span><b>${brl(r.total)}</b></div>
        <p class="mini">Salário ${brl(r.salario)} · no dia ${dataBR(diaPg).slice(0, 5)}: prêmio ${brl(r.premio)}${r.extras ? ` + extras ${brl(r.extras)}` : ''}${r.descontos ? ` − descontos ${brl(r.descontos)}` : ''} = <b>${brl(r.variavel)}</b> (+ VT do mês seguinte). VT deste mês (pago em ${dataBR(mk + '-01').slice(0, 5)}): ${brl(r.vt)}.</p>
        <input class="obs" data-folha="${f.id}" data-k="obs" placeholder="Observação (ex.: pago em 05/12)" value="${esc(fo.obs || '')}">
      </section>`;
    }).join('') + ((M.folhaLegado || []).length ? `<section class="card"><details><summary class="mini">Ver a folha original da planilha</summary>
      <table class="tab"><thead><tr><th>Nome</th><th>Salário</th><th>Prêmio</th><th>Desc.</th><th>Total</th></tr></thead><tbody>
      ${M.folhaLegado.map((e) => `<tr><td>${esc(e.nome)}<small>${e.diasTrab}/${e.diasMes} dias${e.vtDias ? ` · VT ${e.vtDias}×${brl(e.vtDia)}` : ''}${e.obs ? ' · ' + esc(e.obs) : ''}</small></td><td>${brl(e.salario)}</td><td>${brl(e.premio ?? e.extras)}</td><td>${e.descontos ? brl(e.descontos) : ''}</td><td><b>${brl(e.total)}</b></td></tr>`).join('')}
      </tbody></table><button class="btn link perigo" data-act="folhaRestaurar">Desfazer minhas alterações e voltar aos valores da planilha</button></details></section>` : '');
  }

  const ficha = (f) => `
    <details class="cad" ${S.fichaAberta === f.id ? 'open' : ''} data-ficha="${f.id}"><summary>${esc(f.nome)} <small>${f.ativo === false ? 'inativo' : `${esc(f.funcao || '')} · ${brl(f.salario)}`}</small></summary>
      ${S.fin ? `<form class="fFunc" data-id="${f.id}"><div class="grade2">
          <label>Salário (R$/mês)<input name="salario" inputmode="decimal" value="${fmtN(f.salario)}"></label>
          <label>VT por dia (R$)<input name="vtDia" inputmode="decimal" value="${fmtN(f.vtDia)}"></label>
          <label>Dias de VT por mês<input name="vtDiasPadrao" inputmode="numeric" value="${f.vtDiasPadrao || ''}" placeholder="= dias trabalhados"></label>
          <label>VA do mês cheio (R$)<input name="vaMes" inputmode="decimal" value="${f.vaMes ? fmtN(f.vaMes) : ''}" placeholder="CCT: ${fmtN((S.cfg.cct || {}).va || 300)}"></label>
          <label class="chk"><input type="checkbox" name="semVa" ${f.semVa ? 'checked' : ''}> Não recebe VA</label>
          <label>Chave PIX<input name="pix" value="${esc(f.pix || '')}"></label></div>
        <button class="btn grande">Salvar</button></form>` : `<form class="fFunc" data-id="${f.id}">
        <div class="grade2">
          <label>Nome<input name="nome" value="${esc(f.nome)}" required></label>
          <label>Função<select name="funcao">${['', 'lavador', 'atendente'].map((o) => `<option ${f.funcao === o ? 'selected' : ''} value="${o}">${o || '—'}</option>`).join('')}</select></label>
          <label>Salário (R$/mês)<input name="salario" inputmode="decimal" value="${fmtN(f.salario)}"></label>
          <label>VT por dia (R$)<input name="vtDia" inputmode="decimal" value="${fmtN(f.vtDia)}"></label>
          <label>Dias de VT por mês<input name="vtDiasPadrao" inputmode="numeric" value="${f.vtDiasPadrao || ''}" placeholder="= dias trabalhados"></label>
          <label>VA do mês cheio (R$)<input name="vaMes" inputmode="decimal" value="${f.vaMes ? fmtN(f.vaMes) : ''}" placeholder="CCT: ${fmtN((S.cfg.cct || {}).va || 300)}"></label>
          <label class="chk"><input type="checkbox" name="semVa" ${f.semVa ? 'checked' : ''}> Não recebe VA</label>
          <label>Telefone<input name="telefone" inputmode="tel" value="${esc(f.telefone || '')}"></label>
          <label>Admissão<input type="date" name="admissao" value="${f.admissao || ''}"></label>
          <label>Desligamento<input type="date" name="desligamento" value="${f.desligamento || ''}"></label>
          <label>Chave PIX<input name="pix" value="${esc(f.pix || '')}"></label>
          <label class="chk"><input type="checkbox" name="ativo" ${f.ativo !== false ? 'checked' : ''}> Ativo</label>
        </div>
        ${fichaHorario(f)}
        <button class="btn grande">Salvar cadastro</button>
      </form>`}
      <h4>Lançamentos fixos todo mês</h4>
      ${fixosExplicados(f)}
      <form class="linha fFixo" data-id="${f.id}">
        <select name="sinal" style="max-width:4.2rem"><option value="+">+</option><option value="-">−</option></select>
        <input name="desc" placeholder="Descrição" required>
        <input name="valor" inputmode="decimal" placeholder="valor" required style="max-width:4.8rem">
        <select name="tipo" style="max-width:6.4rem"><option value="valor">R$</option><option value="pct">% do salário base</option><option value="pctMin">% do salário mínimo</option></select>
        <button class="btn">+</button>
      </form>
      ${f.ativo === false && !S.fin ? `<button class="btn link perigo" data-act="excluirFunc" data-id="${f.id}">Excluir funcionário</button>` : ''}
    </details>`;

  const corpo = `
  ${S.fin ? '' : `<a class="btn link" href="#/escala">📅 Escala 5x2 e sábados</a>
  <a class="btn link" href="#/ferias">🏖️ Férias</a>
  <a class="btn link" href="#/comunicados">📢 Comunicados para a equipe</a>
  <a class="btn link" href="#/compras">🛒 Lista de compras</a>
  <a class="btn link" href="#/caixa">📒 Livro do caixa</a>
  <a class="btn link" href="#/ponto">🕒 Ponto e acesso da equipe</a>
  <a class="btn link" href="#/banco">⏱ Banco de horas da equipe</a>
  ${S.fin ? '' : `<span class="linha ver-como"><select id="verComoSel"><option value="">👁 Ver o app como…</option>${S.funcs.filter((f) => f.ativo !== false).map((f) => `<option value="${f.id}">${esc(f.nome)}</option>`).join('')}</select></span>`}
  <a class="btn link" href="#/cct">⚖️ Comparativo hoje × regra nova (CCT)</a>`}
  <div class="navdata"><a class="btn ic" href="#/equipe/${somaMes(mk, -1)}">‹</a><b class="titmes">${nomeMes(mk)}</b><a class="btn ic" href="#/equipe/${somaMes(mk, 1)}">›</a></div>
  ${folha}
  <section class="card">
    <h3>${S.fin ? 'Salário, VT e PIX de cada um' : 'Cadastro de funcionários'}</h3>
    <p class="mini">${S.fin ? 'Salário, VT, PIX' : 'Salário, VT, telefone, PIX'} e lançamentos fixos (que entram todo mês na folha). Extras e descontos de um mês só são lançados na folha, acima.</p>
    ${[...S.funcs].sort((a, b) => (b.ativo !== false) - (a.ativo !== false) || a.nome.localeCompare(b.nome)).map(ficha).join('')}
    ${S.fin ? '' : '<form class="linha" id="fNovoFunc"><input name="nome" placeholder="Novo funcionário" required><button class="btn">+ Adicionar</button></form>'}
  </section>`;
  $app.innerHTML = moldura(corpo, S.fin ? 'Folha de pagamento' : 'Equipe e folha');
  preencherVerComo().catch(() => {});
  S.ctxEquipe = mk;

  document.querySelectorAll('details[data-ficha]').forEach((d) => d.addEventListener('toggle', () => { if (d.open) S.fichaAberta = d.dataset.ficha; else if (S.fichaAberta === d.dataset.ficha) S.fichaAberta = null; }));
  document.querySelectorAll('.fExtra').forEach((fm) => fm.onsubmit = (ev) => {
    ev.preventDefault(); const fd = new FormData(fm); const id = fm.dataset.id;
    M.folha = M.folha || {}; M.folha[id] = M.folha[id] || {}; const k = fd.get('k');
    (M.folha[id][k] = M.folha[id][k] || []).push({ desc: fd.get('desc').trim(), valor: num(fd.get('valor')) });
    salvarMes(mk); telaEquipe(mk);
  });
  document.querySelectorAll('.fFunc').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault(); const fd = new FormData(fm); const f = S.funcs.find((x) => x.id === fm.dataset.id);
    if (S.fin) Object.assign(f, { salario: num(fd.get('salario')), vtDia: num(fd.get('vtDia')), vtDiasPadrao: num(fd.get('vtDiasPadrao')) || null, vaMes: num(fd.get('vaMes')) || null, semVa: !!fd.get('semVa'), pix: fd.get('pix').trim() });
    else Object.assign(f, { nome: fd.get('nome').trim(), funcao: fd.get('funcao'), salario: num(fd.get('salario')), vtDia: num(fd.get('vtDia')), vtDiasPadrao: num(fd.get('vtDiasPadrao')) || null, vaMes: num(fd.get('vaMes')) || null, semVa: !!fd.get('semVa'),
      telefone: fd.get('telefone').trim(), pix: fd.get('pix').trim(), admissao: fd.get('admissao') || null, desligamento: fd.get('desligamento') || null, ativo: !!fd.get('ativo'),
      horario: lerFichaHorario(fd) });
    agendarPortal();
    await salvarFunc(f); toast('Cadastro salvo'); telaEquipe(mk);
  });
  document.querySelectorAll('.fFixo').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault(); const fd = new FormData(fm); const f = S.funcs.find((x) => x.id === fm.dataset.id);
    const tp = fd.get('tipo');
    (f.fixos = f.fixos || []).push({ desc: fd.get('desc').trim(), sinal: fd.get('sinal'), tipo: tp === 'pctMin' ? 'pct' : tp, ...(tp === 'pctMin' ? { base: 'minimo' } : tp === 'pct' ? { base: 'salario' } : {}), valor: num(fd.get('valor')) });
    S.fichaAberta = f.id; await salvarFunc(f); toast('Lançamento fixo salvo'); telaEquipe(mk);
  });
  const nf = document.getElementById('fNovoFunc'); if (nf) nf.onsubmit = async (ev) => {
    ev.preventDefault(); const nome = new FormData(ev.target).get('nome').trim();
    let id = slug(nome) || 'func'; while (S.funcs.find((f) => f.id === id)) id += '2';
    const base = S.funcs.find((x) => x.ativo !== false) || {};
    const f = { id, nome, funcao: '', salario: base.salario || 0, vtDia: base.vtDia || 22, ativo: true, admissao: hojeISO() };
    S.funcs.push(f); S.fichaAberta = id; await salvarFunc(f); toast('Adicionado. Confira salário, VT e admissão.'); telaEquipe(mk);
  };
}

function prepararFolhaDaPlanilha(M, mk) {
  const base = C.folhaDaPlanilha(M, mk);
  M.folha = M.folha || {};
  for (const [id, fo] of Object.entries(base)) M.folha[id] = { ...fo, ...(M.folha[id] || {}) };
  M.folhaApp = true; // passa a valer a folha do app (salva na primeira alteração)
}

// ---------- PONTO VIRTUAL e PORTAL DO FUNCIONÁRIO ----------
const REGRAS_FIRESTORE = (emails) => `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // administradores: veem e alteram tudo
    function admin() {
      return request.auth != null && request.auth.token.email in [${emails.map((e) => `'${e}'`).join(', ')}];
    }
    function acesso() {
      return get(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid)).data;
    }
    // função do colega de férias passada para quem cobre, só durante as férias
    function delegAtiva(d) {
      return d != null && request.time >= d.de && request.time <= d.ate;
    }
    // funcionário com acesso liberado, só para os próprios dados
    function funcionario(fid) {
      return request.auth != null
        && exists(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid))
        && acesso().funcId == fid;
    }
    // sócios: veem tudo; só alteram se o administrador liberar (nunca os acessos)
    function socio() {
      return request.auth != null && request.auth.token.email != null
        && exists(/databases/$(database)/documents/socios/$(request.auth.token.email));
    }
    function socioEdita() {
      return socio() && get(/databases/$(database)/documents/socios/$(request.auth.token.email)).data.podeEditar == true;
    }
    match /{colecao}/{documento=**} {
      allow read: if admin() || socio();
      allow write: if admin() || (socioEdita() && !(colecao in ['socios', 'equipeAcesso']));
    }
    match /equipeAcesso/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
    }
    match /config/local {
      allow read: if request.auth != null;
    }
    match /portal/{fid} {
      allow read: if funcionario(fid);
    }
    // comunicados (PDFs): só os publicados e endereçados ao funcionário
    function veComunicado(d) {
      return request.auth != null && d.publicado == true
        && ((exists(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid))
              && (d.todos == true || acesso().funcId in d.para))
            || perfilNF());
    }
    match /comunicados/{id} {
      allow read: if veComunicado(resource.data);
    }
    match /comunicadosArq/{id} {
      allow read: if veComunicado(resource.data);
    }
    // confirmação de leitura: o funcionário só registra a própria, com a hora do servidor
    match /comunicadosLidos/{id} {
      allow create, update: if request.resource.data.fid is string
        && (funcionario(request.resource.data.fid)
            || (perfilNF() && request.resource.data.fid == 'nf:' + request.auth.token.email))
        && id == request.resource.data.com + '_' + request.resource.data.fid
        && request.resource.data.em == request.time;
    }
    // notas fiscais: funcionários liberados pedem e enviam ao cliente; o perfil "Nota fiscal" emite
    function podeNF() {
      return request.auth != null
        && exists(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid))
        && (acesso().nf == true || delegAtiva(acesso().get('deleg', {}).get('nf', null)));
    }
    function perfilNF() {
      return request.auth != null && request.auth.token.email != null
        && exists(/databases/$(database)/documents/perfisNF/$(request.auth.token.email));
    }
    match /perfisNF/{email} {
      allow read: if request.auth != null && request.auth.token.email == email;
    }
    match /avisosFerias/{id} {
      allow read: if admin() || perfilNF();
      allow create, delete: if admin();
      allow update: if admin() || (perfilNF() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['encaminhado', 'encaminhadoEm', 'encaminhadoPor']));
    }
    match /nfs/{id} {
      allow read: if podeNF() || perfilNF();
      allow create: if podeNF()
        && request.resource.data.solicitante == acesso().funcId
        && request.resource.data.status == 'pendente'
        && request.resource.data.criado == request.time;
      allow update: if (perfilNF()
          && resource.data.status in ['pendente', 'emitida']
          && request.resource.data.status == 'emitida'
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'nf'])
          && request.resource.data.nf.em == request.time)
        || (podeNF()
          && resource.data.status in ['emitida', 'enviada']
          && request.resource.data.status == 'enviada'
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'enviada'])
          && request.resource.data.enviada.fid == acesso().funcId
          && request.resource.data.enviada.em == request.time);
    }
    // contas a pagar: o perfil "Nota fiscal" com esse acesso vê, lança e paga; as sigilosas (salários etc.) ficam com administradores, sócios e o perfil financeiro
    function perfilContas() {
      return perfilNF() && get(/databases/$(database)/documents/perfisNF/$(request.auth.token.email)).data.get('contas', false) == true;
    }
    // financeiro completo: vê tudo do dinheiro e edita, menos o lançamento do dia (meses.dias), os acessos e os ajustes
    function perfilFin() {
      return perfilNF() && get(/databases/$(database)/documents/perfisNF/$(request.auth.token.email)).data.get('financeiro', false) == true;
    }
    function camposMesFin() {
      return ['despesas', 'despesasLegado', 'semAuto', 'folha', 'folhaApp', 'pagamentoPdf'];
    }
    match /meses/{mk} {
      allow read: if perfilFin();
      allow create: if perfilFin() && request.resource.data.keys().hasOnly(camposMesFin().concat(['dias']))
        && request.resource.data.get('dias', {}).size() == 0;
      allow update: if perfilFin() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(camposMesFin());
    }
    match /funcionarios/{fid} {
      allow read: if perfilFin();
      allow update: if perfilFin() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['salario', 'vtDia', 'vtDiasPadrao', 'vaMes', 'semVa', 'pix', 'fixos']);
    }
    match /config/app {
      allow read: if perfilFin();
      allow update: if perfilFin() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['fornecedores', 'categorias', 'materiais']);
    }
    match /valoresReais/{mk} {
      allow read, create, update: if perfilFin();
    }
    match /extrato/{mk} {
      allow read: if perfilFin();
    }
    match /sulgas/{id} {
      allow read: if perfilFin();
    }
    match /frota/{id} {
      allow read: if perfilFin();
    }
    function contaLiberada(d) {
      return d.tipo == 'pagar' && d.sigilosa == false;
    }
    match /contas/{id} {
      allow read, create, update: if perfilFin();
      allow read: if perfilContas() && contaLiberada(resource.data);
      allow create: if perfilContas() && contaLiberada(request.resource.data) && !('origem' in request.resource.data) && !('mesLancado' in request.resource.data);
      allow update: if perfilContas() && contaLiberada(resource.data) && contaLiberada(request.resource.data)
        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['origem', 'mesLancado']);
    }
    match /nfsArq/{id} {
      allow read: if podeNF() || perfilNF();
      allow create: if (podeNF() && id.matches('.*_anexo_[0-9]+')) || (perfilNF() && id.matches('.*_nf_[0-9]+'));
      allow update: if perfilNF() && id.matches('.*_nf_[0-9]+');
    }
    // lista de compras: funcionários liberados pedem; só o administrador registra entregas
    function podeCompras() {
      return request.auth != null
        && exists(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid))
        && (acesso().compras == true || delegAtiva(acesso().get('deleg', {}).get('compras', null)));
    }
    match /compras/{id} {
      allow read: if podeCompras();
      allow create: if podeCompras()
        && request.resource.data.solicitante == acesso().funcId
        && request.resource.data.status == 'pedido'
        && request.resource.data.criado == request.time;
    }
    // registro de acessos: cada usuário grava só o próprio, com a hora do servidor (ler: só administrador)
    match /logAcessos/{id} {
      allow create: if request.auth != null
        && request.resource.data.uid == request.auth.uid
        && request.resource.data.em == request.time;
    }
    // livro do caixa: atendentes liberados leem e escrevem (não alteram nem apagam)
    function podeCaixa() {
      return request.auth != null
        && exists(/databases/$(database)/documents/equipeAcesso/$(request.auth.uid))
        && (acesso().caixa == true || delegAtiva(acesso().get('deleg', {}).get('caixa', null)));
    }
    match /caixaNotas/{id} {
      allow read: if podeCaixa();
      allow create: if podeCaixa()
        && request.resource.data.autor == acesso().funcId
        && request.resource.data.criado == request.time;
    }
    match /ponto/{fid}/marcas/{m} {
      allow read: if funcionario(fid);
      // só marca o horário de agora (do servidor), não edita nem apaga
      allow create: if funcionario(fid)
        && request.resource.data.ts == request.time
        && request.resource.data.manual == false
        && request.resource.data.tipo in ['entrada', 'almoco', 'volta', 'saida'];
    }
  }
}`;

async function localTrabalho() { return { ...P.LOCAL_PADRAO, ...((await S.store.get('config', 'local')) || {}) }; }

function pegarPosicao() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Este aparelho não informa a localização.'));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => rej(new Error(e.code === 1 ? 'Permita o acesso à localização para bater o ponto (nas configurações do navegador).' : 'Não consegui pegar a localização. Tente de novo ao ar livre.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

// incentivo do dia: carros, premiação e quanto a mais cada um ganha batendo a próxima meta
function ticketMedio(ap) { return ap.tot.pagas ? C.r2(ap.tot.valorPagas / ap.tot.pagas) : 60; }
function diasUteisRestantes(iso) { const [y, m] = iso.split('-').map(Number), ult = new Date(y, m, 0).getDate(); let n = 0; for (let d = Number(iso.slice(8)) + 1; d <= ult; d++) { const w = new Date(y, m - 1, d).getDay(); if (w >= 1 && w <= 6) n++; } return n; }
function incentivoHoje(M, ap) {
  const iso = hojeISO(), dia = (M.dias || {})[iso.slice(8)], p = C.premioDia(dia, iso, S.cfg), tk = ticketMedio(ap);
  const out = { dia: iso, contados: p.contados, premio: p.porPessoa, pct: p.faixa ? p.faixa.pct : null, ticket: tk, regraNova: C.regraNova(iso, S.cfg) };
  if (out.regraNova) {
    // com alguém de férias, a parte dele é dividida entre os que trabalham
    const pres = C.presencaDia(dia || {}, iso, S.funcs, [], S.cfg), np = Object.values(pres).filter((x) => x === 'T').length, nf = np ? C.feriasQueTrabalhariam(iso, pres, S.funcs, S.cfg) : 0, k = nf ? (np + nf) / np : 1;
    out.premio = C.r2(p.porPessoa * k); if (nf) out.feriasParte = nf;
    const pr = C.proximaFaixa(p.contados, iso, S.cfg);
    if (pr) { const novo = C.r2((p.base + pr.faltam * tk) * pr.pct / 100 * k); out.prox = { faltam: pr.faltam, pct: pr.pct, premio: novo, ganho: C.r2(novo - out.premio) }; }
  } else {
    // regra antiga: cada lavagem paga a mais aumenta o percentual e a base
    const a = C.apuraDia(dia, S.cfg), mais = C.premioAntigo({ ...a, pagas: a.pagas + 1, valorPagas: a.valorPagas + tk }, S.cfg);
    out.mais1 = { premio: mais.total, ganho: C.r2(mais.total - p.porPessoa) };
  }
  return out;
}

// valores de cada funcionário, publicados para o app dele (mês atual e anterior)
function valoresFunc(f, mk, M, ap, Mp) {
  const pf = ap.porFunc[f.id] || { T: 0, F: 0, J: 0, previstos: 0, presencaPct: 0, premioDiario: 0, bonus: 0, premioTotal: 0, elegivelBonus: false };
  const fo = (M.folha || {})[f.id] || {};
  const r = C.folhaFunc(f, pf, folhaMes(M, mk, f.id), S.cfg, mk, S.funcs);
  const mkProx = somaMes(mk, 1), vtProx = C.folhaFunc(f, null, folhaProx(Mp, f.id), S.cfg, mkProx, S.funcs);
  const prox = ap.regraNova ? (S.cfg.faixasMes || []).find((x) => x.min > ap.tot.contados) : null;
  return {
    salario: r.salario, diasTrab: r.diasTrab, premio: r.premio, premioDiario: C.r2(pf.premioDiario || 0), bonus: C.r2(pf.bonus || 0),
    trabalhou: pf.T, faltas: pf.F, justificadas: pf.J, presenca: pf.previstos ? Math.round(pf.presencaPct * 100) : null,
    extras: (r.fixos || []).filter((x) => x.ativo && x.sinal === '+').map((x) => ({ desc: x.desc, valor: x.valor })).concat((fo.extras || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc, valor: Number(e.valor) }))),
    descontos: (r.fixos || []).filter((x) => x.ativo && !x.vt && x.sinal !== '+').map((x) => ({ desc: x.desc, valor: x.valor })).concat((fo.descontos || []).filter((e) => Number(e.valor)).map((e) => ({ desc: e.desc, valor: Number(e.valor) }))),
    vt: r.vt, variavel: r.variavel, vtProx: vtProx.vt, vaProx: vtProx.temVa ? vtProx.va : 0, vaDiasProx: vtProx.vaDias, pagarDia1: C.r2(r.variavel + vtProx.vtLiq + (vaPorPix(Mp) && vtProx.temVa ? vtProx.va : 0)), vaPix: vaPorPix(Mp), diaPg: C.diaPagamento(mk),
    regraNova: !!ap.regraNova, carrosEquipe: ap.tot.contados, proxMeta: prox ? { carros: prox.min, valor: prox.valor } : null,
    hoje: mk === mkDe(hojeISO()) ? incentivoHoje(M, ap) : null,
    extrasHoras: C.r2(((fo.extras || []).filter((e) => e.ponto)).reduce((a, e) => a + (Number(e.valor) || 0), 0)),
    restamDias: mk === mkDe(hojeISO()) ? diasUteisRestantes(hojeISO()) : 0,
  };
}
// o Firestore não aceita lista dentro de lista: converte a de dentro em objeto {0:…,1:…}
function semArraysAninhados(v, dentroDeLista = false) {
  if (Array.isArray(v)) { const l = v.map((x) => semArraysAninhados(x, true)); return dentroDeLista ? Object.fromEntries(l.map((x, i) => [i, x])) : l; }
  if (v && typeof v === 'object' && !(v instanceof Date) && !(typeof v.toDate === 'function')) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, semArraysAninhados(x, false)]));
  return v;
}
async function publicarPortais(silencioso) {
  if (!S.acessos) S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  if (!S.acessos.length) return 0;
  const atual = mkDe(hojeISO()), meses = [somaMes(atual, -1), atual], dados = {};
  for (const mk of meses) {
    const M = await mes(mk), Mp = await mes(somaMes(mk, 1));
    dados[mk] = { M, Mp, ap: await ajustarCorte(mk, M, C.apuraMes(mk, M, S.cfg, S.funcs)) };
  }
  // histórico de pagamentos impressos (até 24 meses para trás)
  const pagos = [];
  for (let i = 0, mk = atual; i <= 24 && mk >= '2026-01'; i++, mk = somaMes(mk, -1)) {
    const M = dados[mk] ? dados[mk].M : await mes(mk).catch(() => null);
    if (M && M.pagamentoPdf) pagos.push({ mk, pp: M.pagamentoPdf });
  }
  const nfWhats = ((await S.store.list('perfisNF').catch(() => [])).find((p) => p.whats) || {}).whats || '';
  const coms = (await S.store.list('comunicados').catch(() => [])).filter((c) => c.publicado).sort((a, b) => (a.criado < b.criado ? 1 : -1));
  let n = 0; const erros = [];
  // cada parte é protegida: se uma falhar (dado estranho), o resto (pagamentos, comunicados…) é publicado mesmo assim
  const tenta = async (f, oque, fn, padrao) => { try { return await fn(); } catch (e) { erros.push(`${f.nome.split(' ')[0]} (${oque}): ${e.message}`); console.error(oque, e); return padrao; } };
  for (const fid of new Set(S.acessos.map((a) => a.funcId))) {
    const f = S.funcs.find((x) => x.id === fid); if (!f) continue;
    const doc = { nome: f.nome, horario: await tenta(f, 'horário', () => horarioEfetivo(f, E.addDias(hojeISO(), -35), E.addDias(hojeISO(), 70)), {}), escala: await tenta(f, 'escala', () => escalaParaFunc(f), null), atualizado: new Date().toISOString(), meses: {} };
    for (const mk of meses) doc.meses[mk] = { ...(await tenta(f, `valores ${mk}`, () => valoresFunc(f, mk, dados[mk].M, dados[mk].ap, dados[mk].Mp), {})), banco: await tenta(f, `banco ${mk}`, () => bancoAcumulado(f, mk), null) };
    doc.pagamentos = pagos.filter((x) => x.pp.linhas && x.pp.linhas[fid]).map((x) => ({ mk: x.mk, diaPg: x.pp.diaPg, mkVt: x.pp.mkVt, gerado: x.pp.gerado, ...x.pp.linhas[fid] }));
    doc.telefone = f.telefone || '';
    doc.servicos = (S.cfg.precos || []).filter((p) => p.nome && Number(p.valor) > 0).map((p) => ({ nome: p.nome, valor: Number(p.valor) })).sort((a, b) => a.valor - b.valor);
    doc.nfWhats = nfWhats;
    doc.produtos = produtosCfg();
    doc.tolerancias = {}; for (let i = -1; i <= 45; i++) { const dia = E.addDias(hojeISO(), i), t = tolEspDe(fid, dia); if (t) doc.tolerancias[dia] = t; }
    doc.comunicados = coms.filter((c) => c.todos || (c.para || []).includes(fid)).map((c) => ({ id: c.id, titulo: c.titulo, descricao: c.descricao || '', criado: c.criado, publicadoEm: c.publicadoEm || c.criado, partes: c.partes, nomeArq: c.nomeArq }));
    try { await S.store.set('portal', fid, semArraysAninhados(doc)); n++; } catch (e) { erros.push(`${f.nome.split(' ')[0]} (gravar): ${e.message}`); }
  }
  S.errosPortal = erros;
  if (erros.length) toast(`App dos funcionários: ${n} atualizado(s), mas houve erro em ${erros.length} parte(s): ${erros.slice(0, 2).join(' · ')}`, true);
  else if (!silencioso) toast(`Valores atualizados no app de ${n} funcionário${n === 1 ? '' : 's'}`);
  return n;
}
// sábados do mês atual e do próximo (quem trabalha) e as folgas da pessoa, para o app dela
function escalaParaFunc(f) {
  const ctx = ctxEscala(), hoje = hojeISO(), mks = [mkDe(hoje), somaMes(mkDe(hoje), 1), somaMes(mkDe(hoje), 2)], out = { desde: ctx.desde, meses: {}, folgas: [] };
  const nomeCurto = (id) => ((S.funcs.find((x) => x.id === id) || {}).nome || '').split(' ')[0];
  for (const mk of mks) out.meses[mk] = E.sabadosDoAno(Number(mk.slice(0, 4))).filter((sb) => sb.startsWith(mk)).map((sb) => ({ sab: sb, fechado: !!ctx.fechados[sb], nomes: (ctx.sabados[sb] || []).map(nomeCurto), eu: E.trabalhaSabado(f.id, sb, ctx.sabados) }));
  const p = ctx.pessoas.find((x) => x.id === f.id);
  out.folgasTrab = [];
  if (p) for (let iso = hoje; iso <= E.addDias(hoje, 62); iso = E.addDias(iso, 1)) if (E.folgaAposSabado(p, iso, ctx)) { if (E.diaDe(p, iso, ctx).t) out.folgasTrab.push(iso); else out.folgas.push(iso); }
  // calendário da equipe: em cada dia, o que ele faz (com horário) e só o primeiro nome dos colegas que trabalham ou estão de férias
  const mk0 = mkDe(hoje) < mkDe(ctx.desde) ? mkDe(ctx.desde) : mkDe(hoje); // antes da escala 5x2 não mostra
  out.cal = { meses: [mk0, somaMes(mk0, 1)], dias: {}, legenda: ctx.pessoas.filter((p) => p.id !== f.id).map((p) => ({ a: String(p.nome || '').slice(0, 3), n: String(p.nome || '').split(' ')[0] })), eu: String(f.nome || '').split(' ')[0] };
  for (const mk of out.cal.meses) {
    const [y, m] = mk.split('-').map(Number);
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const iso = `${mk}-${C.pad(d)}`, x = diaEscala(iso, ctx);
      if (x.tipo !== 'aberto') { out.cal.dias[iso] = { t: x.tipo === 'fechado' ? 'f' : 'd' }; continue; }
      const meu = x.trab.find((t) => t.p.id === f.id), fer = (x.ferias || []).some((q) => q.id === f.id);
      out.cal.dias[iso] = {
        t: 'a', esp: x.esp ? 1 : 0, sab: new Date(iso + 'T12:00').getDay() === 6 ? 1 : 0,
        eu: meu ? { e: E.mh(meu.t.e), s: E.mh(meu.t.s), ft: meu.motivo === 'folga trabalhada' ? 1 : 0 } : fer ? 'ferias' : 'folga',
        o: x.trab.filter((t) => t.p.id !== f.id).map((t) => nomeCurto(t.p.id)),
        fe: (x.ferias || []).filter((q) => q.id !== f.id).map((q) => nomeCurto(q.id)),
      };
    }
  }
  return out;
}
// banco de horas do mês: saldo (trabalhado − previsto) dos dias com marcação que não foram pagos como extra
// sábado curto: na semana em que trabalha no sábado a escala soma menos que o limite semanal (ex.: 39h21 de 42h).
// Essa diferença não vira saldo negativo: fica "a compensar" no mês e é abatida das horas a mais trabalhadas
// no mesmo mês (ex.: quando cobre a folga de um colega na quarta). Só o que passar disso vai para o banco.
// dias: [{ iso, livre }] com livre = saldo do dia que não foi pago como extra (só dias com marcação)
function compensaSabados(dias, h) {
  const porSemana = {}; let falta = 0;
  for (const d of dias) {
    if (new Date(d.iso + 'T12:00').getDay() !== 6) continue; // só sábados trabalhados
    const seg = E.addDias(d.iso, -5);
    let prev = 0; for (let i = 0; i < 6; i++) { const e = P.expediente(h, E.addDias(seg, i)); prev += e ? e.previsto : 0; }
    const f = Math.max(0, E.limites(d.iso, ctxEscala()).semana - prev);
    if (f) { porSemana[seg] = { falta: f }; falta += f; }
  }
  const pos = dias.reduce((a, d) => a + Math.max(0, d.livre), 0);
  const total = Math.min(falta, pos);
  return { total, falta, porSemana };
}
// ---------- tolerância especial do ponto (dia + funcionários) ----------
// cfg.tolEsp = [{ id, dia, funcs: [ids] | [] (todos), antes, depois, motivo }]
const tolEspDe = (fid, dia, cfg = S.cfg) => {
  const l = ((cfg && cfg.tolEsp) || []).filter((t) => t.dia === dia && (!t.funcs || !t.funcs.length || t.funcs.includes(fid)));
  return l.length ? { antes: Math.max(...l.map((t) => Number(t.antes) || 0)), depois: Math.max(...l.map((t) => Number(t.depois) || 0)), motivo: l.map((t) => t.motivo).filter(Boolean).join(' · ') } : null;
};
// a janela do dia: a combinada, ampliada pela tolerância especial (nunca diminui)
const janelaComTol = (local, tol) => (tol ? { ...local, antes: Math.max(Number(local.antes ?? P.JANELA_PADRAO.antes), tol.antes), depois: Math.max(Number(local.depois ?? P.JANELA_PADRAO.depois), tol.depois) } : local);
function blocoTolEsp(funcs, jan) {
  const hoje = hojeISO(), lista = ((S.cfg.tolEsp || []).filter((t) => t.dia >= hoje)).sort((a, b) => a.dia.localeCompare(b.dia));
  const nome = (id) => ((S.funcs.find((x) => x.id === id) || {}).nome || '?').split(' ')[0];
  return `<section class="card"><h3>Tolerância especial em um dia</h3>
    <p class="mini">Para um dia específico (chuva, trânsito, evento…), libere os botões mais cedo e/ou até mais tarde só para quem você escolher. Vale além da tolerância combinada (${jan.antes} min antes · ${jan.depois} min depois).</p>
    ${lista.length ? lista.map((t) => `<div class="item-folha"><span class="fixo-desc"><b>${dataBR(t.dia)}</b> · ${t.funcs && t.funcs.length ? t.funcs.map(nome).join(', ') : 'todos'} · ${t.antes} min antes · ${t.depois} min depois${t.motivo ? ` · <i>${esc(t.motivo)}</i>` : ''}</span>${S.leitura ? '' : `<button class="btn link mini perigo" data-act="tolDel" data-id="${t.id}">remover</button>`}</div>`).join('') : '<p class="mini">Nenhuma tolerância especial marcada.</p>'}
    ${S.leitura ? '' : `<form id="fTolEsp">
      <div class="grade-folha">
        <label>Dia<input type="date" name="dia" value="${hoje}" min="${hoje}" required></label>
        <label>Liberar antes da entrada (min)<input name="antes" inputmode="numeric" value="${Math.max(60, jan.antes)}" required></label>
        <label>Até depois da saída (min)<input name="depois" inputmode="numeric" value="${jan.depois}" required></label>
        <label>Motivo (opcional)<input name="motivo" placeholder="ex.: greve de ônibus"></label>
      </div>
      <fieldset class="destinos"><legend>Para quem</legend><label class="chk"><input type="checkbox" name="todos" checked data-act="comTodos"> <b>Todos</b></label>${funcs.map((f) => `<label class="chk"><input type="checkbox" name="para" value="${f.id}" disabled> ${esc(f.nome.split(' ')[0])}</label>`).join('')}</fieldset>
      <button class="btn">Marcar tolerância</button>
    </form>`}
  </section>`;
}
function ligarTolEsp() {
  const fm = document.getElementById('fTolEsp'); if (!fm) return;
  fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const fd = new FormData(fm), todos = fd.get('todos') === 'on', para = todos ? [] : fd.getAll('para');
    if (!todos && !para.length) return toast('Escolha para quem vale', true);
    const t = { id: 't' + Date.now().toString(36), dia: fd.get('dia'), funcs: para, antes: Math.max(0, Math.round(Number(fd.get('antes')) || 0)), depois: Math.max(0, Math.round(Number(fd.get('depois')) || 0)), motivo: String(fd.get('motivo') || '').trim() };
    // guarda só as de hoje em diante (as antigas não servem mais)
    S.cfg.tolEsp = [...(S.cfg.tolEsp || []).filter((x) => x.dia >= E.addDias(hojeISO(), -1)), t];
    await salvarCfg(); toast(`Tolerância marcada para ${dataBR(t.dia)}`); rotear();
  };
}
async function bancoHoras(f, mk) {
  const [y, m] = mk.split('-').map(Number), ult = new Date(y, m, 0).getDate(), M = await mes(mk);
  const marcas = await S.store.listPonto(f.id, `${mk}-01`, `${mk}-${C.pad(ult)}`).catch(() => []);
  const h = horarioEfetivo(f, `${mk}-01`, `${mk}-${C.pad(ult)}`);
  let saldo = 0, dias = 0, pagoMin = 0; const livres = [];
  for (const d of P.porDia(marcas)) {
    const sd = P.saldoDia(d, h);
    const pg = minPagos(M, f.id, d.dia, sd.saldo);
    pagoMin += pg; saldo += sd.saldo - pg; dias++; livres.push({ iso: d.dia, livre: sd.saldo - pg });
  }
  const cs = compensaSabados(livres, h);
  const uso = usosBanco(f, mk, M);
  return { saldo: saldo - cs.total - uso.total, dias, pagoMin, compSabado: cs.total, faltaSabado: cs.falta, usado: uso.total, usos: uso.lista };
}
// o banco de horas acumula de dezembro/2026 em diante: saldo de cada mês somado aos anteriores
const BANCO_DESDE = '2026-12';
// banco de horas pela CCT (cl. 27ª): compensação em até 360 dias, apuração e liquidação no fim de novembro
// (horas não compensadas pagas como extra no pagamento de 1º de dezembro); o período seguinte começa do zero.
// Conferências no fim de março e de outubro: dá para ver o saldo e, se quiser, já pagar o positivo como extra.
const acertosBanco = () => (S.cfg.bancoAcertos && S.cfg.bancoAcertos.length ? S.cfg.bancoAcertos : ['11']);
const conferenciasBanco = () => (S.cfg.bancoConferencias || ['03', '10']);
function periodoBanco(mk) {
  const ac = acertosBanco().map(Number).sort((a, b) => a - b);
  let fim = mk; for (let i = 0; i < 13 && !ac.includes(Number(fim.slice(5))); i++) fim = somaMes(fim, 1);
  let ini = somaMes(mk, 0); for (let i = 0; i < 13 && !ac.includes(Number(somaMes(ini, -1).slice(5))); i++) ini = somaMes(ini, -1);
  if (ini < BANCO_DESDE) ini = BANCO_DESDE;
  return { ini, fim };
}
async function bancoAcumulado(f, mk) {
  const per = periodoBanco(mk);
  const ini = f.admissao && mkDe(f.admissao) > per.ini ? mkDe(f.admissao) : per.ini;
  let total = 0, mes0 = null;
  for (let m = ini; m <= mk; m = somaMes(m, 1)) { const b = await bancoHoras(f, m); total += b.saldo; if (m === mk) mes0 = b; }
  return { ...(mes0 || { saldo: 0, dias: 0 }), acumulado: total, anterior: total - (mes0 ? mes0.saldo : 0), desde: ini, fecha: per.fim, ehAcerto: per.fim === mk, ehConferencia: conferenciasBanco().includes(mk.slice(5)) };
}
// acerto do período (fim de março e de outubro): saldo positivo vira hora extra (paga no dia 1º seguinte); negativo zera
function blocoAcerto(f, mk, acum, M) {
  const ult = `${mk}-${C.pad(C.diasNoMes(mk))}`, fo = ((M.folha || {})[f.id]) || {}, feito = (fo.extras || []).find((e) => e.acertoBanco);
  if (feito) return `<p class="mini ok">✅ Acerto do banco lançado: ${esc(feito.desc)} = ${brl(feito.valor)} (pago em ${dataBR(C.diaPagamento(mk))}). <button class="btn link mini perigo" data-act="acertoDesfaz" data-f="${f.id}" data-mk="${mk}">desfazer</button></p>`;
  const sal = acum.acumulado;
  if (sal > 0 && !acum.ehAcerto) return `<div class="alerta-card acerto"><b>Conferência do banco (${nomeMes(mk).split(' ')[0]})</b>: saldo de <b>${P.fmtSaldo(sal)}</b> desde ${nomeMes(acum.desde).split(' ')[0]}. Pode seguir no banco até o acerto de ${dataBR(`${acum.fecha}-30`)}, ser compensado com folgas, ou ser pago agora como hora extra (com 50%): <b>${brl(C.r2((sal / 60) * (Number(f.salario) || 0) / (S.divisorHora || 220) * 1.5))}</b>. <button class="btn" data-act="acertoPagar" data-f="${f.id}" data-mk="${mk}" data-min="${sal}">Pagar agora como hora extra</button></div>`;
  if (!acum.ehAcerto) return `<p class="mini">Conferência do banco (${nomeMes(mk).split(' ')[0]}): saldo de ${P.fmtSaldo(sal)} desde ${nomeMes(acum.desde).split(' ')[0]}. O acerto é em ${dataBR(`${acum.fecha}-30`)}.</p>`;
  if (sal > 0) return `<div class="alerta-card acerto"><b>Acerto do banco (${nomeMes(acum.desde).split(' ')[0]} a ${nomeMes(mk).split(' ')[0]})</b>: saldo de <b>${P.fmtSaldo(sal)}</b>. Pela CCT, o que não foi compensado até ${dataBR(ult)} é pago como hora extra: <b>${brl(P.valorExtra(Math.min(sal, 120), f.salario, S.divisorHora) + (sal > 120 ? C.r2((sal - 120) / 60 * (Number(f.salario) || 0) / (S.divisorHora || 220) * 1.5) : 0))}</b>. <button class="btn" data-act="acertoPagar" data-f="${f.id}" data-mk="${mk}" data-min="${sal}">Lançar como hora extra</button></div>`;
  if (sal < 0) return `<p class="mini">Acerto do banco: saldo de ${P.fmtSaldo(sal)} (ele deve horas). Pela CCT, faltas e atrasos que estão nesse saldo podem ser descontados no mês seguinte (lance um desconto na folha, se for o caso). O período seguinte começa do zero.</p>`;
  return '<p class="mini">Acerto do banco: saldo zerado neste período.</p>';
}
// horas tiradas do banco no mês: lançadas no ponto (M.folha[fid].bancoUso) e dias em que não abrimos marcados "desconta do banco"
function usosBanco(f, mk, M) {
  const lista = [], ctx = ctxEscala(), p = ctx.pessoas.find((x) => x.id === f.id) || E.pessoaDe(f);
  for (const u of (((M.folha || {})[f.id] || {}).bancoUso) || []) lista.push({ ...u, min: Math.max(0, Number(u.min) || 0) });
  for (const [iso, v] of Object.entries(ctx.fechados || {})) {
    if (v !== 'banco' || !iso.startsWith(mk) || iso > hojeISO()) continue;
    const fe = { ...ctx.fechados }; delete fe[iso];
    const r = E.diaDe(p, iso, { ...ctx, fechados: fe });
    if (r.t && r.t.trab) lista.push({ dia: iso, min: r.t.trab, motivo: 'não abrimos (desconta do banco)', auto: true });
  }
  return { lista, total: lista.reduce((a, u) => a + u.min, 0) };
}
// paga como extra parte (ou todo) do saldo do dia; o restante fica no banco de horas
async function definirExtra(fid, dia, min) {
  const mk = mkDe(dia), M = await mes(mk), f = S.funcs.find((x) => x.id === fid);
  M.folha = M.folha || {}; const fo = M.folha[fid] = M.folha[fid] || {};
  fo.extras = (fo.extras || []).filter((e) => e.ponto !== dia);
  if (min > 0) fo.extras.push({ desc: `Horas extras ${dia.slice(8)}/${dia.slice(5, 7)} (${P.fmtHoras(min)})`, valor: P.valorExtra(min, f.salario, S.divisorHora), ponto: dia, min });
  M.folhaApp = true; salvarMes(mk); await gravarMes(mk).catch(() => {});
  status('Salvo ✓'); redesenhar(() => telaPontoEquipe(S.ctxPonto));
}
// ---------- avisos de férias para o administrativo/financeiro (perfil NF), que encaminha ao contador ----------
// avisosFerias/{fid}_{vid}: { fid, nome, ini, fim, dias, cobre, obs, atualizado, encaminhado, encaminhadoEm, encaminhadoPor, cancelado }
async function syncAvisosFerias() {
  if (S.leitura || S.fin || !S.store || !S.store.list) return;
  let atuais = []; try { atuais = await S.store.list('avisosFerias'); } catch (e) { return; }
  const porId = Object.fromEntries(atuais.map((a) => [a.id, a])), vistos = new Set(), hoje = hojeISO();
  for (const f of S.funcs) for (const v of f.ferias || []) {
    if (!v.ini || !v.fim || v.fim < E.addDias(hoje, -60)) continue;
    const id = `${f.id}_${v.id}`, cobre = v.cobre ? ((S.funcs.find((x) => x.id === v.cobre) || {}).nome || '').split(' ')[0] : '';
    const dados = { fid: f.id, nome: f.nome, ini: v.ini, fim: v.fim, dias: E.diasEntre(v.ini, v.fim), cobre, obs: v.obs || '' };
    vistos.add(id); const a = porId[id];
    const mudou = !a || a.cancelado || a.ini !== dados.ini || a.fim !== dados.fim;
    if (mudou) await S.store.set('avisosFerias', id, { ...dados, atualizado: new Date().toISOString(), alterado: !!a, encaminhado: false, encaminhadoEm: null, encaminhadoPor: null, cancelado: false }).catch(() => {});
    else if (a.cobre !== dados.cobre || a.obs !== dados.obs || a.nome !== dados.nome) await S.store.set('avisosFerias', id, { ...a, ...dados }).catch(() => {});
  }
  for (const a of atuais) if (!vistos.has(a.id) && !a.cancelado && a.fim >= hoje) await S.store.set('avisosFerias', a.id, { ...a, cancelado: true, encaminhado: false, encaminhadoEm: null, encaminhadoPor: null, atualizado: new Date().toISOString() }).catch(() => {});
}
// passa as funções do app (notas, compras, caixa) de quem sai de férias para quem cobre, só no período das férias
async function syncDelegacoes() {
  if (S.leitura || S.fin || !S.store || !S.store.list) return;
  let acessos = []; try { acessos = await S.store.list('equipeAcesso'); } catch (e) { return; }
  const porFunc = Object.fromEntries(acessos.map((a) => [a.funcId, a])), ctx = ctxEscala(), hoje = hojeISO(), novo = {};
  for (const f of S.funcs) for (const v of f.ferias || []) {
    if (!v.ini || !v.fim || v.fim < hoje || v.forma === 'nenhuma') continue;
    const dono = porFunc[f.id]; if (!dono) continue;
    const cobre = v.cobre || E.parceiroDe(E.pessoaDe(f), ctx); if (!cobre || !porFunc[cobre]) continue;
    for (const k of ['nf', 'compras', 'caixa']) {
      if (!dono[k] || porFunc[cobre][k]) continue;
      const atual = (novo[cobre] = novo[cobre] || {})[k];
      if (!atual || v.ini < atual.ini) novo[cobre][k] = { ini: v.ini, de: new Date(v.ini + 'T00:00:00'), ate: new Date(v.fim + 'T23:59:59'), deQuem: f.id, nome: f.nome };
    }
  }
  for (const a of acessos) {
    const quer = novo[a.funcId] || {}, tem = a.deleg || {};
    const igual = ['nf', 'compras', 'caixa'].every((k) => (!quer[k] && !tem[k]) || (quer[k] && tem[k] && quer[k].deQuem === tem[k].deQuem && msData(quer[k].de) === msData(tem[k].de) && msData(quer[k].ate) === msData(tem[k].ate)));
    if (igual) continue;
    const { id, ...resto } = a, deleg = {};
    for (const [k, d] of Object.entries(quer)) deleg[k] = { de: d.de, ate: d.ate, deQuem: d.deQuem, nome: d.nome };
    try { await S.store.set('equipeAcesso', id, { ...resto, deleg }); } catch (e) { /* segue */ }
  }
}
function textoAvisoFerias(a) {
  return `Férias - Anita Parking\nFuncionário: ${a.nome}\nPeríodo: ${dataBR(a.ini)} a ${dataBR(a.fim)} (${a.dias} dias)${a.obs ? `\nObs.: ${a.obs}` : ''}${a.cancelado ? '\nATENÇÃO: estas férias foram CANCELADAS.' : a.alterado ? '\n(período alterado)' : ''}`;
}
function blocoAvisosFerias(avisos) {
  const hoje = hojeISO(), lista = avisos.filter((a) => (a.fim >= E.addDias(hoje, -15)) && !(a.cancelado && a.encaminhado)).sort((a, b) => (a.ini < b.ini ? -1 : 1));
  if (!lista.length) return '';
  const pend = lista.filter((a) => !a.encaminhado).length;
  return `<section class="card fer-avisos"><h3>🏖 Férias da equipe ${pend ? `<em class="badge">${pend} para encaminhar</em>` : ''}</h3>
    <p class="mini">Encaminhe ao contador cada período de férias (ou mudança) e marque como encaminhado.</p>
    ${lista.map((a) => `<div class="fer-aviso ${a.encaminhado ? 'ok' : ''} ${a.cancelado ? 'cancel' : ''}"><div><b>${esc(a.nome)}</b> · ${dataBR(a.ini)} a ${dataBR(a.fim)} <small>(${a.dias} dias)</small>${a.cancelado ? ' <b class="neg">CANCELADAS</b>' : a.alterado && !a.encaminhado ? ' <b class="alerta">período alterado</b>' : ''}${a.obs ? `<small>${esc(a.obs)}</small>` : ''}
      <small>${a.encaminhado ? `✅ encaminhado ao contador${a.encaminhadoEm ? ` em ${dataBR(String(a.encaminhadoEm).slice(0, 10))}` : ''}${a.encaminhadoPor ? ` por ${esc(a.encaminhadoPor)}` : ''}` : '⏳ ainda não encaminhado'}</small></div>
      <div class="linha"><button class="btn link mini" data-act="ferCopiar" data-id="${a.id}">📋 Copiar texto</button>${a.encaminhado ? `<button class="btn link mini" data-act="ferEnc" data-id="${a.id}" data-v="0">desfazer</button>` : `<button class="btn mini" data-act="ferEnc" data-id="${a.id}" data-v="1">✅ Encaminhei ao contador</button>`}</div></div>`).join('')}
  </section>`;
}
let timerPortal = null;
// ao abrir o app geral, o administrador atualiza o app dos funcionários (serviços, escala, comunicados…)
function atualizarPortaisAoAbrir() { if (!S.leitura && !S.fin) setTimeout(() => { publicarPortais(true).catch(() => {}); syncAvisosFerias().catch(() => {}); syncDelegacoes().catch(() => {}); }, 4000); }
let timerAvFer = null;
function agendarPortal() {
  clearTimeout(timerAvFer); timerAvFer = setTimeout(() => { syncAvisosFerias().catch(() => {}); syncDelegacoes().catch(() => {}); }, 3000);
  if (!S.acessos || !S.acessos.length) return; clearTimeout(timerPortal); timerPortal = setTimeout(() => publicarPortais(true).catch(() => {}), 4000);
}

// ----- ver o app como qualquer pessoa vê: funcionário, emissora de notas/financeiro, sócio (só visualização: nada é salvo) -----
// #/vercomo/f:<funcId> · #/vercomo/nf:<email> · #/vercomo/s:<email>
const ESCRITAS = /^(set|del|add|upd|marcar|trocar|criar|registrar|sair|setHora|setMesclando)/;
function storeSoLeitura(real) {
  return new Proxy(real, { get(t, k) {
    const v = t[k];
    if (typeof v === 'function' && typeof k === 'string' && ESCRITAS.test(k)) return async () => { toast('Modo visualização: nada é salvo', true); throw new Error('Modo visualização'); };
    return typeof v === 'function' ? v.bind(t) : v;
  } });
}
function barraVerComo(txt) {
  document.querySelectorAll('.vercomo-barra').forEach((x) => x.remove());
  const barra = document.createElement('div'); barra.className = 'vercomo-barra';
  barra.innerHTML = `👁 Vendo o app como <b>${esc(txt)}</b> · só visualização <button class="btn" id="verComoSair">Voltar ao administrador</button>`;
  document.body.prepend(barra);
  document.getElementById('verComoSair').onclick = () => sairVerComo();
}
async function telaVerComo(arg) {
  const [tipo, ...resto] = decodeURIComponent(arg || '').split(':'), id = resto.join(':');
  if (!S.verComo) S.salvoVerComo = { store: S.store, perfil: S.perfil, fin: S.fin, socio: S.socio, leitura: S.leitura, nfPerfil: S.nfPerfil };
  const sv = S.salvoVerComo;
  S.store = storeSoLeitura(sv.store);
  if (tipo === 'f' || (!resto.length && tipo)) {
    const fid = resto.length ? id : tipo, f = S.funcs.find((x) => x.id === fid); if (!f) { sairVerComo(); return; }
    let ac = null; try { ac = (await sv.store.list('equipeAcesso')).find((x) => x.funcId === fid) || null; } catch (e) { /* sem acessos */ }
    S.verComo = { tipo: 'f', id: fid };
    S.perfil = perfilEfetivo({ ...(ac || {}), funcId: fid, nome: (ac && ac.nome) || f.nome });
    try { await telaFuncionario(); } catch (e) { $app.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
    barraVerComo(`${f.nome}${ac ? '' : ' (ainda sem acesso criado)'}`); return;
  }
  if (tipo === 'nf') {
    let p = null; try { p = (await sv.store.list('perfisNF')).find((x) => (x.email || x.id || '').toLowerCase() === id.toLowerCase()) || null; } catch (e) { /* sem perfis */ }
    if (!p) { toast('Perfil não encontrado', true); sairVerComo(); return; }
    S.nfPerfil = { ...p, email: p.email || p.id };
    if (p.financeiro === true) { S.verComo = { tipo: 'fin', id }; S.fin = true; barraVerComo(`${p.nome || id} (notas fiscais e financeiro)`); location.hash = '#/nfs'; return; }
    S.verComo = { tipo: 'nf', id }; barraVerComo(`${p.nome || id} (notas fiscais)`);
    try { await telaNF(); } catch (e) { $app.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
    return;
  }
  if (tipo === 's') {
    let so = null; try { so = (await sv.store.list('socios')).find((x) => (x.email || x.id || '').toLowerCase() === id.toLowerCase()) || null; } catch (e) { /* sem sócios */ }
    if (!so) { toast('Sócio não encontrado', true); sairVerComo(); return; }
    S.verComo = { tipo: 's', id }; S.socio = so;
    if (!so.podeEditar) { S.leitura = true; document.body.classList.add('leitura'); }
    barraVerComo(`${so.nome || id} (sócio${so.podeEditar ? '' : ', só visualização'})`); location.hash = '#/hoje'; return;
  }
  sairVerComo();
}
function restaurarVerComo() {
  const sv = S.salvoVerComo;
  if (sv) { S.store = sv.store; S.perfil = sv.perfil; S.fin = sv.fin; S.socio = sv.socio; S.leitura = sv.leitura; S.nfPerfil = sv.nfPerfil; document.body.classList.toggle('leitura', !!sv.leitura); }
  S.salvoVerComo = null; S.verComo = null;
  document.querySelectorAll('.vercomo-barra').forEach((x) => x.remove());
}
function sairVerComo() {
  const sv = S.salvoVerComo;
  if (sv) { S.store = sv.store; S.perfil = sv.perfil; S.fin = sv.fin; S.socio = sv.socio; S.leitura = sv.leitura; S.nfPerfil = sv.nfPerfil; document.body.classList.toggle('leitura', !!sv.leitura); }
  S.salvoVerComo = null; S.verComo = null;
  document.querySelectorAll('.vercomo-barra').forEach((x) => x.remove());
  location.hash = '#/equipe'; rotear();
}
// lista de quem dá para ver (funcionários, perfis de nota fiscal/financeiro e sócios)
async function preencherVerComo() {
  const sel = document.getElementById('verComoSel'); if (!sel) return;
  let nfs = [], socios = []; try { nfs = await S.store.list('perfisNF'); } catch (e) { /* sem acesso */ } try { socios = await S.store.list('socios'); } catch (e) { /* sem acesso */ }
  const grupo = (rot, itens) => (itens.length ? `<optgroup label="${rot}">${itens.join('')}</optgroup>` : '');
  sel.innerHTML = '<option value="">👁 Ver o app como…</option>'
    + grupo('Funcionários', S.funcs.filter((f) => f.ativo !== false).map((f) => `<option value="f:${esc(f.id)}">${esc(f.nome)}</option>`))
    + grupo('Notas fiscais / administrativo', nfs.map((p) => `<option value="nf:${esc(p.email || p.id)}">${esc(p.nome || p.email || p.id)}${p.financeiro ? ' (com financeiro)' : ''}</option>`))
    + grupo('Sócios', socios.map((x) => `<option value="s:${esc(x.email || x.id)}">${esc(x.nome || x.email || x.id)}</option>`));
}
// ----- pente fino do mês: registros duplicados ou contados duas vezes (#/verificar/AAAA-MM) -----
const normV = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function telaVerificar(mk) {
  $app.innerHTML = moldura('<p class="mini">Conferindo o mês…</p>', 'Pente fino');
  const M = await mes(mk), ap = C.apuraMes(mk, M, S.cfg, S.funcs), r = C.resultadoMes(ap, M, S.cfg, S.funcs);
  const achados = []; // { grav: 'alto'|'medio'|'info', tit, det, link, acao }
  const lk = (iso) => `#/hoje/${iso}`;
  // 1) despesas lançadas iguais (mesma descrição e valor)
  const desp = (M.despesas || []).map((d, i) => ({ ...d, i, v: C.valorDesp(d) }));
  const grupos = {}; for (const d of desp) { const k = `${normV(d.desc)}|${d.v}`; (grupos[k] = grupos[k] || []).push(d); }
  for (const g of Object.values(grupos)) if (g.length > 1) achados.push({ grav: g.some((d) => d.fixa) && g.filter((d) => d.fixa).length > 1 ? 'alto' : 'medio', tit: `Despesa repetida ${g.length}×: ${g[0].desc} · ${brl(g[0].v)}`, det: g.map((d) => `${dataBR(d.data || `${mk}-01`)}${d.fixa ? ' (fixa)' : ''}${d.origem ? ` (${d.origem})` : ''}${d.forn ? ` · ${d.forn}` : ''}`).join(' · '), link: `#/despesas/${mk}`, acao: S.leitura ? '' : `<button class="btn link mini perigo" data-act="verifDelDesp" data-mk="${mk}" data-id="${esc(g[g.length - 1].id || '')}" data-i="${g[g.length - 1].i}">excluir a última cópia</button>` });
  // 2) fixas lançadas duas vezes
  const fixas = desp.filter((d) => d.fixa), fx = {}; for (const d of fixas) { const k = normV(d.desc); (fx[k] = fx[k] || []).push(d); }
  for (const g of Object.values(fx)) if (g.length > 1 && new Set(g.map((d) => d.v)).size > 1) achados.push({ grav: 'medio', tit: `Despesa fixa lançada ${g.length}× com valores diferentes: ${g[0].desc}`, det: g.map((d) => brl(d.v)).join(' · '), link: `#/despesas/${mk}` });
  // 3) despesa lançada à mão que o app já calcula sozinho (salários, VT, prêmios, impostos)
  if (!r.legado) {
    const autos = [['salario|salarios|folha', 'Salários'], ['\\bvt\\b|vale transporte', 'VT'], ['premio|premios|premiacao|comissao', 'Prêmios'], ['imposto|das\\b|simples', 'Impostos']];
    for (const d of desp) for (const [re, nome] of autos) if (new RegExp(re).test(normV(d.desc)) && r.auto.some((a) => a.desc.startsWith(nome)) && !(nome === 'Impostos' && d.cat === 'impostos' && mk >= '2026-12')) achados.push({ grav: 'alto', tit: `Pode estar contada duas vezes: "${d.desc}" (${brl(d.v)})`, det: `O app já soma "${nome}" automaticamente nas despesas do mês. Se esta despesa é a mesma coisa, ela está entrando em dobro.`, link: `#/despesas/${mk}` });
  }
  // 4) despesas da planilha (legado) iguais a despesas lançadas
  for (const l of M.despesasLegado || []) { const m = desp.find((d) => normV(d.desc) === normV(l.desc) && Math.abs(d.v - (Number(l.valor) || 0)) < 0.01); if (m) achados.push({ grav: 'alto', tit: `Despesa da planilha também lançada no app: ${l.desc} · ${brl(l.valor)}`, det: 'Aparece nas duas listas e soma duas vezes.', link: `#/despesas/${mk}` }); }
  // 5) dias com totais da planilha e lavagens lançadas carro a carro (somam as duas)
  for (const [dd, dia] of Object.entries(M.dias || {})) {
    const iso = `${mk}-${dd}`, lav = Array.isArray(dia.lav) ? dia.lav : [];
    if (lav.length && (Number(dia.pagas) || Number(dia.cort) || Number(dia.sulgas))) achados.push({ grav: 'alto', tit: `${dataBR(iso)}: totais da planilha e lavagens lançadas no mesmo dia`, det: `Planilha: ${Number(dia.pagas) || 0} pagas, ${Number(dia.cort) || 0} cortesias, ${Number(dia.sulgas) || 0} Sulgás · App: ${lav.length} lavagens. O app soma as duas coisas.`, link: lk(iso) });
    // 6) Sulgás: mesma placa duas vezes no dia
    const pl = {}; for (const l of lav) if (l.t === 'sulgas' && l.placa) { const k = normV(l.placa); pl[k] = (pl[k] || 0) + 1; }
    for (const [p, n] of Object.entries(pl)) if (n > 1) achados.push({ grav: 'alto', tit: `${dataBR(iso)}: Sulgás placa ${p.toUpperCase()} lançada ${n}×`, det: 'Mesmo carro duas vezes no mesmo dia.', link: lk(iso) });
    // 7) lançamentos idênticos em sequência no mesmo dia (possível toque duplo)
    let seq = 0; for (let i = 1; i < lav.length; i++) { const a = lav[i - 1], b = lav[i]; if (a.t === b.t && a.v === b.v && (a.desc || '') === (b.desc || '') && (a.cliente || '') === (b.cliente || '') && (a.placa || '') === (b.placa || '') && a.t !== 'sulgas' && (a.cliente || a.placa)) seq++; }
    if (seq) achados.push({ grav: 'medio', tit: `${dataBR(iso)}: ${seq} lançamento(s) igual(is) ao anterior, com o mesmo cliente`, det: 'Pode ser toque duplo no botão. Confira no dia.', link: lk(iso) });
    // 8) estacionamento/receita lançada duas vezes no dia
    const pg = dia.pg || {}; if (Array.isArray(dia.outros)) { const o = {}; for (const x of dia.outros) { const k = `${normV(x.nome || x.desc)}|${x.valor}`; o[k] = (o[k] || 0) + 1; } for (const [k, n] of Object.entries(o)) if (n > 1) achados.push({ grav: 'medio', tit: `${dataBR(iso)}: recebimento repetido ${n}× (${k.split('|')[0]} · ${brl(Number(k.split('|')[1]) || 0)})`, det: '', link: lk(iso) }); }
  }
  // 9) Sulgás: mesmo ticket em dias diferentes
  const tk = {}; for (const [dd, dia] of Object.entries(M.dias || {})) for (const l of (Array.isArray(dia.lav) ? dia.lav : [])) if (l.t === 'sulgas' && l.ticket) { const k = String(l.ticket).replace(/\.0+$/, ''); (tk[k] = tk[k] || []).push(`${dd}/${mk.slice(5)}`); }
  for (const [t, ds] of Object.entries(tk)) if (ds.length > 1) achados.push({ grav: 'alto', tit: `Sulgás: ticket ${t} lançado ${ds.length}×`, det: ds.join(' · '), link: `#/sulgas` });
  // 10) extras da folha repetidos
  for (const f of S.funcs) { const fo = (M.folha || {})[f.id] || {}; for (const k of ['extras', 'descontos']) { const g = {}; for (const e of fo[k] || []) { const kk = `${normV(e.desc)}|${e.valor}`; g[kk] = (g[kk] || 0) + 1; } for (const [kk, n] of Object.entries(g)) if (n > 1) achados.push({ grav: 'medio', tit: `${f.nome.split(' ')[0]}: ${k === 'extras' ? 'extra' : 'desconto'} repetido ${n}× na folha (${kk.split('|')[0]} · ${brl(Number(kk.split('|')[1]) || 0)})`, det: '', link: `#/equipe/${mk}` }); } }
  // 11) ponto: mesma marcação duas vezes no dia
  try {
    const ult = `${mk}-${C.pad(C.diasNoMes(mk))}`;
    for (const f of S.funcs.filter((x) => x.ativo !== false)) {
      const marcas = await S.store.listPonto(f.id, `${mk}-01`, ult).catch(() => []), c = {};
      for (const m of marcas) { const k = `${P.diaDe ? P.diaDe(m.ts) : ''}|${m.tipo}`; c[k] = (c[k] || 0) + 1; }
      for (const [k, n] of Object.entries(c)) if (n > 1) achados.push({ grav: 'medio', tit: `${f.nome.split(' ')[0]}: "${k.split('|')[1]}" marcada ${n}× em ${k.split('|')[0] ? dataBR(k.split('|')[0]) : 'um dia'}`, det: 'Marcação de ponto repetida (conta só uma vez no cálculo, mas confira).', link: `#/ponto/${mk}` });
    }
  } catch (e) { /* sem ponto */ }
  // 13) contas a pagar já lançadas nas despesas + a mesma despesa lançada à mão
  for (const d of desp.filter((x) => x.contaId)) {
    const par = desp.find((x) => x !== d && !x.contaId && (x.cat || '') === (d.cat || '') && (Math.abs(x.v - d.v) < 0.5 || (normV(x.forn || x.desc) && normV(x.forn || x.desc) === normV(d.forn || d.desc))));
    if (par) achados.push({ grav: 'alto', tit: `Conta paga e despesa parecida no mesmo mês: ${d.forn || d.desc} · ${brl(d.v)}`, det: `Veio de "Contas a pagar" e já existe "${par.desc || par.forn}" (${brl(par.v)}) lançada à mão na mesma categoria. Se for a mesma conta, está somando duas vezes.`, link: `#/despesas/${mk}`, acao: S.leitura ? '' : `<button class="btn link mini perigo" data-act="verifDelDesp" data-mk="${mk}" data-id="${esc(par.id || '')}" data-i="${par.i}">excluir a lançada à mão</button>` });
  }
  // 14) valores reais das planilhas do Drive (INSS/FGTS, tarifas) somando junto com a mesma despesa lançada à mão
  const extrasReais = [['encargos', /inss|fgts|encargo|gps\b/], ['tarifas', /tarifa|taxa banc|cesta de servic/]];
  for (const [rid, re] of extrasReais) {
    const real = (r.reais || []).find((x) => x.rubrica === rid); if (!real) continue;
    for (const d of desp.filter((x) => !x.contaId && re.test(normV(`${x.desc} ${x.forn || ''}`)))) achados.push({ grav: 'alto', tit: `Planilha do Drive (${real.desc}: ${brl(real.valor)}) e despesa lançada à mão: ${d.desc} · ${brl(d.v)}`, det: 'Os valores reais da planilha já entram nas despesas; a lançada à mão soma de novo.', link: `#/despesas/${mk}` });
  }
  // 15) valores reais em uso: o que deixou de somar (só informação, para conferir)
  if ((r.trocadas || []).length) achados.push({ grav: 'info', tit: `${r.trocadas.length} lançamento(s) substituído(s) pelos valores reais das planilhas`, det: r.trocadas.map((t) => `${t.desc} ${brl(t.valor)}`).join(' · ') + ' (não somam; o valor real entra no lugar)', link: `#/despesas/${mk}` });
  // 12) notas fiscais pedidas duas vezes
  try {
    const nfs = await S.store.consulta('nfs', [['criado', '>=', diasAtras(120)]]), g = {};
    for (const n of nfs) { const k = `${normV(n.cliente)}|${normV(n.placa)}|${n.valor}|${n.data || ''}`; (g[k] = g[k] || []).push(n); }
    for (const l of Object.values(g)) if (l.length > 1) achados.push({ grav: 'medio', tit: `Nota fiscal pedida ${l.length}×: ${l[0].cliente} · ${l[0].placa || ''} · ${brl(l[0].valor)}`, det: l.map((n) => `${(NF_ST[n.status] || ['', n.status])[1]}`).join(' · '), link: '#/nfs' });
  } catch (e) { /* sem notas */ }
  const ord = { alto: 0, medio: 1, info: 2 }; achados.sort((a, b) => ord[a.grav] - ord[b.grav]);
  const corpo = `
  <p><a href="#/mes/${mk}" class="btn link">‹ Mês</a></p>
  <div class="navdata"><a class="btn ic" href="#/verificar/${somaMes(mk, -1)}">‹</a><b>Pente fino de ${nomeMes(mk)}</b><a class="btn ic" href="#/verificar/${somaMes(mk, 1)}">›</a></div>
  <section class="card"><h3>${achados.length ? `⚠ ${achados.length} ponto(s) para conferir` : '✅ Nenhum registro duplicado encontrado'}</h3>
    <p class="mini">Conferido: despesas repetidas, fixas lançadas duas vezes, despesas lançadas à mão que o app já calcula (salários, VT, prêmios, impostos), despesas da planilha repetidas no app, contas a pagar lançadas junto com a mesma despesa à mão, valores reais das planilhas do Drive somando com despesa à mão, dias com totais da planilha e lavagens lançadas juntos, Sulgás (placa no mesmo dia e ticket repetido), lançamentos iguais seguidos, recebimentos repetidos, extras/descontos repetidos na folha, marcações de ponto repetidas e notas fiscais pedidas duas vezes.</p>
    ${achados.map((a) => `<div class="verif ${a.grav}"><b>${a.grav === 'alto' ? '🔴' : a.grav === 'medio' ? '🟡' : 'ℹ️'} ${esc(a.tit)}</b>${a.det ? `<small>${esc(a.det)}</small>` : ''}<span class="linha"><a class="btn link mini" href="${a.link}">abrir</a>${a.acao || ''}</span></div>`).join('')}
  </section>
  <section class="card mini"><h3>Resumo do mês</h3>
    <p>Receita ${brl(ap.tot.receita)} · Despesas ${brl(r.total)} (${r.auto.length} automáticas, ${(M.despesas || []).length} lançadas${(M.despesasLegado || []).length ? `, ${(M.despesasLegado || []).length} da planilha` : ''}) · Resultado ${brl(r.resultado)} · ${ap.tot.contados} carros contados</p>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Pente fino');
}
// ----- banco de horas de toda a equipe: #/banco/AAAA-MM -----
async function telaBanco(mk) {
  $app.innerHTML = moldura('<p class="mini">Calculando o banco de horas…</p>', 'Banco de horas');
  const local = await localTrabalho(); S.divisorHora = Number(local.divisor) || 220;
  const per = periodoBanco(mk), meses = []; for (let m = per.ini; m <= mk; m = somaMes(m, 1)) meses.push(m);
  const funcs = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const linhas = [];
  for (const f of funcs) {
    const porMes = []; let total = 0, usado = 0, pago = 0;
    for (const m of meses) {
      const ini = f.admissao && mkDe(f.admissao) > m ? null : m;
      const b = ini ? await bancoHoras(f, m) : { saldo: 0, usado: 0, pagoMin: 0, dias: 0 };
      porMes.push({ m, saldo: b.saldo, usado: b.usado || 0, pago: b.pagoMin || 0, dias: b.dias || 0 });
      total += b.saldo; usado += b.usado || 0; pago += b.pagoMin || 0;
    }
    linhas.push({ f, porMes, total, usado, pago });
  }
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const fimPer = `${per.fim}-${C.pad(C.diasNoMes(per.fim))}`, valorH = (f, min) => C.r2((Math.max(0, min) / 60) * (Number(f.salario) || 0) / (S.divisorHora || 220) * 1.5);
  const corpo = `
  <p><a href="#/equipe" class="btn link">‹ Equipe</a> <a href="#/ponto/${mk}" class="btn link">🕒 Ponto</a></p>
  <div class="navdata"><a class="btn ic" href="#/banco/${somaMes(mk, -1)}">‹</a><b>Banco de horas até ${nomeMes(mk)}</b><a class="btn ic" href="#/banco/${somaMes(mk, 1)}">›</a></div>
  <section class="card"><h3>Saldo de cada um <small>período ${nomeMes(per.ini).split(' ')[0]} a ${nomeMes(per.fim)} · acerto em ${dataBR(fimPer)}</small></h3>
    <div class="rola"><table class="tab banco-tab"><thead><tr><th>Funcionário</th>${meses.map((m) => `<th class="r">${nomeMes(m).slice(0, 3)}</th>`).join('')}<th class="r">Saldo do período</th><th class="r">Usado</th><th class="r">Pago como extra</th></tr></thead><tbody>
    ${linhas.map((l) => `<tr><td><b>${esc(l.f.nome.split(' ')[0])}</b>${l.total > 0 ? `<small>se pago hoje: ${brl(valorH(l.f, l.total))}</small>` : ''}</td>${l.porMes.map((x) => `<td class="r ${cls(x.saldo)}">${x.dias || x.usado ? P.fmtSaldo(x.saldo) : '—'}</td>`).join('')}
      <td class="r ${cls(l.total)}"><b>${P.fmtSaldo(l.total)}</b></td><td class="r">${l.usado ? P.fmtHoras(l.usado) : '—'}</td><td class="r">${l.pago ? P.fmtHoras(l.pago) : '—'}</td></tr>`).join('')}
    <tr class="tot"><td>Equipe</td>${meses.map((m, i) => { const v = linhas.reduce((a, l) => a + l.porMes[i].saldo, 0); return `<td class="r ${cls(v)}">${P.fmtSaldo(v)}</td>`; }).join('')}<td class="r ${cls(linhas.reduce((a, l) => a + l.total, 0))}"><b>${P.fmtSaldo(linhas.reduce((a, l) => a + l.total, 0))}</b></td><td class="r">${P.fmtHoras(linhas.reduce((a, l) => a + l.usado, 0))}</td><td class="r">${P.fmtHoras(linhas.reduce((a, l) => a + l.pago, 0))}</td></tr>
    </tbody></table></div>
    <p class="mini">Saldo de cada mês = horas trabalhadas − horas previstas na escala, menos o que foi pago como extra e o que foi usado (folgas do banco e dias fechados que descontam do banco). A folga trabalhada por causa de férias entra inteira. Pela CCT, o saldo é acertado no fim de novembro: o positivo não compensado é pago como hora extra. Conferências em março e outubro (no Ponto aparece o botão para pagar antes). "Se pago hoje" usa 50% sobre a hora (salário ÷ ${S.divisorHora || 220}).</p>
  </section>
  ${linhas.some((l) => l.porMes.some((x) => x.usado)) ? `<section class="card"><h3>Horas usadas do banco</h3>${(await Promise.all(linhas.map(async (l) => { const us = []; for (const m of meses) { const M = await mes(m); us.push(...usosBanco(l.f, m, M).lista); } return us.length ? `<p><b>${esc(l.f.nome.split(' ')[0])}</b>: ${us.map((u) => `${dataBR(u.dia).slice(0, 5)} ${P.fmtHoras(u.min)}${u.motivo ? ` (${esc(u.motivo)})` : ''}`).join(' · ')}</p>` : ''; }))).join('')}</section>` : ''}`;
  $app.innerHTML = moldura(corpo, 'Banco de horas');
}
// ----- tela do administrador: #/ponto/AAAA-MM -----
const extraDoDia = (M, fid, dia) => ((((M.folha || {})[fid] || {}).extras) || []).find((e) => e.ponto === dia) || null;
const pagoComoExtra = (M, fid, dia) => !!extraDoDia(M, fid, dia);
// minutos do dia pagos como extra (o resto do saldo fica no banco)
const minPagos = (M, fid, dia, saldo) => { const e = extraDoDia(M, fid, dia); return e ? Math.min(Math.max(0, saldo), e.min ?? Math.max(0, saldo)) : 0; };
const lerDuracao = (t) => { t = String(t || '').trim().replace(',', '.'); if (!t) return 0; if (t.includes(':')) { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0); } if (/h/i.test(t)) { const [h, m] = t.toLowerCase().split('h').map(Number); return (h || 0) * 60 + (m || 0); } const n = Number(t); return n <= 12 ? Math.round(n * 60) : Math.round(n); };
async function telaPontoEquipe(mk) {
  const local = await localTrabalho(), jan = { ...P.JANELA_PADRAO, ...local };
  S.divisorHora = Number(local.divisor) || 220;
  const M = await mes(mk);
  S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  const funcs = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const [y, m] = mk.split('-').map(Number), ultimo = new Date(y, m, 0).getDate();
  const hoje = hojeISO(), ateDia = mk === mkDe(hoje) ? Number(hoje.slice(8)) : mk < mkDe(hoje) ? ultimo : 0;
  const blocos = [];
  for (const f of funcs) {
    const h = horarioEfetivo(f, `${mk}-01`, `${mk}-${C.pad(ultimo)}`), temH = !!resumoHorario(f);
    const marcas = await S.store.listPonto(f.id, `${mk}-01`, `${mk}-${C.pad(ultimo)}`).catch(() => []);
    const porData = Object.fromEntries(P.porDia(marcas).map((d) => [d.dia, d]));
    const linhas = [];
    for (let d = 1; d <= ateDia; d++) {
      const iso = `${mk}-${C.pad(d)}`, dd = porData[iso] || { dia: iso, por: {}, marcas: [], minutos: 0 };
      if (!P.expediente(h, iso) && !dd.marcas.length) continue;
      const s = P.saldoDia(dd, h), ex = extraDoDia(M, f.id, iso), pagoMin = minPagos(M, f.id, iso, s.saldo);
      const ctxE = ctxEscala(), rd = E.diaDe(ctxE.pessoas.find((x) => x.id === f.id) || E.pessoaDe(f), iso, ctxE);
      linhas.push({ iso, dd, ...s, pago: !!ex, pagoMin, pagoValor: ex ? Number(ex.valor) || 0 : 0, cobre: rd.motivo === 'cobre férias' || rd.motivo === 'folga trabalhada' ? rd : null, ferias: rd.motivo === 'férias' });
    }
    const trab = linhas.reduce((a, l) => a + l.trab, 0), prev = linhas.reduce((a, l) => a + l.previsto, 0);
    const nSemAlm = linhas.filter((l) => l.semAlmoco).length, nInc = linhas.filter((l) => l.incompleto).length;
    const cs = compensaSabados(linhas.filter((l) => l.dd.marcas.length).map((l) => ({ iso: l.iso, livre: l.saldo - l.pagoMin })), h);
    const uso = usosBanco(f, mk, M), acum = await bancoAcumulado(f, mk);
    const banco = linhas.filter((l) => l.dd.marcas.length).reduce((a, l) => a + l.saldo - l.pagoMin, 0) - cs.total - uso.total;
    for (const l of linhas) { const dow = new Date(l.iso + 'T12:00').getDay(); if (dow === 6 && l.dd.marcas.length) { const w = cs.porSemana[E.addDias(l.iso, -5)]; if (w) l.sabComp = w; } }
    const pagoR = linhas.filter((l) => l.pago).reduce((a, l) => a + (((M.folha[f.id].extras.find((e) => e.ponto === l.iso)) || {}).valor || 0), 0);
    const cel = (l, k) => { const x = l.dd.por[k]; return `<input type="time" class="hora-in ${x && x.ok === false ? 'neg' : ''} ${x && x.manual ? 'manual' : ''}" data-pm="${f.id}" data-dia="${l.iso}" data-tipo="${k}" data-id="${x ? x.id : ''}" value="${x ? P.horaDe(x.ts) : ''}" title="${x ? (x.manual ? 'ajustado pelo administrador' : x.dist != null ? `${x.dist} m do local` : '') : 'sem marcação'}">`; };
    blocos.push(`<section class="card" id="pt-${f.id}"><h3>${esc(f.nome)} <small>${temH ? esc(resumoHorario(f)) : '<span class="neg">sem horário: cadastre na ficha (Equipe)</span>'}</small></h3>
      <div class="kpis"><div class="kpi"><small>Trabalhado</small><b>${P.fmtHoras(trab)}</b><small>previsto ${P.fmtHoras(prev)}</small></div>
        <div class="kpi"><small>Banco de horas</small><b class="${banco > 0 ? 'pos' : banco < 0 ? 'neg' : ''}">${P.fmtSaldo(banco)}</b><small>no mês${cs.falta ? ` · sábados: ${P.fmtHoras(cs.total)} de ${P.fmtHoras(cs.falta)} compensadas` : ''}${uso.total ? ` · usado ${P.fmtHoras(uso.total)}` : ''}</small></div>
        <div class="kpi"><small>Saldo do período</small><b class="${acum.acumulado > 0 ? 'pos' : acum.acumulado < 0 ? 'neg' : ''}">${P.fmtSaldo(acum.acumulado)}</b><small>${nomeMes(acum.desde).split(' ')[0]} a ${nomeMes(acum.fecha).split(' ')[0]} · acerto em ${dataBR(`${acum.fecha}-${C.pad(C.diasNoMes(acum.fecha))}`)}${acum.anterior ? ` · vinha com ${P.fmtSaldo(acum.anterior)}` : ''}</small></div>
        <div class="kpi"><small>Pago como extra</small><b>${brl(pagoR)}</b></div></div>
      ${nSemAlm || nInc ? `<p class="mini alerta">⚠ ${nSemAlm ? `${nSemAlm} dia${nSemAlm > 1 ? 's' : ''} sem marcar o almoço (o intervalo previsto foi descontado do banco)` : ''}${nSemAlm && nInc ? ' · ' : ''}${nInc ? `${nInc} dia${nInc > 1 ? 's' : ''} com marcação incompleta` : ''}. Linhas em amarelo: confira e corrija se for o caso.</p>` : ''}
      ${linhas.length ? `<div class="rola"><table class="tab ponto-tab"><thead><tr><th>Dia</th><th>Entr.</th><th>Alm.</th><th>Volta</th><th>Saída</th><th class="r">Trab.</th><th class="r">Saldo</th><th>Extra</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr class="${l.pago ? 'pago' : ''} ${l.semAlmoco || l.incompleto ? 'pt-falta' : ''}"><td>${l.iso.slice(8)}/${l.iso.slice(5, 7)}<small>${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(l.iso + 'T12:00').getDay()]}</small>${l.cobre ? `<small class="tag-cob">${l.cobre.motivo === 'folga trabalhada' ? 'folga trabalhada (dia inteiro)' : 'cobre'} férias de ${esc(((S.funcs.find((x) => x.id === l.cobre.de) || {}).nome || '').split(' ')[0])} · ${l.cobre.forma === 'extra' ? 'pagar extra' : l.cobre.forma === 'nenhuma' ? 'sem extra' : 'banco'}</small>` : ''}${l.ferias ? '<small class="tag-cob">férias</small>' : ''}${l.sabComp ? `<small class="tag-cob" title="a semana com sábado soma menos que o limite semanal; horas a mais no mês (ex.: cobrindo folga) compensam isso antes de ir para o banco">sábado curto: ${P.fmtHoras(l.sabComp.falta)} a compensar no mês</small>` : ''}</td>${P.TIPOS.map(([k]) => `<td>${cel(l, k)}</td>`).join('')}
        <td class="r">${P.fmtHoras(l.trab)}${l.semAlmoco ? `<small class="alerta">sem almoço: −${l.almocoPrevisto} min</small>` : l.incompleto ? '<small class="alerta">marcação incompleta</small>' : ''}</td><td class="r ${l.saldo > 0 ? 'pos' : l.saldo < 0 ? 'neg' : ''}">${l.dd.marcas.length ? P.fmtSaldo(l.saldo) : '—'}</td>
        <td>${l.saldo > 0 || l.pago ? `<div class="extra-cel"><input class="hora-in" inputmode="numeric" data-pextra="${f.id}" data-dia="${l.iso}" data-max="${Math.max(0, l.saldo)}" value="${l.pagoMin ? P.minParaHora(l.pagoMin) : ''}" placeholder="0:00" title="horas a pagar (até ${P.fmtHoras(Math.max(0, l.saldo))})"><button class="btn link mini" data-act="extraTudo" data-f="${f.id}" data-dia="${l.iso}" data-max="${Math.max(0, l.saldo)}">tudo</button>
          <small>${l.pagoMin ? `paga ${P.fmtHoras(l.pagoMin)} = ${brl(l.pagoValor)}${l.saldo - l.pagoMin > 0 ? ` · banco ${P.fmtHoras(l.saldo - l.pagoMin)}` : ''}` : `tudo no banco · pagar tudo: ${brl(P.valorExtra(Math.max(0, l.saldo), f.salario, S.divisorHora))}`}</small></div>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="mini">Nenhum dia de expediente neste mês até hoje.</p>'}
      ${(acum.ehAcerto || acum.ehConferencia) && !S.leitura ? blocoAcerto(f, mk, acum, M) : ''}
      <details class="banco-uso"><summary>⏱ Usar banco de horas${uso.lista.length ? ` <small>(${uso.lista.length} neste mês)</small>` : ''}</summary>
        ${uso.lista.map((u) => `<div class="item-folha"><span>${dataBR(u.dia).slice(0, 5)}</span><span class="fixo-desc">−${P.fmtHoras(u.min)}${u.motivo ? ` · ${esc(u.motivo)}` : ''}</span>${u.auto ? '<small>pelo calendário</small>' : S.leitura ? '' : `<button class="btn link mini perigo" data-act="bancoUsoDel" data-f="${f.id}" data-dia="${u.dia}" data-mk="${mk}">remover</button>`}</div>`).join('')}
        ${S.leitura ? '' : `<form class="fBancoUso linha" data-f="${f.id}" data-mk="${mk}"><input type="date" name="dia" required min="${mk}-01" max="${mk}-${C.pad(ultimo)}"><input name="horas" class="hora-in" placeholder="dia todo" title="horas a tirar do banco (ex.: 2:00); vazio = o dia inteiro previsto na escala"><input name="motivo" placeholder="motivo (ex.: folga compensada)"><button class="btn">Lançar</button></form>
        <p class="mini">Folga ou saída mais cedo combinada: as horas saem do saldo acumulado. Vazio em horas = o dia inteiro previsto na escala dele.</p>`}
      </details>
    </section>`);
  }
  const ac = (f) => S.acessos.find((a) => a.funcId === f.id);
  const corpo = `
  <p><a href="#/equipe" class="btn link">‹ Equipe</a></p>
  <div class="navdata"><a class="btn ic" href="#/ponto/${somaMes(mk, -1)}">‹</a><b>Ponto de ${nomeMes(mk)}</b><a class="btn ic" href="#/ponto/${somaMes(mk, 1)}">›</a></div>
  <p><a class="btn" href="#/banco/${mk}">⏱ Banco de horas de toda a equipe</a></p>
  ${blocos.join('')}
  <p class="mini">Toque num horário para corrigir (apagar o campo remove a marcação). Em vermelho: marcado fora do local. Saldo positivo vai para o banco de horas. As horas a mais do mês (ex.: cobrindo a folga de um colega) primeiro compensam o que os sábados curtos deixaram faltar na semana — isso nunca fica negativo; em "Extra", digite quantas horas daquele dia pagar (ex.: 1:30) ou toque em "tudo" — o que não for pago fica no banco (50% nas 2 primeiras horas, 100% nas demais; hora = salário ÷ divisor, hoje ${S.divisorHora || 220}).</p>
  <section class="card"><h3>Local de trabalho e horário dos botões</h3>
    <p>${local.lat != null ? `Local definido em ${local.lat.toFixed(5)}, ${local.lng.toFixed(5)} · <a href="https://maps.google.com/?q=${local.lat},${local.lng}" target="_blank" rel="noopener">ver no mapa</a>` : '<b class="neg">Local ainda não definido: os funcionários não conseguem bater o ponto.</b>'}</p>
    <button class="btn" data-act="pontoLocalAqui">📍 Usar minha localização atual (estando no estacionamento)</button>
    <div class="grade-folha">
      <label>Raio aceito (m)<input id="pt-raio" data-ponto-cfg="raio" inputmode="numeric" value="${local.raio}"></label>
      <label>Liberar antes da entrada (min)<input id="pt-antes" data-ponto-cfg="antes" inputmode="numeric" value="${jan.antes}"></label>
      <label>Até depois da saída (min)<input id="pt-depois" data-ponto-cfg="depois" inputmode="numeric" value="${jan.depois}"></label>
      <label>Divisor da hora extra<input id="pt-div" data-ponto-cfg="divisor" inputmode="numeric" value="${local.divisor || 220}" title="220 para 44h semanais; 210 para 42h; 200 para 40h (confirme com o contador)"></label>
    </div>
    <p class="mini">Os botões só funcionam no local e dentro do horário de cada funcionário (cadastrado na ficha, em Equipe), com essas folgas.</p>
  </section>
  ${blocoTolEsp(funcs, jan)}
  <section class="card"><h3>Acesso dos funcionários <small>cada um entra com usuário e senha</small></h3>
    ${funcs.map((f) => { const a = ac(f); return a
      ? `<div class="item-folha"><span>✅</span><span class="fixo-desc"><b>${esc(f.nome)}</b> · usuário <b>${esc(a.usuario)}</b></span><button class="btn link mini perigo" data-act="removerAcesso" data-uid="${a.id}">remover</button></div>`
      : `<form class="fAcesso linha" data-f="${f.id}"><b>${esc(f.nome)}</b><input name="usuario" value="${P.slug(f.nome.split(' ')[0])}" placeholder="usuário" required><input name="senha" placeholder="senha (6+)" minlength="6" required><button class="btn">Criar acesso</button></form>`; }).join('')}
    <p class="mini">O funcionário abre o mesmo endereço do app e entra com usuário e senha. Ele vê só os botões do ponto, os carros do dia, a premiação e quanto falta para as metas.</p>
    <button class="btn" data-act="publicarPortal">🔄 Atualizar agora o app dos funcionários</button>
    <p class="mini">Atualiza sozinho sempre que você salva um dia ou a folha.</p>
  </section>
  <section class="card"><details><summary><b>Regras de segurança do Firebase</b> <small>passo obrigatório, uma vez</small></summary>
    <p class="mini">Copie e cole no Firebase: console.firebase.google.com → projeto → Firestore Database → Regras → Publicar.</p>
    <textarea id="regrasFs" rows="10" style="width:100%;font-family:monospace;font-size:.7rem">${esc(REGRAS_FIRESTORE([...new Set([(S.store.usuario() || {}).email || 'SEU_EMAIL@gmail.com', ...(S.cfg.admins || [])].map((x) => String(x).toLowerCase()))]))}</textarea>
    <button class="btn" data-act="copiarRegras">📋 Copiar regras</button>
  </details></section>
  <p class="mini">Controle interno de jornada. Empresas com até 20 empregados não são obrigadas a ter ponto; para usar como registro oficial (REP-P), confirmem com o contador. Banco de horas precisa de acordo escrito com o funcionário (CCT, cl. 27ª: compensação em até 360 dias).</p>`;
  $app.innerHTML = moldura(corpo, 'Ponto da equipe');
  ligarTolEsp();
  document.querySelectorAll('.fBancoUso').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return;
    const fd = new FormData(fm), fid = fm.dataset.f, dia = fd.get('dia'), f = S.funcs.find((x) => x.id === fid);
    if (!dia || !f) return;
    let min = lerDuracao(fd.get('horas'));
    if (!min) { const ctx = ctxEscala(), p = ctx.pessoas.find((x) => x.id === fid) || E.pessoaDe(f), r = E.diaDe(p, dia, ctx); min = r.t ? r.t.trab : 0; }
    if (!min) return toast('Esse dia não tem expediente na escala: informe as horas', true);
    const M = await mes(mkDe(dia)); M.folha = M.folha || {}; const fo = M.folha[fid] = M.folha[fid] || {};
    fo.bancoUso = [...(fo.bancoUso || []).filter((u) => u.dia !== dia), { dia, min, motivo: String(fd.get('motivo') || '').trim() }];
    M.folhaApp = true; salvarMes(mkDe(dia)); await gravarMes(mkDe(dia)).catch(() => {}); agendarPortal();
    const ac = await bancoAcumulado(f, mkDe(dia)).catch(() => null);
    toast(`${P.fmtHoras(min)} tiradas do banco de ${f.nome.split(' ')[0]}${ac && ac.acumulado < 0 ? ` · atenção: saldo ficou ${P.fmtSaldo(ac.acumulado)} (ele fica devendo horas)` : ''}`, ac && ac.acumulado < 0); redesenhar(() => telaPontoEquipe(S.ctxPonto));
  });
  S.ctxPonto = mk;
  document.querySelectorAll('.fAcesso').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fm), f = S.funcs.find((x) => x.id === fm.dataset.f);
    const usuario = P.slug(fd.get('usuario')), senha = String(fd.get('senha'));
    if (!usuario) return toast('Usuário inválido', true);
    if (senha.length < 6) return toast('A senha precisa de pelo menos 6 caracteres', true);
    fm.querySelector('button').disabled = true;
    try {
      const uid = await S.store.criarAcesso(P.emailDeUsuario(usuario), senha);
      await S.store.set('equipeAcesso', uid, { funcId: f.id, nome: f.nome, usuario, email: P.emailDeUsuario(usuario), criado: new Date().toISOString() });
      S.acessos = null; await publicarPortais(true).catch(() => {});
      toast(`Acesso criado: usuário ${usuario}`); telaPontoEquipe(mk);
    } catch (e) {
      fm.querySelector('button').disabled = false;
      toast(/email-already-in-use/.test(e.code || e.message) ? 'Esse usuário já existe. Use outro (ex.: cesar2).' : /operation-not-allowed/.test(e.code || '') ? 'Ative o login por e-mail/senha no Firebase (Authentication).' : 'Não consegui criar: ' + e.message, true);
    }
  });
}

// ----- app do funcionário -----
// funções passadas por férias (acesso.deleg = { compras|nf|caixa: { de, ate, deQuem, nome } }) valem só no período
const msData = (x) => (x instanceof Date ? x.getTime() : typeof x === 'string' ? new Date(x).getTime() : msDe(x));
const delegAtiva = (d) => { if (!d) return false; const t = Date.now(); return t >= msData(d.de) && t <= msData(d.ate); };
function perfilEfetivo(p) {
  if (!p || !p.deleg) return p;
  const e = { ...p, delegadas: [] };
  for (const k of ['nf', 'compras', 'caixa']) { const d = p.deleg[k]; if (!p[k] && delegAtiva(d)) { e[k] = true; e.delegadas.push({ k, ...d }); } }
  return e;
}
async function iniciarFuncionario(perfil) {
  perfil = perfilEfetivo(perfil);
  S.modoFunc = true; S.perfil = perfil;
  document.title = 'Meu ponto · Anita';
  await telaFuncionario();
  if (perfil.nf) S.nfVigiaStatus = 'emitida';
  if (perfil.nf) vigiarNF('anita.nfVistosFunc', (n) => n.status === 'emitida' && n.solicitante && n.solicitante !== 'adm', () => telaFuncionario(), (k) => (k === 1 ? 'Nota fiscal pronta' : `${k} notas fiscais prontas`), 'Abra o app do Anita para enviar ao cliente.');
}
// calendário visual no app do funcionário: os dias dele coloridos, os colegas em cinza
function calFuncHTML(es, pf) {
  const c = es && es.cal; if (!c || !c.dias) return '';
  const hoje = hojeISO();
  const mesHTML = (m) => {
    const [y, mm] = m.split('-').map(Number), n = new Date(y, mm, 0).getDate(), pri = new Date(y, mm - 1, 1).getDay();
    let cels = ''; for (let i = 0; i < pri; i++) cels += '<div class="cal-d vazio"></div>';
    for (let d = 1; d <= n; d++) {
      const iso = `${m}-${C.pad(d)}`, x = c.dias[iso] || { t: 'd' };
      const eu = x.eu && typeof x.eu === 'object', cls = x.t === 'd' ? 'domingo' : x.t === 'f' ? 'fechado' : `${eu ? 'meu' : x.eu === 'ferias' ? 'minhasferias' : 'minhafolga'} ${x.esp ? 'esp' : ''}`;
      const corpo = x.t === 'd' ? '' : x.t === 'f' ? '<i>fechado</i>'
        : (eu ? `<span class="cal-eu">${x.eu.e}${x.eu.ft ? '★' : ''}</span><span class="cal-p meu-chip">${esc(String(c.eu || 'Eu').slice(0, 3))}</span>` : x.eu === 'ferias' ? '<span class="cal-eu fer">🏖</span>' : '<span class="cal-eu folga">folga</span>')
          + (x.o || []).map((nm) => `<span class="cal-p cinza">${esc(String(nm).slice(0, 3))}</span>`).join('');
      cels += `<button type="button" class="cal-d ${cls} ${iso === hoje ? 'hoje' : ''}" data-cf="${iso}"><b>${d}</b>${corpo}</button>`;
    }
    return `<h4>${nomeMes(m)}</h4><div class="cal-sem">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div><div class="cal-grade">${cels}</div>`;
  };
  return `<section class="card calf"><details ${S.calFAberto ? 'open' : ''}><summary><h3 style="display:inline">📅 Calendário da equipe</h3></summary>
    <p class="mini">Cada quadrado é um dia. <b>Azul</b> = você trabalha, com o horário em que entra e o seu nome em azul-escuro. <b>Cinza claro</b> = sua folga (ou "fechado", quando o estacionamento não abre). As etiquetas cinza são os colegas que trabalham no dia${(c.legenda || []).length ? ` (${c.legenda.map((x) => (Array.isArray(x) ? `${esc(x[0])} = ${esc(x[1])}` : `${esc(x.a)} = ${esc(x.n)}`)).join(', ')})` : ''}. ★ = você trabalha na folga porque alguém está de férias. Toque num dia para ver seu horário completo.</p>
    <div id="calFDet" class="cal-det mini"></div>
    ${c.meses.map(mesHTML).join('')}</details></section>`;
}
// detalhe do dia num aviso flutuante (faixa laranja), sem precisar rolar a tela
function popDia(html) {
  document.querySelectorAll('.calf-pop').forEach((x) => x.remove());
  const p = document.createElement('div'); p.className = 'calf-pop';
  p.innerHTML = `<button class="calf-pop-x" aria-label="fechar">✕</button><div>${html}</div>`;
  document.body.appendChild(p);
  const fechar = () => { p.remove(); document.removeEventListener('click', fora, true); document.querySelectorAll('.calf .cal-d.sel').forEach((e) => e.classList.remove('sel')); };
  const fora = (ev) => { if (!p.contains(ev.target) && !ev.target.closest('[data-cf]')) fechar(); };
  p.querySelector('.calf-pop-x').onclick = fechar;
  setTimeout(() => document.addEventListener('click', fora, true), 0);
}
function ligarCalFunc(es) {
  const c = es && es.cal; if (!c) return;
  const det = document.getElementById('calFDet'), dt = document.querySelector('.calf details');
  if (dt) dt.ontoggle = () => { S.calFAberto = dt.open; };
  document.querySelectorAll('[data-cf]').forEach((b) => b.onclick = () => {
    const iso = b.dataset.cf, x = c.dias[iso] || { t: 'd' }, nd = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(iso + 'T12:00').getDay()];
    document.querySelectorAll('.calf .cal-d.sel').forEach((e) => e.classList.remove('sel')); b.classList.add('sel');
    if (!det) return;
    if (x.t !== 'a') { popDia(`<b>${nd} ${dataBR(iso)}</b>: ${x.t === 'f' ? 'não abrimos' : 'fechado'}`); return; }
    const eu = x.eu && typeof x.eu === 'object' ? `você trabalha <b>${x.eu.e}–${x.eu.s}</b>${x.eu.ft ? ' (na sua folga, porque alguém está de férias: as horas desse dia vão para o banco de horas)' : ''}` : x.eu === 'ferias' ? 'você está de <b>férias</b> 🏖' : 'sua <b>folga</b>';
    popDia(`<b>${nd} ${dataBR(iso)}</b>${x.esp ? ' · horário de sábado / feriado' : ''}: ${eu}.<br>${(x.o || []).length ? `Trabalham também: ${x.o.map(esc).join(', ')}.` : 'Nenhum colega escalado.'}${(x.fe || []).length ? ` De férias: ${x.fe.map(esc).join(', ')}.` : ''}`);
  });
}
function tabPagto(pg) {
  const lin = (t, v, cls = '') => `<tr class="${cls}"><td>${t}</td><td class="r">${v}</td></tr>`;
  const nM = nomeMes(pg.mk).split(' ')[0], nV = pg.mkVt ? nomeMes(pg.mkVt).split(' ')[0] : '';
  const cab = (t) => `<tr class="grupo-pg"><td colspan="2">${t}</td></tr>`;
  const vtBruto = pg.vtBruto != null ? pg.vtBruto : pg.vt;
  return `<table class="tab demo-pg"><tbody>
    ${cab(`Trabalhado em ${nM}`)}
    ${lin(`Premiação da lavagem${pg.diasTrab ? `<small>${pg.diasTrab} dias trabalhados</small>` : ''}${pg.bonus ? `<small>diária ${brl(pg.diario)} + bônus da meta do mês ${brl(pg.bonus)}</small>` : ''}${pg.corte ? `<small>${esc(pg.corte)}</small>` : ''}`, brl(pg.premio))}
    ${(pg.extras || []).map((e) => lin(`+ ${esc(e.desc)}`, brl(e.valor))).join('')}
    ${(pg.descontos || []).map((e) => lin(`− ${esc(e.desc)}`, '−' + brl(e.valor))).join('')}
    ${pg.mkVt ? cab(`Adiantado para ${nV}`) : ''}
    ${pg.mkVt ? lin(`Vale-transporte<small>${pg.vtDias} dias de trabalho × ${brl(pg.vtDia)}</small>`, brl(vtBruto)) : ''}
    ${pg.vtDesc ? lin(`− Desconto do vale-transporte<small>até 6% do salário base${pg.vtDescFerias ? `, proporcional aos dias trabalhados (${pg.vtDias} de ${pg.vtDescFerias})` : ''}</small>`, '−' + brl(pg.vtDesc)) : ''}
    ${pg.va && pg.vaPix ? lin(`Vale-alimentação<small>${pg.vaDias} dias${pg.vaFerDias ? ` (${pg.vaFerDias} de férias)` : ''}</small>`, brl(pg.va)) : ''}
    ${lin('<b>Total no PIX</b>', `<b>${brl(pg.total)}</b>`, 'tot')}
    ${pg.va && !pg.vaPix ? lin(`Vale-alimentação no cartão de benefício<small>${pg.vaDias} dias${pg.vaFerDias ? ` (${pg.vaFerDias} de férias)` : ''}</small>`, brl(pg.va)) : ''}
  </tbody></table>
  <p class="mini">Crédito por PIX até o primeiro dia útil do mês (${dataBR(C.primeiroDiaUtil(pg.diaPg))})${pg.va && !pg.vaPix ? '; o vale-alimentação vai no cartão' : ''}. O salário de ${nM}${pg.gratifFora ? ' e as gratificações (caixa, insalubridade) vêm' : ' vem'} na folha de pagamento, à parte. Dúvidas: fale com o Alexandre.</p>`;
}
async function telaFuncionario(msg) {
  const pf = S.perfil, hoje = hojeISO();
  let marcas = [], portal = null, local = null, erro = '';
  try { marcas = await S.store.listPonto(pf.funcId, hoje, hoje); } catch (e) { erro = ehPermissao(e) ? 'Seu acesso ainda não foi liberado. Avise o Alexandre.' : e.message; }
  try { portal = await S.store.get('portal', pf.funcId); } catch (e) { /* ainda não publicado */ }
  let nfs = [];
  if (pf.nf) { try { const [ab, rec] = await Promise.all([S.store.consulta('nfs', [['status', 'in', ['pendente', 'emitida']]]), S.store.consulta('nfs', [['criado', '>=', diasAtras(45)]])]); nfs = juntarPorId(ab, rec); } catch (e) { /* acesso às notas ainda não liberado */ } }
  nfs = nfs.filter((n) => n.solicitante && n.solicitante !== 'adm'); // só as pedidas pela equipe (as da administração ficam de fora)
  S.nfCache = nfs;
  let cxNotas = [];
  if (pf.caixa) { try { cxNotas = await S.store.consulta('caixaNotas', [['dia', '>=', E.addDias(hojeISO(), -5)]]); } catch (e) { /* acesso ao livro ainda não liberado */ } }
  let compras = [];
  if (pf.compras) { try { const [ab, minhas, ent] = await Promise.all([S.store.consulta('compras', [['status', '==', 'pedido']]), S.store.consulta('compras', [['solicitante', '==', pf.funcId]]), S.store.consulta('compras', [['entregue.em', '>=', E.addDias(hojeISO(), -30)]])]); compras = juntarPorId(ab, minhas, ent); } catch (e) { /* acesso à lista ainda não liberado */ } }
  const nfProntas = nfs.filter((n) => n.status === 'emitida').length;
  try { if (pf.nf) localStorage.setItem('anita.nfVistosFunc', JSON.stringify(nfs.filter((n) => n.status === 'emitida').map((n) => n.id))); } catch (e) { /* sem armazenamento */ }
  const pagamentos = ((portal && portal.pagamentos) || []).slice().sort((a, b) => (a.diaPg < b.diaPg ? 1 : -1));
  try { local = await localTrabalho(); } catch (e) { /* sem local */ }
  const d = P.porDia(marcas)[0] || { por: {} }, prox = P.proxima(d.por);
  const tolHoje = portal && portal.tolerancias && portal.tolerancias[hoje];
  const h = portal && portal.horario, jan = P.janela(h, hoje, janelaComTol(local, tolHoje)), agora = Date.now();
  const dentro = jan && agora >= jan.de && agora <= jan.ate;
  const aviso = !P.temHorario(h) ? 'Seu horário ainda não foi cadastrado. Avise o Alexandre.'
    : !jan ? 'Hoje não há expediente no seu horário.'
      : !dentro ? `Os botões funcionam hoje das ${P.horaDe(jan.de)} às ${P.horaDe(jan.ate)}.` : '';
  const botao = ([k, t]) => {
    const feito = d.por[k], pode = !feito && dentro && (k === prox || (k === 'saida' && prox === 'almoco'));
    return `<button class="pbtn ${feito ? 'feito' : ''} ${k === prox && dentro ? 'prox' : ''}" data-act="baterPonto" data-tipo="${k}" ${pode ? '' : 'disabled'}><span>${t}</span><b>${feito ? P.horaDe(feito.ts) : '--:--'}</b></button>`;
  };
  const v = portal && portal.meses && portal.meses[mkDe(hoje)], hj = v && v.hoje && v.hoje.dia === hoje ? v.hoje : null;
  const pct = (x) => String(x).replace('.', ',');
  let metaDia = '';
  if (hj && hj.regraNova) metaDia = hj.prox ? `🎯 Faltam <b>${hj.prox.faltam} carro${hj.prox.faltam > 1 ? 's' : ''}</b> para a premiação de hoje subir para <b>${pct(hj.prox.pct)}%</b>: cerca de <b>+${brl(hj.prox.ganho)}</b> para você. Bora!` : (hj.contados ? '🏆 Meta máxima do dia batida! Cada carro a mais ainda soma na premiação.' : '');
  else if (hj && hj.mais1) metaDia = `🚗 Cada lavagem paga a mais hoje rende cerca de <b>+${brl(hj.mais1.ganho)}</b> para você.`;
  let metaMes = '';
  if (v && v.regraNova) {
    if (v.proxMeta) { const falta = v.proxMeta.carros - v.carrosEquipe, porDia = v.restamDias ? Math.ceil(falta / v.restamDias) : falta; metaMes = `🎯 Faltam <b>${falta} carros</b> no mês para o bônus de <b>+${brl(v.proxMeta.valor)}</b> para você${v.restamDias > 1 ? ` (cerca de <b>${porDia} por dia</b> nos ${v.restamDias} dias que restam)` : v.restamDias === 1 ? ' (resta 1 dia de trabalho no mês)' : ''}.`; }
    else metaMes = '🏆 Bônus mensal máximo garantido! Parabéns, equipe.';
  }
  const comissao = v ? `
    <div class="kpis">
      <div class="kpi"><small>Carros hoje</small><b>${hj ? hj.contados : 0}</b><small>equipe</small></div>
      <div class="kpi"><small>Premiação hoje</small><b>${brl(hj ? hj.premio : 0)}</b>${hj && hj.pct ? `<small>${pct(hj.pct)}% da base</small>` : ''}</div>
    </div>
    ${metaDia ? `<p class="meta-falta">${metaDia}</p>` : ''}
    <div class="kpis">
      <div class="kpi"><small>Carros no mês</small><b>${v.carrosEquipe}</b><small>equipe</small></div>
      <div class="kpi"><small>Premiação do mês</small><b>${brl(v.premio)}</b><small>até agora${v.bonus ? `, com bônus ${brl(v.bonus)}` : ''}</small></div>
    </div>
    ${metaMes ? `<p class="meta-falta">${metaMes}</p>` : ''}
    ${(() => {
      const bm = v.banco, ant = portal.meses[somaMes(mkDe(hoje), -1)], ba = ant && ant.banco;
      if (!bm && !v.extrasHoras) return '';
      return `<div class="banco"><b>⏱ Banco de horas</b>
        <div class="kpis"><div class="kpi"><small>${nomeMes(mkDe(hoje)).split(' ')[0]}</small><b class="${bm && bm.saldo > 0 ? 'pos' : bm && bm.saldo < 0 ? 'neg' : ''}">${P.fmtSaldo(bm ? bm.saldo : 0)}</b><small>${bm ? bm.dias : 0} ${bm && bm.dias === 1 ? "dia" : "dias"} com ponto</small></div>
        ${bm && bm.acumulado != null ? `<div class="kpi"><small>Saldo do período</small><b class="${bm.acumulado > 0 ? 'pos' : bm.acumulado < 0 ? 'neg' : ''}">${P.fmtSaldo(bm.acumulado)}</b><small>${nomeMes(bm.desde || '2026-12').split(' ')[0]} a ${bm.fecha ? nomeMes(bm.fecha).split(' ')[0] : ''}${bm.fecha ? ` · acerto em ${dataBR(`${bm.fecha}-${C.pad(C.diasNoMes(bm.fecha))}`).slice(0, 5)}` : ''}</small></div>` : ba ? `<div class="kpi"><small>${nomeMes(somaMes(mkDe(hoje), -1)).split(' ')[0]}</small><b class="${ba.saldo > 0 ? 'pos' : ba.saldo < 0 ? 'neg' : ''}">${P.fmtSaldo(ba.saldo)}</b><small>mês anterior</small></div>` : ''}</div>
        ${bm && (bm.usos || []).length ? `<p class="mini">Usado do banco neste mês: ${bm.usos.map((u) => `${dataBR(u.dia).slice(0, 5)} ${P.fmtHoras(u.min)}${u.motivo ? ` (${esc(u.motivo)})` : ''}`).join(' · ')}</p>` : ''}
        ${v.extrasHoras ? `<p class="mini">Horas extras aprovadas para pagamento no mês: <b>${brl(v.extrasHoras)}</b>.</p>` : ''}
        ${bm && bm.faltaSabado ? `<p class="mini">Sábado mais curto: neste mês ${P.fmtHoras(bm.faltaSabado)} a compensar, ${P.fmtHoras(bm.compSabado || 0)} já compensadas com horas a mais (ex.: cobrindo a folga de um colega).</p>` : ''}
        <p class="mini">Saldo = horas trabalhadas − horas previstas na sua escala. As horas a mais do mês primeiro compensam o sábado mais curto; o que passar disso vai para o banco. O banco nunca fica negativo por causa do sábado. O saldo acumula de um mês para o outro (de dezembro a novembro). Pode ser usado em folgas ou saídas combinadas com o Alexandre; o que sobrar no acerto, no fim de novembro, é pago como hora extra.</p></div>`;
    })()}
    <p class="mini">Premiação e bônus são pagos no dia ${dataBR(v.diaPg).slice(0, 5)}. Atualizado às ${new Date(portal.atualizado).toLocaleTimeString('pt-BR').slice(0, 5)} de ${new Date(portal.atualizado).toLocaleDateString('pt-BR').slice(0, 5)}.</p>`
    : '<p class="mini">Os números do dia ainda não foram publicados.</p>';
  // próximo dia de trabalho
  const cal = (h && h.calendario) || {};
  let proxDia = null; for (let i = 1; i <= 14; i++) { const iso = E.addDias(hoje, i); if (cal[iso]) { proxDia = { iso, ...cal[iso] }; break; } }
  const amanha = E.addDias(hoje, 1), nomeDia = (iso) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(iso + 'T12:00').getDay()];
  const blocoAmanha = proxDia ? `<p>${proxDia.iso === amanha ? '<b>Amanhã</b>' : `Amanhã (${nomeDia(amanha)}) é folga. <b>Próximo dia</b>`}: ${nomeDia(proxDia.iso)} ${dataBR(proxDia.iso).slice(0, 5)}, das <b>${P.minParaHora(proxDia.ini)} às ${P.minParaHora(proxDia.fim)}</b>${proxDia.almoco ? ` (intervalo de ${proxDia.almoco} min)` : ''}.</p>` : '';
  // sábados e folgas
  const es = portal && portal.escala;
  const mksEsc = [mkDe(hoje), somaMes(mkDe(hoje), 1)];
  const blocoEscala = es ? mksEsc.map((mk) => [mk, (es.meses || {})[mk] || []]).filter(([, l]) => l.length).map(([mk, l]) => `<h4>Sábados de ${nomeMes(mk).split(' ')[0]}</h4>
      <div class="sab-lista">${l.map((x) => `<div class="${x.eu ? 'eu' : ''} ${x.fechado ? 'fech' : ''}"><b>${dataBR(x.sab).slice(0, 5)}</b><span>${x.fechado ? 'não abrimos' : x.nomes.length ? esc(x.nomes.join(', ')) : 'a definir'}</span></div>`).join('')}</div>`).join('')
      + (es.folgas && es.folgas.some((d) => d >= hoje) ? `<p class="mini">Suas folgas pelo sábado trabalhado: <b>${es.folgas.filter((d) => d >= hoje).map((d) => `${nomeDia(d)} ${dataBR(d).slice(0, 5)}`).join(', ')}</b>.</p>` : (hoje < es.desde ? `<p class="mini">A escala 5x2, com folga depois do sábado trabalhado, começa em ${dataBR(es.desde)}.</p>` : ''))
      + ((es.folgasTrab || []).some((d) => d >= hoje) ? `<p class="mini">★ Você trabalha na folga (alguém de férias; as horas vão para o banco de horas): <b>${es.folgasTrab.filter((d) => d >= hoje).map((d) => `${nomeDia(d)} ${dataBR(d).slice(0, 5)}`).join(', ')}</b>.</p>` : '')
    : '';
  const coms = (portal && portal.comunicados) || [];
  const { naoLidos, blocoComsNovos, blocoComs } = blocosComunicados(coms, 'logo abaixo do ponto');
  $app.innerHTML = `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Olá, ${esc(pf.nome || (portal && portal.nome) || '')}</b><small>${dataBR(hoje)}${jan ? ` · expediente ${P.minParaHora(jan.exp.ini)}–${P.minParaHora(jan.exp.fim)}${jan.exp.cobre ? ` · cobrindo colega: ponto liberado das ${P.minParaHora(jan.exp.janIni)} às ${P.minParaHora(jan.exp.janFim)}` : ''}` : ''}</small></span></div><span class="topo-dir">${pf.nf ? `<a class="com-ic" href="#notas" data-act="nfIr" title="Notas fiscais">🧾${nfProntas ? `<em>${nfProntas}</em>` : ''}</a>` : ''}<a class="com-ic" href="#comunicados" data-act="comIr" title="Comunicados">📢${naoLidos ? `<em>${naoLidos}</em>` : ''}</a><button class="btn link claro" data-act="sairFunc">Sair</button></span></header>
  <main class="func-app">
    <section class="card">
      ${erro ? `<p class="erro">${esc(erro)}</p>` : ''}${msg ? `<p class="${msg.erro ? 'erro' : 'ok'}">${esc(msg.txt)}</p>` : ''}
      <div class="pbotoes">${P.TIPOS.map(botao).join('')}</div>
      ${aviso ? `<p class="mini">${esc(aviso)}</p>` : '<p class="mini">O ponto só é aceito no estacionamento.</p>'}
      ${tolHoje && jan ? `<p class="mini tol-hoje">⏱ Hoje o ponto está liberado das ${P.horaDe(jan.de)} às ${P.horaDe(jan.ate)}${tolHoje.motivo ? ` (${esc(tolHoje.motivo)})` : ''}.</p>` : ''}
    </section>
    ${blocoComsNovos}
    ${(() => {
      const pg = pagamentos.find((x) => hoje >= x.diaPg && hoje <= C.primeiroDiaUtil(x.diaPg)); // em destaque do dia 1º até o 1º dia útil
      return pg ? `<section class="card pagto-func"><h3>💵 Seu pagamento de ${nomeMes(pg.mk).split(' ')[0]} <small>crédito até ${dataBR(C.primeiroDiaUtil(pg.diaPg))}</small></h3><p class="total-func">${brl(pg.total)}</p>${tabPagto(pg)}</section>` : '';
    })()}
    ${pf.caixa ? blocoCaixaFunc(cxNotas) : ''}
    ${pf.nf ? blocoNFFunc(nfs, portal) : ''}
    ${pf.compras ? blocoComprasFunc(compras, portal) : ''}
    <section class="card">${comissao}</section>
    ${(pf.delegadas || []).length ? `<section class="card alerta-card">🏖 Enquanto ${esc((pf.delegadas[0].nome || '').split(' ')[0])} está de férias (até ${new Date(msData(pf.delegadas[0].ate)).toLocaleDateString('pt-BR').slice(0, 5)}), você também cuida de: <b>${pf.delegadas.map((d) => ({ nf: 'notas fiscais', compras: 'lista de compras', caixa: 'livro do caixa' }[d.k])).join(', ')}</b>.</section>` : ''}
    ${blocoAmanha || blocoEscala ? `<section class="card"><h3>Minha escala</h3>${blocoAmanha}${blocoEscala}</section>` : ''}
    ${calFuncHTML(es, pf)}
    ${blocoComs}
    ${pagamentos.length ? `<section class="card hist-pg"><h3>🧾 Meus pagamentos</h3>${pagamentos.map((pg) => `<details><summary><span>${dataBR(pg.diaPg)}${C.primeiroDiaUtil(pg.diaPg) >= hoje ? ` (crédito até ${dataBR(C.primeiroDiaUtil(pg.diaPg)).slice(0, 5)})` : ''} · Premiação de ${nomeMes(pg.mk).split(' ')[0]}</span><b>${brl(pg.total)}</b></summary>${tabPagto(pg)}</details>`).join('')}<p class="mini">Toque em uma linha para ver os detalhes.</p></section>` : ''}
    <details class="mini senha"><summary>Trocar minha senha</summary>
      <form id="fSenha" class="linha"><input type="password" name="senha" minlength="6" required autocomplete="new-password" placeholder="nova senha (6+)"><button class="btn">Trocar</button></form>
    </details>
  </main>`;
  if (pf.nf) ligarNFFunc(nfs, portal);
  if (pf.compras) ligarComprasFunc();
  ligarCalFunc(es);
  if (pf.caixa) ligarCaixaFunc();
  const fs = document.getElementById('fSenha');
  if (fs) fs.onsubmit = async (ev) => {
    ev.preventDefault();
    try { await S.store.trocarSenha(new FormData(fs).get('senha')); toast('Senha trocada'); fs.reset(); }
    catch (e) { toast(/recent-login/.test(e.code || '') ? 'Por segurança, saia, entre de novo e troque a senha logo em seguida.' : 'Não consegui trocar: ' + e.message, true); }
  };
}
async function baterPonto(tipo, btn) {
  if (btn) { btn.disabled = true; btn.querySelector('b').textContent = '📍…'; }
  try {
    const [pos, local, portal] = await Promise.all([pegarPosicao(), localTrabalho(), S.store.get('portal', S.perfil.funcId).catch(() => null)]);
    const jan = P.janela(portal && portal.horario, hojeISO(), janelaComTol(local, portal && portal.tolerancias && portal.tolerancias[hojeISO()])), agora = Date.now();
    if (!jan || agora < jan.de || agora > jan.ate) return telaFuncionario({ erro: true, txt: 'Fora do seu horário de trabalho.' });
    const ck = P.noLocal(pos, local);
    if (!ck.ok) return telaFuncionario({ erro: true, txt: ck.motivo || `Você está a ${ck.dist} m do estacionamento (precisão do GPS ${ck.acc} m). O ponto só pode ser registrado no local de trabalho.` });
    await S.store.addPonto(S.perfil.funcId, { tipo, dia: hojeISO(), lat: pos.lat, lng: pos.lng, acc: Math.round(pos.acc), dist: ck.dist, ok: true, manual: false });
    telaFuncionario({ txt: `${P.NOME_TIPO[tipo]} registrada às ${horaAgora()}.` });
  } catch (e) {
    telaFuncionario({ erro: true, txt: ehPermissao(e) ? 'O sistema recusou a marcação. Avise o Alexandre.' : e.message });
  }
}

// ---------- TELA: escala 5x2 (#/escala/AAAA-MM) ----------
const CORES_ESC = { atendente: '#257de0', lavador: '#f47230' };
function cfgEscala() { const c = { desde: E.DESDE_PADRAO, sabados: {}, fechados: {}, funcionamento: {}, especiais: {}, ...(S.cfg.escala || {}) }; c.fechados = c.fechados || {}; c.funcionamento = c.funcionamento || {}; c.especiais = c.especiais || {}; return c; }
function ctxEscala() {
  const ce = cfgEscala();
  const pessoas = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => (a.funcao === b.funcao ? a.nome.localeCompare(b.nome) : a.funcao === 'atendente' ? -1 : 1)).map(E.pessoaDe);
  return { ...ce, pessoas };
}
function horarioEfetivo(f, de, ate) {
  const ctx = ctxEscala(), p = ctx.pessoas.find((x) => x.id === f.id) || E.pessoaDe(f);
  return { ...(f.horario || {}), calendario: E.calendario(p, de, ate, ctx) };
}
function resumoHorario(f) {
  const dias = E.diasDoCadastro(f.horario);
  const txt = E.DIAS.map(([d, n]) => { const t = E.turno(dias[d]); return t ? `${n} ${E.mh(t.e)}–${E.mh(t.s)}` : null; }).filter(Boolean);
  return txt.length ? txt.join(' · ') : '';
}
function svgSemana(segunda, ctx) {
  const pessoas = ctx.pessoas, W = 360, L = 58, T0 = 390, T1 = 1230, k = (W - L - 4) / (T1 - T0), x = (m) => L + (m - T0) * k;
  const RH = 13, GAP = 3, partes = []; let y = 14;
  partes.push(`<g><rect x="${L}" y="2" width="9" height="9" rx="2" fill="${CORES_ESC.atendente}"/><text x="${L + 12}" y="10">atendente</text><rect x="${L + 72}" y="2" width="9" height="9" rx="2" fill="${CORES_ESC.lavador}"/><text x="${L + 84}" y="10">lavador</text><rect x="${L + 136}" y="2" width="9" height="9" fill="#d32f2f"/><text x="${L + 148}" y="10">ninguém</text><rect x="${L + 196}" y="2" width="9" height="9" fill="#f2a600"/><text x="${L + 208}" y="10">sem caixa</text></g>`);
  for (const [d, nome] of E.DIAS) {
    const iso = E.addDias(segunda, d - 1), fn = E.funcionamentoDia(ctx, iso);
    y += 8;
    partes.push(`<text class="esc-dia" x="2" y="${y + 9}">${nome} ${iso.slice(8)}/${iso.slice(5, 7)}</text>`);
    for (let h = 8; h <= 20; h += 2) partes.push(`<text class="esc-hora" x="${x(h * 60)}" y="${y + 9}" text-anchor="middle">${h}</text>`);
    y += 12;
    if (ctx.fechados[iso] || !fn) { partes.push(`<text class="esc-folga" x="${x(420) + 4}" y="${y + 6}">não abrimos</text>`); y += 10; continue; }
    const alturaDia = pessoas.length * (RH + GAP) + 10;
    partes.push(`<rect x="${x(fn[0])}" y="${y - 1}" width="${(fn[1] - fn[0]) * k}" height="${alturaDia}" class="esc-aberto"/>`);
    for (let h = 8; h < 21; h += 2) partes.push(`<line x1="${x(h * 60)}" x2="${x(h * 60)}" y1="${y - 1}" y2="${y + alturaDia - 1}" class="esc-grade"/>`);
    for (const p of pessoas) {
      const { t, motivo } = E.diaDe(p, iso, ctx);
      partes.push(`<text class="esc-nome" x="2" y="${y + 10}">${esc(p.nome.split(' ')[0])}</text>`);
      if (t) {
        const cor = CORES_ESC[p.atende ? 'atendente' : 'lavador'], tit = `${p.nome}${motivo === 'cobertura' ? ' (cobrindo folga)' : ''}: ${E.mh(t.e)}–${E.mh(t.s)}${t.a ? `, intervalo de ${t.a} min (revezado no dia)` : ''} (${E.fmtH(t.trab)})`;
        const segs = [[t.e, t.s]];
        for (let [a, b] of segs) { a = Math.max(a, T0); b = Math.min(b, T1); if (b > a) partes.push(`<rect x="${x(a) + 1}" y="${y}" width="${Math.max(1, (b - a) * k - 2)}" height="${RH}" rx="3" fill="${cor}" ${motivo === 'cobertura' ? 'stroke="#191919" stroke-width="1"' : ''}><title>${esc(tit)}</title></rect>`); }
      } else partes.push(`<text class="esc-folga" x="${x(fn[0]) + 4}" y="${y + 10}">${motivo}</text>`);
      y += RH + GAP;
    }
    for (const f of E.cobertura(iso, ctx)) {
      const cor = !f.tot ? '#d32f2f' : !f.at ? '#f2a600' : ['#dbe8f8', '#b3cff0', '#7fb0e6', '#4a8fd9'][Math.min(3, f.tot - 1)];
      partes.push(`<rect x="${x(f.m)}" y="${y + 1}" width="${15 * k}" height="7" fill="${cor}"><title>${E.mh(f.m)}: ${f.tot} pessoa(s), ${f.at} no caixa, ${f.lv} na lavagem</title></rect>`);
    }
    partes.push(`<text class="esc-nome" x="2" y="${y + 8}">cobertura</text>`);
    y += 12;
  }
  return `<svg viewBox="0 0 ${W} ${y + 4}" class="esc-svg" role="img" aria-label="Horários da semana de ${dataBR(segunda)}">${partes.join('')}</svg>`;
}
// ---------- calendário visual da escala (dois meses) ----------
const CORES_PESSOA = ['#1d5fa8', '#c2410c', '#15803d', '#7c3aed', '#b91c1c', '#0e7490', '#a16207', '#be185d'];
function diaEscala(iso, ctx) {
  const pessoas = ctx.pessoas, d = new Date(iso + 'T12:00').getDay(), esp = !!E.especialEm(ctx, iso) && d !== 6;
  if ((ctx.fechados || {})[iso]) return { tipo: 'fechado' };
  if (d === 0 && !esp) return { tipo: 'domingo' };
  const trab = [], ferias = [], folga = [];
  for (const p of pessoas) {
    const r = E.diaDe(p, iso, ctx);
    if (r.t) trab.push({ p, t: r.t, motivo: r.motivo, de: r.de, forma: r.forma });
    else if (r.motivo === 'férias') ferias.push(p);
    else if (r.motivo === 'folga do sábado' || r.motivo === 'folga (feriado)' || (r.motivo === 'folga' && d !== 6)) folga.push(p);
  }
  const at = trab.filter((x) => x.p.atende).length, lv = trab.length - at;
  return { tipo: 'aberto', esp, trab, ferias, folga, at, lv, alerta: !trab.length ? 'ninguém' : !at ? 'sem atendente' : (!lv && d !== 6 && !esp) ? 'sem lavador' : '' };
}
async function telaCalendario(mk) {
  const ctx = ctxEscala(), cor = {}; ctx.pessoas.forEach((p, i) => { cor[p.id] = CORES_PESSOA[i % CORES_PESSOA.length]; });
  const ini = (p) => String((p && p.nome) || '?').split(' ')[0], ini2 = ini;
  const meses = [mk, somaMes(mk, 1)];
  const mesHTML = (m) => {
    const [y, mm] = m.split('-').map(Number), n = new Date(y, mm, 0).getDate(), pri = new Date(y, mm - 1, 1).getDay();
    let cels = ''; for (let i = 0; i < pri; i++) cels += '<div class="cal-d vazio"></div>';
    for (let d = 1; d <= n; d++) {
      const iso = `${m}-${String(d).padStart(2, '0')}`, x = diaEscala(iso, ctx);
      const cls = x.tipo !== 'aberto' ? x.tipo : `${new Date(iso + 'T12:00').getDay() === 6 || x.esp ? 'sab' : ''} ${x.esp ? 'esp' : ''} ${x.alerta ? 'alerta' : ''}`;
      const corpo = x.tipo === 'domingo' ? '' : x.tipo === 'fechado' ? `<i>fechado${ctx.fechados[iso] === 'banco' ? ' ⏱' : ''}</i>`
        : (x.esp ? '<i class="cal-esp">hor. sáb.</i>' : '') + x.trab.map((t) => `<span class="cal-p ${t.motivo === 'folga trabalhada' ? 'ftrab' : ''}" style="background:${cor[t.p.id]}">${esc(ini(t.p).slice(0, 3))}${t.motivo === 'folga trabalhada' ? '★' : ''}</span>`).join('') + x.ferias.map((p) => `<span class="cal-p fer" style="color:${cor[p.id]}">🏖${esc(ini(p).slice(0, 3))}</span>`).join('');
      const fx = S.calFer && S.calFer.ini && iso >= S.calFer.ini && iso <= (S.calFer.fim || S.calFer.ini);
      cels += `<button class="cal-d ${cls} ${S.calDia === iso && !S.calFer ? 'sel' : ''} ${fx ? 'faixa' : ''}" data-act="calDia" data-dia="${iso}"><b>${d}</b>${corpo}</button>`;
    }
    return `<section class="card cal-mes"><h3>${nomeMes(m)}</h3><div class="cal-sem">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div><div class="cal-grade">${cels}</div></section>`;
  };
  const painelFerias = (() => {
    if (S.leitura) return '';
    const cf = S.calFer;
    if (!cf) return `<p><button class="btn" data-act="calFerIni">🏖 Lançar férias no calendário</button></p>`;
    const ini = cf.ini, fim = cf.fim || cf.ini;
    const sel = cf.quem ? ctx.pessoas.find((p) => p.id === cf.quem) : null, parc = sel ? E.parceiroDe(sel, ctx) : null;
    return `<section class="card cal-fer"><h3>🏖 Lançar férias</h3>
      <p>${!ini ? 'Toque no <b>primeiro dia</b> das férias.' : !cf.fim ? `Início: <b>${dataBR(ini)}</b>. Agora toque no <b>último dia</b> (ou salve só este dia).` : `De <b>${dataBR(ini)}</b> a <b>${dataBR(fim)}</b> · <b>${E.diasEntre(ini, fim)} dias</b> corridos`}</p>
      ${ini ? `<div class="esc-chips"><small>Quem:</small>${ctx.pessoas.map((p) => `<button class="chip ${cf.quem === p.id ? 'on' : ''}" data-act="calFerQuem" data-id="${p.id}">${esc(ini2(p))}</button>`).join('')}</div>
      <div class="linha"><label>Quem cobre<select id="calFerCobre"><option value="">ninguém</option>${ctx.pessoas.filter((p) => p.id !== cf.quem).map((p) => `<option value="${p.id}" ${p.id === (cf.cobre ?? parc) ? 'selected' : ''}>${esc(ini2(p))}</option>`).join('')}</select></label>
        <small>As horas a mais de quem trabalha na folga vão para o banco de horas.</small></div>
      <p><button class="btn grande-inline" data-act="calFerSalvar" ${cf.quem ? '' : 'disabled'}>Salvar férias</button> <button class="btn link" data-act="calFerCancelar">cancelar</button></p>
      <p class="mini">Ao salvar, o app tira a pessoa da escala nesses dias, reorganiza os sábados, põe todos para trabalhar a folga da semana (mínimo de 3) e recalcula VT, VA e premiação.</p>` : '<p><button class="btn link" data-act="calFerCancelar">cancelar</button></p>'}
    </section>`;
  })();
  const det = (() => {
    const iso = S.calDia; if (!iso || !meses.includes(iso.slice(0, 7))) return '<p class="mini">Toque num dia para ver os horários.</p>';
    const x = diaEscala(iso, ctx), dw = new Date(iso + 'T12:00').getDay(), nomeD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][dw];
    const atual = x.tipo === 'fechado' ? (ctx.fechados[iso] === 'banco' ? 'fechadoBanco' : 'fechado') : x.esp ? 'sabado' : dw === 0 ? 'fechado' : 'normal';
    const op = (t, txt) => `<button class="chip ${atual === t ? 'on' : ''}" data-act="calTipo" data-dia="${iso}" data-tipo="${t}">${txt}</button>`;
    const opcoes = S.leitura ? '' : `<div class="esc-chips cal-ops">${dw === 0 ? '' : op('normal', dw === 6 ? '✅ Abrimos (sábado)' : '✅ Dia normal')}${op('fechado', '🚫 Não abrimos')}${dw === 0 ? '' : op('fechadoBanco', '🚫 Não abrimos · desconta do banco de horas')}${dw === 6 ? '' : op('sabado', '🕘 Horário de sábado / feriado')}</div>`;
    // quem trabalha no sábado ou no feriado com horário de sábado: tocar para incluir ou tirar
    const quem = S.leitura || !(dw === 6 || x.esp) || x.tipo !== 'aberto' ? '' : `<div class="esc-chips"><small>Quem trabalha:</small>${ctx.pessoas.map((p) => { const fer = (x.ferias || []).some((q) => q.id === p.id), on = (x.trab || []).some((t) => t.p.id === p.id); return `<button class="chip ${on ? 'on' : ''}" data-act="calPessoa" data-dia="${iso}" data-id="${p.id}" ${fer ? 'disabled' : ''}>${fer ? '🏖 ' : ''}${esc(ini(p))}</button>`; }).join('')}</div>`;
    if (x.tipo !== 'aberto') return `<p><b>${nomeD} ${dataBR(iso)}</b>: ${x.tipo === 'fechado' ? `não abrimos${ctx.fechados[iso] === 'banco' ? ' · as horas previstas de cada um saem do banco de horas (quem está de férias não)' : ''}` : 'fechado (domingo)'}</p>${opcoes}`;
    return `<p><b>${nomeD} ${dataBR(iso)}</b>${x.esp ? ' · <b>horário de sábado / feriado</b>' : ''}${x.alerta ? ` <span class="neg">⚠ ${x.alerta}</span>` : ''}</p>${opcoes}${quem}
      ${x.trab.map((t) => `<div class="cal-lin"><span class="cal-p" style="background:${cor[t.p.id]}">${esc(ini(t.p))}</span> ${E.mh(t.t.e)}–${E.mh(t.t.s)} <small>${t.p.atende ? 'atendente' : 'lavador'}${t.motivo === 'cobre férias' ? ' · cobre férias' : t.motivo === 'folga trabalhada' ? ` · <b>trabalha na folga</b> (${t.de && ctx.pessoas.find((q) => q.id === t.de) ? `férias de ${esc(ini(ctx.pessoas.find((q) => q.id === t.de)))}` : 'férias'}; vai para o banco)` : t.motivo === 'cobertura' ? ' · cobre folga' : ''}</small></div>`).join('')}
      ${x.ferias.length ? `<p class="mini">🏖 De férias: ${x.ferias.map((p) => { const v = E.feriasEm(p, iso) || {}; return `${esc(ini(p))} <small>(${dataBR(v.ini || iso).slice(0, 5)} a ${dataBR(v.fim || iso).slice(0, 5)})</small>${S.leitura ? '' : ` <button class="btn link mini perigo" data-act="calFerApagar" data-f="${p.id}" data-id="${v.id || ''}">apagar</button>`}`; }).join(' · ')}</p>` : ''}
      ${x.folga.length ? `<p class="mini">Folga: ${x.folga.map((p) => esc(ini(p))).join(', ')}</p>` : ''}`;
  })();
  const alertas = []; for (const m of meses) { const [y, mm] = m.split('-').map(Number); for (let d = 1; d <= new Date(y, mm, 0).getDate(); d++) { const iso = `${m}-${String(d).padStart(2, '0')}`, x = diaEscala(iso, ctx); if (x.alerta) alertas.push(`${dataBR(iso).slice(0, 5)} ${x.alerta}`); } }
  const cf = E.conflitosFerias(ctx.sabados, ctx.pessoas, `${mk}-01`).filter((c) => meses.includes(c.sab.slice(0, 7)));
  const corpo = `<p><a href="#/escala/${mk}" class="btn link">‹ Escala</a></p>
  <div class="navdata"><a class="btn ic" href="#/calendario/${somaMes(mk, -1)}">‹</a><b>${nomeMes(mk).split(' ')[0]} e ${nomeMes(meses[1])}</b><a class="btn ic" href="#/calendario/${somaMes(mk, 1)}">›</a></div>
  <div class="cal-leg">${ctx.pessoas.map((p) => `<span><span class="cal-p" style="background:${cor[p.id]}">${esc(ini(p).slice(0, 3))}</span> ${esc(ini(p))} <small>${p.atende ? 'atend.' : 'lav.'}</small></span>`).join('')}<span><span class="cal-p fer">🏖</span> férias</span><span>★ trabalha na folga (alguém de férias: mínimo de 3)</span></div>
  ${cf.length ? `<section class="card alerta-card">🏖 Sábado marcado para quem está de férias: ${cf.map((c) => `${dataBR(c.sab).slice(0, 5)} ${esc(ini(ctx.pessoas.find((p) => p.id === c.id)))}`).join(' · ')}${S.leitura ? '' : ' <button class="btn" data-act="escFerias">Ajustar</button>'}</section>` : ''}
  ${alertas.length ? `<section class="card alerta-card">⚠ Dias descobertos: ${alertas.join(' · ')}</section>` : ''}
  ${painelFerias}
  ${S.calFer ? '' : `<section class="card cal-det" id="calDet">${det}</section>`}
  ${meses.map(mesHTML).join('')}
  <p><button class="btn" data-act="enviarPdf" disabled>📲 Enviar PDF do calendário</button></p>
  <p class="mini">Toque num dia para escolher se abrimos, se não abrimos ou se é horário de sábado / feriado (e quem trabalha). Calculado pela escala: horários da ficha de cada um, sábados marcados (com a folga na mesma semana), férias e quem cobre, e os dias em que não abrimos.</p>`;
  $app.innerHTML = moldura(corpo, 'Calendário da escala');
  S.pdfPronto = null; S.pdfTexto = `Escala de ${nomeMes(mk)} e ${nomeMes(meses[1])} · Anita Parking.`;
  pdfCalendario(meses, ctx, cor).then((bytes) => { S.pdfPronto = new File([bytes], `Escala ${nomeMes(mk)} e ${nomeMes(meses[1])}.pdf`, { type: 'application/pdf' }); const b = document.querySelector('[data-act=enviarPdf]'); if (b) b.disabled = false; }).catch((e) => console.error(e));
}
async function pdfCalendario(meses, ctx, cor) {
  const { PdfMini, jpegDe } = await PDFM();
  const d = new PdfMini({ paisagem: true }), M = 28, L = d.W - 2 * M, AZ = '#0a2540';
  let logo = null; try { logo = await jpegDe('icons/logo.png', 200); } catch (e) { /* sem logo */ }
  meses.forEach((m, mi) => {
    if (mi) d.novaPagina();
    if (logo) d.imagem(logo, M, 18, 34, 34);
    d.texto(M + 42, 34, 'ANITA PARKING · Escala', { tam: 10, negrito: true, cor: AZ });
    d.texto(M + L, 38, nomeMes(m), { tam: 18, negrito: true, cor: AZ, alinha: 'dir' });
    // legenda
    let lx = M + 42; ctx.pessoas.forEach((p) => { d.retangulo(lx, 42, 9, 9, { preenche: cor[p.id] }); const t = `${p.nome.split(' ')[0]} (${p.atende ? 'atend.' : 'lav.'})`; d.texto(lx + 12, 50, t, { tam: 7.5 }); lx += 18 + d.largura(t, 7.5); });
    const [y, mm] = m.split('-').map(Number), n = new Date(y, mm, 0).getDate(), pri = new Date(y, mm - 1, 1).getDay();
    const semanas = Math.ceil((pri + n) / 7), top = 66, cw = L / 7, ch = (d.H - top - 22) / semanas;
    ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].forEach((x, i) => { d.retangulo(M + i * cw, top - 14, cw, 14, { preenche: AZ }); d.texto(M + i * cw + cw / 2, top - 4, x, { tam: 8, negrito: true, cor: '#ffffff', alinha: 'centro' }); });
    for (let dd = 1; dd <= n; dd++) {
      const pos = pri + dd - 1, cx = M + (pos % 7) * cw, cy = top + Math.floor(pos / 7) * ch;
      const iso = `${m}-${String(dd).padStart(2, '0')}`, x = diaEscala(iso, ctx);
      d.retangulo(cx, cy, cw, ch, { borda: x.alerta ? '#d33333' : '#c9d1da', preenche: x.tipo === 'domingo' || x.tipo === 'fechado' ? '#eef0f3' : (pos % 7 === 6 ? '#fff8e6' : '#ffffff'), espessura: x.alerta ? 1.4 : 0.6 });
      d.texto(cx + 4, cy + 11, String(dd), { tam: 9, negrito: true, cor: '#333333' });
      if (x.tipo === 'fechado') { d.texto(cx + cw / 2, cy + ch / 2 + 3, 'Não abrimos', { tam: 8, cor: '#777777', alinha: 'centro' }); continue; }
      if (x.tipo !== 'aberto') continue;
      let ly = cy + 22; const lh = Math.min(10, (ch - 24) / Math.max(1, x.trab.length + (x.ferias.length ? 1 : 0)));
      for (const t of x.trab) { d.retangulo(cx + 4, ly - 6.5, 6, 6, { preenche: cor[t.p.id] }); d.texto(cx + 12, ly, d.caber(`${t.p.nome.split(' ')[0]} ${E.mh(t.t.e)}–${E.mh(t.t.s)}${t.motivo === 'folga trabalhada' ? ' *folga trab.' : ''}`, cw - 16, 6.8), { tam: 6.8, negrito: t.motivo === 'folga trabalhada' }); ly += lh; }
      if (x.ferias.length) d.texto(cx + 4, ly, d.caber('Férias: ' + x.ferias.map((p) => p.nome.split(' ')[0]).join(', '), cw - 8, 6.3), { tam: 6.3, cor: '#a16207' });
      if (x.alerta) d.texto(cx + cw - 4, cy + 11, x.alerta, { tam: 6.3, negrito: true, cor: '#d33333', alinha: 'dir' });
    }
    d.texto(M, d.H - 10, 'Calculado pela escala do app: horários da ficha, sábados marcados (folga na mesma semana), férias e coberturas.', { tam: 6.8, cor: '#666666' });
  });
  return d.gerar();
}
async function telaEscala(mk) {
  const ctx = ctxEscala(), pessoas = ctx.pessoas, ano = Number(mk.slice(0, 4));
  const sabMes = E.sabadosDoAno(ano).filter((s) => s.startsWith(mk));
  const segundas = []; { let d = E.segundaDe(`${mk}-01`); while (d.slice(0, 7) <= mk) { segundas.push(d); d = E.addDias(d, 7); } }
  if (!S.semEsc || !segundas.includes(S.semEsc)) S.semEsc = segundas.find((d) => d.slice(0, 7) === mk) || segundas[0];
  const contAno = {}; for (const [sab, ids] of Object.entries(ctx.sabados)) if (sab.startsWith(String(ano))) for (const id of ids) contAno[id] = (contAno[id] || 0) + 1;
  const problemas = (iso) => {
    const f = E.cobertura(iso, ctx), out = [...E.buracos(f, (x) => !x.tot).map((b) => `ninguém ${E.mh(b.ini)}–${E.mh(b.fim)}`), ...E.buracos(f, (x) => x.tot && !x.at).map((b) => `sem caixa ${E.mh(b.ini)}–${E.mh(b.fim)}`)];
    for (const p of pessoas) { const iv = E.intervalo(p, iso, ctx); if (!iv) continue; if (!iv.alguem) out.push(`${p.nome.split(' ')[0]} não tem com quem revezar o intervalo de ${iv.a} min`); else if (!iv.caixa) out.push(`no intervalo de ${p.nome.split(' ')[0]} (${iv.a} min) o caixa fica com um lavador`); }
    return out;
  };
  const sabados = sabMes.map((sab) => {
    if (ctx.fechados[sab]) return `<div class="esc-sab fechado"><b>${sab.slice(8)}/${sab.slice(5, 7)}</b><span class="esc-chips"><button class="chip off" data-act="escFechado" data-dia="${sab}">🚫 Não abrimos</button></span><small>Toque para voltar a abrir neste sábado.</small></div>`;
    const pr = problemas(sab), folgas = pessoas.filter((p) => E.trabalhaSabado(p.id, sab, ctx.sabados)).map((p) => { const df = E.diaDaFolga(sab, p, ctx), r = E.diaDe(p, df, ctx), dd = `${E.DIAS[p.folgaApos - 1][1].toLowerCase()} ${df.slice(8)}/${df.slice(5, 7)}`; return r.motivo === 'folga trabalhada' ? `${p.nome.split(' ')[0]} trabalha na folga de ${dd} ★ (alguém de férias; vai para o banco)` : `${p.nome.split(' ')[0]} folga ${dd}`; });
    return `<div class="esc-sab"><b>${sab.slice(8)}/${sab.slice(5, 7)}</b><span class="esc-chips">${pessoas.map((p) => `<button class="chip ${E.trabalhaSabado(p.id, sab, ctx.sabados) ? 'on' : ''} ${E.feriasEm(p, sab) ? 'ferias' : ''}" data-act="escSab" data-sab="${sab}" data-id="${p.id}">${E.feriasEm(p, sab) ? '🏖 ' : ''}${esc(p.nome.split(' ')[0])}</button>`).join('')}<button class="chip" data-act="escFechado" data-dia="${sab}">Não abrimos</button></span>${folgas.length ? `<small>${esc(folgas.join(' · '))}</small>` : ''}${pr.length ? `<small class="neg">⚠ ${pr.join(' · ')}</small>` : ''}</div>`;
  }).join('');
  const semanaPr = []; for (let d = 1; d <= 6; d++) { const iso = E.addDias(S.semEsc, d - 1); for (const x of problemas(iso)) semanaPr.push(`${E.DIAS[d - 1][1]}: ${x}`); }
  const proxSeg = E.addDias(S.semEsc, 7);
  const horas = pessoas.map((p) => {
    const a = E.conferirSemana(p, S.semEsc, ctx), b = E.conferirSemana(p, proxSeg, ctx), media = Math.round((a.total + b.total) / 2);
    return `<tr><td>${esc(p.nome)}${a.avisos.length ? `<small class="neg">⚠ ${esc(a.avisos.join(' · '))}</small>` : ''}</td><td class="r ${a.total > a.limite ? 'alerta' : ''}">${E.fmtH(a.total)}<small>${a.dias} dias</small></td><td class="r">${E.fmtH(b.total)}</td><td class="r ${media > a.limite ? 'neg' : ''}">${E.fmtH(media)}</td></tr>`;
  }).join('');
  const fn = (d) => (ctx.funcionamento[d] || E.FUNC_PADRAO[d]);
  const corpo = `
  <p><a href="#/equipe" class="btn link">‹ Equipe</a></p>
  <div class="navdata"><a class="btn ic" href="#/escala/${somaMes(mk, -1)}">‹</a><b>Escala de ${nomeMes(mk)}</b><a class="btn ic" href="#/escala/${somaMes(mk, 1)}">›</a></div>
  ${(() => { const cf = E.conflitosFerias(ctx.sabados, pessoas, hojeISO()); const nm = (id) => ((pessoas.find((x) => x.id === id) || {}).nome || '?').split(' ')[0];
    return cf.length ? `<section class="card alerta-card"><b>🏖 ${cf.length} sábado(s) com alguém de férias:</b> ${cf.slice(0, 6).map((c) => `${dataBR(c.sab).slice(0, 5)} ${esc(nm(c.id))}`).join(' · ')}${cf.length > 6 ? '…' : ''}${S.leitura ? '' : '<br><button class="btn" data-act="escFerias">Ajustar sábados às férias</button>'}</section>` : ''; })()}
  <p><a class="btn" href="#/calendario/${mk}">📅 Calendário visual de ${nomeMes(mk).split(' ')[0]} e ${nomeMes(somaMes(mk, 1)).split(' ')[0]}</a></p>
  <section class="card"><h3>Sábados do mês <small>toque no nome para marcar quem trabalha</small></h3>
    ${sabados || '<p class="mini">Sem sábados.</p>'}
    <p class="mini">Sábados no ano: ${pessoas.map((p) => `${esc(p.nome.split(' ')[0])} ${contAno[p.id] || 0}`).join(' · ')}. Quem trabalha no sábado folga ${ctx.folgaRegra === 'seguinte' ? 'na semana seguinte' : 'na mesma semana'}, no dia escolhido na ficha.</p>
  </section>
  <section class="card"><h3>Folgas do mês <small>registradas automaticamente pelo sábado trabalhado (${ctx.folgaRegra === 'seguinte' ? 'na semana seguinte' : 'na mesma semana'})</small></h3>
    ${(() => {
      const [yy, mm] = mk.split('-').map(Number), ult = new Date(yy, mm, 0).getDate(), linhas = [];
      for (let d = 1; d <= ult; d++) {
        const iso = `${mk}-${C.pad(d)}`; if (ctx.fechados[iso]) continue;
        const quem = pessoas.filter((p) => E.folgaAposSabado(p, iso, ctx));
        if (!quem.length) continue;
        const nm = (p) => p.nome.split(' ')[0], nmId = (id) => nm(pessoas.find((x) => x.id === id) || { nome: '?' });
        // com alguém de férias a folga é trabalhada (mínimo de 3): aparece como "trabalha na folga", não como folga
        const rs = quem.map((p) => ({ p, r: E.diaDe(p, iso, ctx) })), folgam = rs.filter((x) => !x.r.t), trabalham = rs.filter((x) => x.r.t);
        const cobre = pessoas.filter((p) => !quem.includes(p) && ['cobertura', 'cobre férias'].includes(E.diaDe(p, iso, ctx).motivo)).map(nm);
        const sab = E.sabadoDaFolga(iso, ctx);
        linhas.push(`<tr><td>${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(iso + 'T12:00').getDay()]} ${iso.slice(8)}/${iso.slice(5, 7)}</td>
          <td>${folgam.length ? `<b>${esc(folgam.map((x) => nm(x.p)).join(', '))}</b>` : '<span class="mini">ninguém folga</span>'}<small>sábado ${sab.slice(8)}/${sab.slice(5, 7)}</small>${trabalham.map((x) => `<small class="alerta">★ ${esc(nm(x.p))} trabalha na folga (férias de ${esc(nmId(x.r.de))}; vai para o banco)</small>`).join('')}</td>
          <td>${folgam.length ? (cobre.length ? esc(cobre.join(', ')) : '<span class="neg">ninguém</span>') : '—'}</td></tr>`);
      }
      return linhas.length ? `<div class="rola"><table class="tab"><thead><tr><th>Dia</th><th>Folga</th><th>Cobre</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>` : `<p class="mini">${mk < ctx.desde.slice(0, 7) ? `As folgas pelo sábado começam junto com a escala, em ${dataBR(ctx.desde)}.` : 'Nenhuma folga de sábado neste mês (marque quem trabalha nos sábados).'}</p>`;
    })()}
  </section>
  <section class="card"><h3>Semana</h3>
    <div class="seg">${segundas.map((d) => `<button class="${d === S.semEsc ? 'on' : ''}" data-act="escSemana" data-d="${d}">${d.slice(8)}/${d.slice(5, 7)}</button>`).join('')}</div>
    ${svgSemana(S.semEsc, ctx)}
    <div class="esc-chips"><small>Não abrimos (feriado):</small>${E.DIAS.slice(0, 5).map(([d, n]) => { const iso = E.addDias(S.semEsc, d - 1); return `<button class="chip ${ctx.fechados[iso] ? 'on' : ''}" data-act="escFechado" data-dia="${iso}">${n} ${iso.slice(8)}/${iso.slice(5, 7)}</button>`; }).join('')}</div>
    ${semanaPr.length ? `<p class="mini neg">⚠ ${semanaPr.join(' · ')}</p>` : '<p class="mini pos">✓ Funcionamento coberto, com alguém no caixa o tempo todo.</p>'}
    <div class="rola"><table class="tab"><thead><tr><th>Horas</th><th class="r">Esta semana</th><th class="r">Próxima</th><th class="r">Média</th></tr></thead><tbody>${horas}</tbody></table></div>
    <p class="mini">As barras vão da entrada à saída: o intervalo é revezado entre eles no dia, e o app só avisa quando alguém não tem com quem revezar. A semana com sábado passa de 44h e a seguinte (com a folga) fica abaixo: o que vale é a média, compensada por acordo escrito (CCT cl. 27ª). Contorno preto na barra = horário de cobertura de folga.</p>
  </section>
  <section class="card"><h3>Horário de funcionamento</h3>
    <div class="rola"><table class="tab"><thead><tr><th></th><th>Abre</th><th>Fecha</th></tr></thead><tbody>
    ${E.DIAS.map(([d, n]) => `<tr><td>${n}</td><td><input type="time" class="hora-in" data-esc-fn="${d}" data-i="0" value="${fn(d)[0]}"></td><td><input type="time" class="hora-in" data-esc-fn="${d}" data-i="1" value="${fn(d)[1]}"></td></tr>`).join('')}
    </tbody></table></div>
    <p class="mini">A escala vale a partir de <input type="date" data-esc-desde="1" value="${ctx.desde}" class="hora-in" style="width:8.5rem">; antes disso não há rodízio nem folga de sábado.</p>
    <h4>Lei do fim da 6x1 (EC 141/2026)</h4>
    <div class="grade-folha">
      <label>Jornada de 42h a partir de<input type="date" data-esc-lei="lei42" value="${ctx.lei42 || E.LEI42_PADRAO}"></label>
      <label>Jornada de 40h a partir de<input type="date" data-esc-lei="lei40" value="${ctx.lei40 || E.LEI40_PADRAO}"></label>
      <label>Folga de quem trabalha no sábado<select data-esc-lei="folgaRegra"><option value="mesma" ${ctx.folgaRegra !== 'seguinte' ? 'selected' : ''}>na mesma semana (padrão da lei)</option><option value="seguinte" ${ctx.folgaRegra === 'seguinte' ? 'selected' : ''}>na semana seguinte (só com acordo coletivo)</option></select></label>
    </div>
    <button class="btn link" data-act="escAjustar42">Ajustar os horários do cadastro para 42h (8h24 por dia, de seg a sex)</button>
    <p class="mini">A lei exige 2 folgas por semana; compensar a folga na semana seguinte só é permitido com acordo ou convenção coletiva, dentro do mesmo mês.</p>
  </section>
  <section class="card"><h3>Rodízio dos sábados de ${ano}</h3>
    <p class="mini">Gera os sábados do ano inteiro, em ordem, a partir da data de início, pulando os sábados em que não abrimos. Depois é só ajustar mês a mês.</p>
    <div class="esc-chips">${pessoas.map((p) => `<label class="chk"><input type="checkbox" class="esc-rod" value="${p.id}" checked> ${esc(p.nome.split(' ')[0])}</label>`).join('')}</div>
    <label>Pessoas por sábado<input id="esc-por" inputmode="numeric" value="2" style="width:4rem"></label>
    <button class="btn" data-act="escGerar" data-ano="${ano}">Gerar / reorganizar sábados de ${ano}</button>
    <p class="mini">Monta os sábados do ano inteiro (daqui para a frente) e, com eles, as folgas da semana. Pula quem estiver de férias, equilibra o número de sábados de cada um e procura ter um atendente e um lavador por sábado. Quando você lança férias novas, os sábados afetados se reorganizam sozinhos.</p>
  </section>
  <section class="card"><h3>Horários de cada um</h3>
    <p class="mini">Os horários vêm do cadastro de cada funcionário, dia a dia (Equipe → ficha): entrada, saída e intervalo de segunda a sábado, o dia da folga depois do sábado trabalhado e o horário de quando cobre a folga de um colega.</p>
    ${pessoas.map((p) => { const f = S.funcs.find((x) => x.id === p.id); const r = resumoHorario(f); return `<p><b>${esc(p.nome)}</b> <small>${p.funcao}</small><br><small>${r ? esc(r) : '<span class="neg">sem horário no cadastro</span>'} · folga após sábado: ${E.DIAS[p.folgaApos - 1][1].toLowerCase()}${p.cobertura && p.cobertura.e ? ` · cobertura ${esc(p.cobertura.e)}–${esc(p.cobertura.s)}` : ''}</small></p>`; }).join('')}
    <a class="btn link" href="#/equipe">Editar na ficha (Equipe)</a>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Escala');
  S.ctxEscala = mk;
}

function blocosComunicados(coms, ondeNovos) {
  let lidos = new Set(); try { lidos = new Set(JSON.parse(localStorage.getItem('anita.comLidos') || '[]')); } catch (e) { /* sem armazenamento */ }
  const naoLidos = coms.filter((c) => !lidos.has(c.id)).length;
  const quando = (c) => c.publicadoEm || c.criado, limiteNovo = new Date(Date.now() - 3 * 864e5).toISOString();
  const recentes = coms.filter((c) => quando(c) >= limiteNovo), antigos = coms.filter((c) => quando(c) < limiteNovo);
  const linhaCom = (c) => `<button class="com-linha ${lidos.has(c.id) ? '' : 'novo'}" data-act="comAbrirFunc" data-id="${c.id}" data-partes="${c.partes}" data-arq="${esc(c.nomeArq || '')}"><span><b>${esc(c.titulo)}</b>${c.descricao ? `<small>${esc(c.descricao)}</small>` : ''}<small>${new Date(quando(c)).toLocaleDateString('pt-BR')}${lidos.has(c.id) ? '' : ' · <em>novo</em>'}</small></span><i>📄</i></button>`;
  const blocoComsNovos = recentes.length ? `<section class="card com-func com-destaque" id="comunicados-novos"><h3>📢 Comunicado${recentes.length > 1 ? 's' : ''} novo${recentes.length > 1 ? 's' : ''}</h3>${recentes.map(linhaCom).join('')}</section>` : '';
  const blocoComs = `<section class="card com-func" id="comunicados"><h3>📢 Comunicados</h3>${antigos.length ? antigos.map(linhaCom).join('') : `<p class="mini">${recentes.length ? `Os comunicados novos estão lá em cima, ${ondeNovos}.` : 'Nenhum comunicado no momento.'}</p>`}</section>`;
  return { naoLidos, blocoComsNovos, blocoComs };
}
// ---------- NOTAS FISCAIS ----------
// nfs/{id}: pedido do funcionário → terceirizada emite e anexa o PDF → funcionário envia ao cliente
// arquivos em nfsArq/{id}_anexo_{i} (cartão CNPJ etc.) e nfsArq/{id}_nf_{i} (PDF da nota)
const NF_ST = {
  pendente: ['⏳', 'Aguardando emissão', 'st-pend'],
  emitida: ['📄', 'Pronta para enviar ao cliente', 'st-emit'],
  enviada: ['✅', 'Enviada ao cliente', 'st-env'],
  cancelada: ['✖️', 'Cancelada', 'st-canc'],
};
const juntarPorId = (...listas) => { const m = new Map(); for (const l of listas) for (const d of l || []) m.set(d.id, d); return [...m.values()]; };
const diasAtras = (n) => new Date(Date.now() - n * 864e5);
const msDe = (x) => (typeof x === 'number' ? x : x && x.toMillis ? x.toMillis() : x && x.seconds ? x.seconds * 1000 : 0);
const horaBR = (x) => { const ms = msDe(x); return ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : ''; };
const waNum = (t) => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 10 || d.length === 11) d = '55' + d; return d; };
const waLink = (num, txt) => `https://wa.me/${waNum(num)}?text=${encodeURIComponent(txt)}`;
const lerB64 = (arq) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = erro; r.readAsDataURL(arq); });
async function gravarPartes(col, pref, arq) {
  const b64 = await lerB64(arq), n = Math.ceil(b64.length / PARTE_COM);
  for (let i = 0; i < n; i++) await S.store.set(col, `${pref}_${i}`, { dados: b64.slice(i * PARTE_COM, (i + 1) * PARTE_COM) });
  return { nome: arq.name, tipo: arq.type || 'application/octet-stream', tamanho: arq.size, partes: n };
}
async function lerArquivo(col, pref, info) {
  let b64 = '';
  for (let i = 0; i < info.partes; i++) { const p = await S.store.get(col, `${pref}_${i}`); if (!p) throw new Error('arquivo incompleto'); b64 += p.dados; }
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], info.nome || 'arquivo', { type: info.tipo || 'application/octet-stream' });
}
function mostrarArquivo(file, janela) {
  const url = URL.createObjectURL(file);
  if (janela) janela.location.href = url;
  else { const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); }
}
async function abrirArqNF(id, qual, btn) {
  const n = (S.nfCache || []).find((x) => x.id === id), info = n && (qual === 'nf' ? n.nf : n.anexo);
  if (!info) return toast('Arquivo não encontrado', true);
  const janela = window.open('', '_blank'), txt = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'Abrindo…'; }
  try { mostrarArquivo(S.nfArqs[id + qual] || await lerArquivo('nfsArq', `${id}_${qual}`, info), janela); }
  catch (e) { if (janela) janela.close(); toast('Não consegui abrir: ' + e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = txt; } }
}
const nfTitulo = (n) => `${esc(n.cliente || '?')}${n.placa ? ' · ' + esc(n.placa) : ''}`;
const nfOrdem = (a, b) => msDe(b.criado) - msDe(a.criado);
function nfDetalhe(n) {
  const st = NF_ST[n.status] || NF_ST.pendente;
  const lin = (r, v) => (v ? `<div><dt>${r}</dt><dd>${v}</dd></div>` : '');
  return `<dl class="nf-dl">
    ${lin('Data da NF', n.data ? dataBR(n.data) : '')}${lin('Cliente', esc(n.cliente))}${lin('Endereço', esc(n.endereco))}${lin('CPF/CNPJ', esc(n.doc))}
    ${lin('Carro', esc([n.modelo, n.placa].filter(Boolean).join(' · ')))}${lin('Serviço', esc(n.servico))}${lin('Valor', `<b>${brl(n.valor)}</b>`)}
    ${lin('WhatsApp do cliente', esc(n.clienteWhats))}${lin('Observação', esc(n.obs))}
  </dl>
  ${n.anexo ? `<button class="btn link mini" data-act="nfArq" data-id="${n.id}" data-qual="anexo">📎 ${esc(n.anexo.nome)}</button>` : ''}
  ${n.nf ? `<button class="btn link mini" data-act="nfArq" data-id="${n.id}" data-qual="nf">📄 PDF da nota${n.nf.numero ? ' nº ' + esc(n.nf.numero) : ''}</button>` : ''}
  <ul class="nf-hist">
    <li>Solicitada por <b>${esc(n.solicitanteNome || '?')}</b> em ${horaBR(n.criado)}</li>
    ${n.nf ? `<li>Emitida${n.nf.numero ? ` (nº ${esc(n.nf.numero)})` : ''} em ${horaBR(n.nf.em)}</li>` : ''}
    ${n.enviada ? `<li>Enviada ao cliente por <b>${esc(n.enviada.nome || '?')}</b> em ${horaBR(n.enviada.em)}</li>` : ''}
    ${n.status === 'cancelada' ? '<li>Cancelada</li>' : ''}
  </ul><span class="nf-st ${st[2]}">${st[0]} ${st[1]}</span>`;
}
// avisos com o app aberto (notificação do aparelho + número no ícone)
async function avisarAparelho(titulo, corpo) {
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { /* sem vibração */ }
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(titulo, { body: corpo, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'anita-nf', renotify: true });
    else new Notification(titulo, { body: corpo });
  } catch (e) { /* sem notificação */ }
}
function marcarIcone(n) { try { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()); } catch (e) { /* sem selo */ } }
// verifica a cada minuto (e ao voltar para o app) se há novidade: novos = ids que contam
function vigiarNF(chave, filtro, aoMudar, titulo, corpo) {
  if (S.nfVigia) return;
  const ver = async () => {
    if (document.visibilityState === 'hidden' && !('Notification' in window && Notification.permission === 'granted')) return;
    let lista; try { lista = await S.store.consulta('nfs', [['status', '==', S.nfVigiaStatus || 'pendente']]); } catch (e) { return; }
    const ids = lista.filter(filtro).map((n) => n.id);
    let vistos; try { vistos = new Set(JSON.parse(localStorage.getItem(chave) || '[]')); } catch (e) { vistos = new Set(); }
    const novos = ids.filter((i) => !vistos.has(i));
    marcarIcone(ids.length);
    if (novos.length) { localStorage.setItem(chave, JSON.stringify(ids)); await avisarAparelho(titulo(novos.length), corpo); aoMudar(); }
  };
  S.nfVigia = setInterval(ver, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ver(); });
}
const botaoAvisos = () => ('Notification' in window && Notification.permission !== 'granted' ? '<button class="btn link mini" data-act="nfPermitir">🔔 Ativar avisos neste aparelho</button>' : '');

// --- bloco do funcionário (dentro do app do ponto) ---
const servicosCfg = () => (S.cfg.precos || []).filter((p) => p.nome && Number(p.valor) > 0).map((p) => ({ nome: p.nome, valor: Number(p.valor) })).sort((a, b) => a.valor - b.valor);
// quem está usando: funcionário (app do ponto) ou administração (app geral)
const quemNF = () => (S.modoFunc ? { fid: S.perfil.funcId, nome: (S.perfil.nome || '').split(' ')[0] } : { fid: 'adm', nome: 'Administração' });
const recarregarNF = () => (S.modoFunc ? telaFuncionario() : rotear());
function formNFHTML(servs) {
  return `<details class="nf-nova" ${S.nfFormAberto ? 'open' : ''}><summary class="btn">＋ Solicitar nota fiscal</summary>
      <form id="fNF" class="nf-form">
        <label>Data da NF<input type="date" name="data" value="${hojeISO()}" required></label>
        <label>Cliente<input name="cliente" required autocomplete="off"></label>
        <label>Rua / endereço<input name="endereco" autocomplete="off"></label>
        <label>CPF/CNPJ<input name="doc" inputmode="numeric" autocomplete="off"></label>
        <div class="duas-col"><label>Modelo do carro<input name="modelo" autocomplete="off"></label><label>Placa${S.modoFunc ? '' : ' (opcional)'}<input name="placa" ${S.modoFunc ? 'required' : ''} autocapitalize="characters" autocomplete="off" style="text-transform:uppercase"></label></div>
        ${servs.length ? '' : '<p class="mini">A lista de serviços ainda não chegou ao seu app: escreva o serviço em "Outro".</p>'}
        <label>Serviço<select name="servico" required><option value="">escolha…</option>${servs.map((sv) => `<option value="${esc(sv.nome)}" data-valor="${sv.valor}">${esc(sv.nome)}${/^r\$/i.test(sv.nome.trim()) ? '' : ' · ' + brl(sv.valor)}</option>`).join('')}<option value="__outro">Outro (escrever)</option></select></label>
        <label class="nf-outro" hidden>Qual serviço<input name="servicoOutro"></label>
        <label>Valor (R$)<input name="valor" inputmode="decimal" required placeholder="0,00"></label>
        <label>WhatsApp do cliente (opcional)<input name="clienteWhats" inputmode="tel" placeholder="(51) 9…"></label>
        <label>Observação (opcional)<input name="obs"></label>
        <label>Arquivo (opcional: cartão CNPJ, foto…)<input type="file" name="anexo" accept="application/pdf,image/*"></label>
        <button class="btn grande">Enviar pedido</button>
      </form>
    </details>`;
}
function blocoNFFunc(nfs, portal) {
  const servs = (portal && portal.servicos) || [];
  const prontas = nfs.filter((n) => n.status === 'emitida').sort(nfOrdem);
  const limite = Date.now() - 45 * 864e5;
  const outras = nfs.filter((n) => n.status !== 'emitida' && (n.status === 'pendente' || msDe(n.criado) >= limite)).sort(nfOrdem);
  const pronta = (n) => `<div class="nf-card pronta"><div class="nf-cab"><b>${nfTitulo(n)}</b><span>${brl(n.valor)}</span></div>
    <small>${esc(n.servico || '')}${n.nf && n.nf.numero ? ` · NF nº ${esc(n.nf.numero)}` : ''} · pedida por ${esc(n.solicitanteNome || '?')}</small>
    <div class="linha"><button class="btn" data-act="nfEnviar" data-id="${n.id}" disabled>📲 Enviar ao cliente</button><button class="btn link mini" data-act="nfArq" data-id="${n.id}" data-qual="nf">ver PDF</button><button class="btn link mini" data-act="nfJaEnviei" data-id="${n.id}">já enviei</button></div></div>`;
  const item = (n) => `<details class="nf-card"><summary><span><b>${nfTitulo(n)}</b><small>${(NF_ST[n.status] || NF_ST.pendente)[0]} ${(NF_ST[n.status] || NF_ST.pendente)[1]}${n.status === 'enviada' && n.enviada ? ` por ${esc(n.enviada.nome || '')}` : ''}</small></span><span>${brl(n.valor)}</span></summary>${nfDetalhe(n)}</details>`;
  return `<section class="card nf-func" id="notas">
    <h3>🧾 Notas fiscais</h3>
    ${prontas.length ? `<div class="nf-prontas"><p class="nf-alerta">${prontas.length === 1 ? '1 nota pronta' : prontas.length + ' notas prontas'} para enviar ao cliente</p>${prontas.map(pronta).join('')}</div>` : ''}
    ${formNFHTML(servs)}
    ${S.nfAviso ? S.nfAviso : ''}
    ${outras.length ? `<h4>Pedidos recentes</h4>${outras.map(item).join('')}` : (prontas.length ? '' : '<p class="mini">Nenhum pedido de nota fiscal ainda.</p>')}
    ${botaoAvisos()}
  </section>`;
}
function ligarNFFunc(nfs, portal) {
  ligarFormNF({ ...quemNF(), fone: (portal && portal.telefone) || '' }, portal && portal.nfWhats);
  prepararProntas(nfs);
}
function ligarFormNF(quem, nfWhats) {
  const fm = document.getElementById('fNF'); if (!fm) return;
  const sel = fm.servico, outro = fm.querySelector('.nf-outro');
  document.querySelector('.nf-nova').ontoggle = (ev) => { S.nfFormAberto = ev.target.open; };
  sel.onchange = () => { const o = sel.selectedOptions[0]; outro.hidden = sel.value !== '__outro'; if (o && o.dataset.valor) fm.valor.value = Number(o.dataset.valor).toFixed(2).replace('.', ','); };
  fm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fm), valor = Number(String(fd.get('valor')).replace(/\./g, '').replace(',', '.'));
    const servico = sel.value === '__outro' ? String(fd.get('servicoOutro') || '').trim() : sel.value;
    if (!servico) return toast('Escolha o serviço', true);
    if (!(valor > 0)) return toast('Confira o valor', true);
    const arq = fm.anexo.files[0];
    if (arq && arq.size > 8e6) return toast('Arquivo grande demais (máx. 8 MB)', true);
    const btn = fm.querySelector('button.grande'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const id = 'nf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const anexo = arq ? await gravarPartes('nfsArq', `${id}_anexo`, arq) : null;
      const d = {
        data: fd.get('data'), cliente: String(fd.get('cliente')).trim(), endereco: String(fd.get('endereco') || '').trim(), doc: String(fd.get('doc') || '').trim(),
        modelo: String(fd.get('modelo') || '').trim(), placa: String(fd.get('placa')).trim().toUpperCase(), servico, valor: C.r2(valor),
        clienteWhats: String(fd.get('clienteWhats') || '').trim(), obs: String(fd.get('obs') || '').trim(),
        solicitante: quem.fid, solicitanteNome: quem.nome, solicitanteFone: quem.fone || '', status: 'pendente',
      };
      if (anexo) d.anexo = anexo;
      await S.store.setHora('nfs', id, d, ['criado']);
      if (S.nfPrefill && S.nfPrefill.fechId && !S.modoFunc) {
        const fechs = await fechamentosSulgas(), f = fechs.find((x) => x.id === S.nfPrefill.fechId);
        if (f) { f.nfId = id; await salvarFechamentosSulgas(); }
        S.cfg.nfSulgas = { cliente: d.cliente, endereco: d.endereco, doc: d.doc }; salvarCfg().catch(() => {});
        S.nfPrefill = null;
      }
      const txt = `Olá! Nova solicitação de nota fiscal no app do Anita: ${d.cliente} · ${d.placa} · ${d.servico} · ${brl(d.valor)}.`;
      S.nfFormAberto = false;
      S.nfAviso = `<div class="nf-ok"><b>✅ Pedido enviado.</b> A responsável pelas notas recebe o aviso no app dela.${nfWhats ? ` <a class="btn link mini" href="${waLink(nfWhats, txt)}" target="_blank" rel="noopener">Avisar também pelo WhatsApp</a>` : ''}</div>`;
      await recarregarNF();
      S.nfAviso = '';
      const alvo = document.getElementById('notas'); if (alvo) alvo.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { btn.disabled = false; btn.textContent = 'Enviar pedido'; toast(ehPermissao(e) ? 'Seu acesso às notas fiscais ainda não foi liberado. Avise o Alexandre.' : 'Não consegui enviar: ' + e.message, true); }
  };
}
// já baixa os PDFs das notas prontas: o compartilhamento precisa acontecer logo após o toque
function prepararProntas(nfs) {
  for (const n of nfs.filter((x) => x.status === 'emitida' && x.nf)) {
    const b = document.querySelector(`[data-act=nfEnviar][data-id="${n.id}"]`);
    const pronto = () => { if (b) b.disabled = false; };
    if (S.nfArqs[n.id + 'nf']) { pronto(); continue; }
    lerArquivo('nfsArq', `${n.id}_nf`, n.nf).then((f) => { S.nfArqs[n.id + 'nf'] = f; pronto(); }).catch(() => { if (b) b.textContent = 'PDF indisponível'; });
  }
}
async function nfMarcarEnviada(id) {
  await S.store.setHora('nfs', id, { status: 'enviada', enviada: quemNF() }, ['enviada.em'], true);
  toast('Nota marcada como enviada ao cliente');
}
async function nfEnviarCliente(id) {
  const n = (S.nfCache || []).find((x) => x.id === id), f = S.nfArqs[id + 'nf'];
  if (!n || !f) return toast('O PDF ainda está carregando, tente de novo em instantes', true);
  const txt = `Olá${n.cliente ? ', ' + n.cliente.split(' ')[0] : ''}! Segue a nota fiscal do serviço ${n.servico || ''} (${n.placa || ''}) no Anita Parking. Obrigado pela preferência!`;
  let foi = false;
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], text: txt }); foi = true; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!foi) { mostrarArquivo(f); window.open(waLink(n.clienteWhats, txt), '_blank'); }
  setTimeout(async () => {
    if (!confirm('A nota foi enviada ao cliente?')) return;
    try { await nfMarcarEnviada(id); recarregarNF(); } catch (e) { toast('Não consegui marcar: ' + e.message, true); }
  }, 400);
}

// --- perfil "Nota fiscal" (terceirizada) ---
async function iniciarNF(perfilNF) {
  S.modoNF = true; S.nfPerfil = perfilNF;
  if (perfilNF.contas === true) S.cfg = { categorias: [...CATEGORIAS_PADRAO(), ...CATS_FOLHA.filter((c) => !CATEGORIAS_PADRAO().some((x) => x.id === c.id))] }; // não lê a configuração do app
  document.title = 'Notas fiscais · Anita';
  window.addEventListener('hashchange', () => telaNF());
  await telaNF();
  vigiarPedidosNF();
}
function vigiarPedidosNF() {
  const naTela = () => (S.fin ? ['nfs', 'pendentes', 'emitidas'].includes(S.rota) : location.hash.split('/')[1] !== 'contas');
  S.nfVigiaStatus = 'pendente'; vigiarNF('anita.nfVistosNF', (n) => n.status === 'pendente', () => { if (naTela()) telaNF(); }, (k) => (k === 1 ? 'Nova solicitação de nota fiscal' : `${k} novas solicitações de nota fiscal`), 'Abra o app do Anita para emitir.');
}
// topo e abas do perfil "Nota fiscal" quando ele também tem Contas a pagar
const abasNF = (ativa) => S.fin || S.nfPerfil.contas !== true ? '' : `<div class="linha abas-desp">${[['pendentes', 'Notas fiscais'], ['contas', 'Contas a pagar']].map(([k, t]) => `<a class="btn ${k === ativa ? 'sel' : ''}" href="#/${k}">${t}</a>`).join('')}</div>`;
const molduraNF = (corpo) => `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Contas a pagar</b><small>Anita Parking · ${esc(S.nfPerfil.nome || '')}</small></span></div></header><main class="func-app">${abasNF('contas')}${corpo}</main>`;
async function telaNF() {
  if (!S.fin && S.nfPerfil.contas === true && location.hash.split('/')[1] === 'contas') {
    try { await CT.telaContas(); } catch (e) { $app.innerHTML = molduraNF(`<section class="card"><p class="erro">${ehPermissao(e) ? 'As contas a pagar ainda não foram liberadas para você. Avise o Alexandre.' : esc(e.message)}</p></section>`); }
    return;
  }
  let nfs = [], erro = '';
  try { const [ab, rec] = await Promise.all([S.store.consulta('nfs', [['status', '==', 'pendente']]), S.store.consulta('nfs', [['criado', '>=', diasAtras(120)]])]); nfs = juntarPorId(ab, rec); } catch (e) { erro = ehPermissao(e) ? 'Seu acesso ainda não foi liberado. Avise o Alexandre.' : e.message; }
  S.nfCache = nfs;
  const aba = location.hash.split('/')[1] === 'emitidas' ? 'emitidas' : 'pendentes';
  const pend = nfs.filter((n) => n.status === 'pendente').sort((a, b) => msDe(a.criado) - msDe(b.criado));
  const feitas = nfs.filter((n) => n.status === 'emitida' || n.status === 'enviada').sort((a, b) => msDe((b.nf || {}).em) - msDe((a.nf || {}).em)).slice(0, 60);
  try { localStorage.setItem('anita.nfVistosNF', JSON.stringify(pend.map((n) => n.id))); } catch (e) { /* sem armazenamento */ }
  marcarIcone(pend.length);
  document.title = (pend.length ? `(${pend.length}) ` : '') + 'Notas fiscais · Anita';
  let coms = [];
  try { coms = (await S.store.comunicadosPublicados()).map((c) => ({ id: c.id, titulo: c.titulo, descricao: c.descricao || '', criado: c.criado, publicadoEm: c.publicadoEm || c.criado, partes: c.partes, nomeArq: c.nomeArq })).sort((a, b) => (a.publicadoEm < b.publicadoEm ? 1 : -1)); } catch (e) { /* regras ainda não publicadas */ }
  const { naoLidos, blocoComsNovos, blocoComs } = blocosComunicados(coms, 'no topo');
  let avFer = []; try { avFer = await S.store.list('avisosFerias'); } catch (e) { /* regras ainda não publicadas */ }
  S.avFerCache = avFer;
  const cardPend = (n) => `<div class="card nf-emitir"><div class="nf-cab"><b>${nfTitulo(n)}</b><span>${brl(n.valor)}</span></div>
    ${nfDetalhe(n)}
    <form class="fEmitir" data-id="${n.id}">
      <label>PDF da nota fiscal<input type="file" name="pdf" accept="application/pdf,.pdf" required></label>
      <label>Número da NF (opcional)<input name="numero" inputmode="numeric"></label>
      <button class="btn">Enviar nota para a equipe</button>
    </form></div>`;
  const cardFeita = (n) => `<details class="card nf-card"><summary><span><b>${nfTitulo(n)}</b><small>${(NF_ST[n.status])[0]} ${(NF_ST[n.status])[1]} · emitida ${horaBR((n.nf || {}).em)}</small></span><span>${brl(n.valor)}</span></summary>
    ${nfDetalhe(n)}
    ${n.solicitanteFone ? `<a class="btn link mini" target="_blank" rel="noopener" href="${waLink(n.solicitanteFone, `Olá ${n.solicitanteNome || ''}! A nota fiscal de ${n.cliente} (${n.placa}) está pronta no app do Anita para enviar ao cliente.`)}">Avisar ${esc(n.solicitanteNome || 'o funcionário')} pelo WhatsApp</a>` : ''}
    ${n.status === 'emitida' ? `<form class="fEmitir" data-id="${n.id}"><label>Corrigir: enviar outro PDF<input type="file" name="pdf" accept="application/pdf,.pdf" required></label><label>Número da NF<input name="numero" value="${esc((n.nf || {}).numero || '')}"></label><button class="btn link">Substituir PDF</button></form>` : ''}
  </details>`;
  $app.innerHTML = `<header class="topo"><div class="marca"><img src="icons/logo.png" alt=""><span><b>Notas fiscais</b><small>Anita Parking · ${esc(S.nfPerfil.nome || '')}</small></span></div><span class="topo-dir"><a class="com-ic" href="#comunicados" data-act="comIr" title="Comunicados">📢${naoLidos ? `<em>${naoLidos}</em>` : ''}</a><button class="btn link claro" data-act="sairFunc">Sair</button></span></header>
  <main class="func-app">
    ${abasNF('pendentes')}
    ${erro ? `<p class="erro">${esc(erro)}</p>` : ''}
    ${blocoComsNovos}
    ${blocoAvisosFerias(avFer)}
    ${S.nfAviso || ''}
    <div class="abas-nf"><a href="#/pendentes" class="${aba === 'pendentes' ? 'ativo' : ''}">A emitir <em>${pend.length}</em></a><a href="#/emitidas" class="${aba === 'emitidas' ? 'ativo' : ''}">Emitidas</a></div>
    ${aba === 'pendentes' ? (pend.length ? pend.map(cardPend).join('') : '<section class="card"><p>✅ Nenhuma nota para emitir agora.</p></section>') : (feitas.length ? feitas.map(cardFeita).join('') : '<section class="card"><p class="mini">Nenhuma nota emitida ainda.</p></section>')}
    ${blocoComs}
    <section class="card mini">${botaoAvisos()}<p class="mini">Com o app aberto (ou instalado na tela inicial e com os avisos ativados), você recebe um aviso a cada nova solicitação.</p>
      <details class="senha"><summary>Trocar minha senha</summary><form id="fSenha" class="linha"><input type="password" name="senha" minlength="6" required autocomplete="new-password" placeholder="nova senha (6+)"><button class="btn">Trocar</button></form></details></section>
  </main>${S.fin ? navHTML(NAV_FIN, 'nfs') : ''}`;
  S.nfAviso = '';
  ligarEmitir(() => telaNF(), 'nf');
  const fs = document.getElementById('fSenha');
  if (fs) fs.onsubmit = async (ev) => { ev.preventDefault(); try { await S.store.trocarSenha(new FormData(fs).get('senha')); toast('Senha trocada'); fs.reset(); } catch (e) { toast('Não consegui trocar: ' + e.message, true); } };
}
// formulário de envio do PDF da nota (perfil NF e painel do administrador)
function ligarEmitir(depois, quem) {
  document.querySelectorAll('.fEmitir').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const n = S.nfCache.find((x) => x.id === fm.dataset.id), arq = fm.pdf.files[0];
    if (!arq) return toast('Escolha o PDF da nota', true);
    if (arq.size > 8e6) return toast('PDF grande demais (máx. 8 MB)', true);
    const btn = fm.querySelector('button'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const info = await gravarPartes('nfsArq', `${n.id}_nf`, arq);
      const por = quem === 'nf' ? (S.nfPerfil.nome || S.nfPerfil.email || '') : 'Administração';
      await S.store.setHora('nfs', n.id, { status: 'emitida', nf: { ...info, numero: String(new FormData(fm).get('numero') || '').trim(), por } }, ['nf.em'], true);
      delete S.nfArqs[n.id + 'nf'];
      S.nfAviso = `<div class="nf-ok"><b>✅ Nota de ${esc(n.cliente)} enviada.</b> A equipe recebe o aviso no app.${n.solicitanteFone ? ` <a class="btn link mini" target="_blank" rel="noopener" href="${waLink(n.solicitanteFone, `Olá ${n.solicitanteNome || ''}! A nota fiscal de ${n.cliente} (${n.placa}) está pronta no app do Anita para enviar ao cliente.`)}">Avisar ${esc(n.solicitanteNome || '')} pelo WhatsApp</a>` : ''}</div>`;
      depois();
    } catch (e) { btn.disabled = false; btn.textContent = 'Tentar de novo'; toast('Não consegui enviar: ' + e.message, true); }
  });
}

// --- painel do administrador (#/nfs) ---
async function telaNFAdmin(mkSel) {
  const mk = mkSel || mkDe(hojeISO());
  const [nfsMes, nfsAb] = await Promise.all([S.store.consulta('nfs', [['data', '>=', `${mk}-01`], ['data', '<=', `${mk}-31`]]).catch(() => []), S.store.consulta('nfs', [['status', 'in', ['pendente', 'emitida']]]).catch(() => [])]);
  const nfs = juntarPorId(nfsMes, nfsAb);
  S.nfCache = nfs;
  const perfis = await S.store.list('perfisNF').catch(() => []);
  if (!S.acessos) S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  const doMes = nfs.filter((n) => (n.data || '').slice(0, 7) === mk).sort(nfOrdem);
  const pend = nfs.filter((n) => n.status === 'pendente'), prontas = nfs.filter((n) => n.status === 'emitida');
  const validas = doMes.filter((n) => n.status !== 'cancelada');
  const filtro = S.nfFiltro || 'todas';
  const lista = (filtro === 'todas' ? doMes : filtro === 'abertas' ? [...pend, ...prontas].sort(nfOrdem) : doMes.filter((n) => n.status === filtro));
  const tempo = (a, b) => { const m = (msDe(b) - msDe(a)) / 60000; return m > 0 ? (m < 60 ? Math.round(m) + ' min' : m < 1440 ? (m / 60).toFixed(1).replace('.', ',') + ' h' : (m / 1440).toFixed(1).replace('.', ',') + ' dias') : ''; };
  const linha = (n) => { const st = NF_ST[n.status] || NF_ST.pendente; return `<details class="card nf-card ${st[2]}"><summary><span><b>${nfTitulo(n)}</b><small>${n.data ? dataBR(n.data) : ''} · ${esc(n.servico || '')} · pedida por ${esc(n.solicitanteNome || '?')}</small></span><span class="r">${brl(n.valor)}<small>${st[0]} ${st[1]}</small></span></summary>
    ${nfDetalhe(n)}
    ${n.nf ? `<p class="mini">Tempo para emitir: ${tempo(n.criado, n.nf.em) || '—'}${n.enviada ? ` · para enviar ao cliente: ${tempo(n.nf.em, n.enviada.em) || '—'}` : ''}</p>` : ''}
    ${n.status === 'pendente' ? `<form class="fEmitir" data-id="${n.id}"><label>Você mesmo pode anexar o PDF da nota<input type="file" name="pdf" accept="application/pdf,.pdf" required></label><label>Número da NF<input name="numero"></label><button class="btn link">Enviar nota</button></form>` : ''}
    <div class="linha">${n.status !== 'cancelada' && n.status !== 'enviada' ? `<button class="btn link mini" data-act="nfCancelar" data-id="${n.id}">Cancelar pedido</button>` : ''}<button class="btn link mini perigo" data-act="nfExcluir" data-id="${n.id}">Excluir</button></div>
  </details>`; };
  const funcsAc = S.acessos.map((a) => ({ a, f: S.funcs.find((x) => x.id === a.funcId) })).filter((x) => x.f);
  const prontasHTML = prontas.sort(nfOrdem).map((n) => `<div class="nf-card pronta"><div class="nf-cab"><b>${nfTitulo(n)}</b><span>${brl(n.valor)}</span></div>
    <small>${esc(n.servico || '')}${n.nf && n.nf.numero ? ` · NF nº ${esc(n.nf.numero)}` : ''} · pedida por ${esc(n.solicitanteNome || '?')}</small>
    <div class="linha"><button class="btn" data-act="nfEnviar" data-id="${n.id}" disabled>📲 Enviar ao cliente</button><button class="btn link mini" data-act="nfArq" data-id="${n.id}" data-qual="nf">ver PDF</button><button class="btn link mini" data-act="nfJaEnviei" data-id="${n.id}">já enviei</button></div></div>`).join('');
  const nfWhats = (perfis.find((p) => p.whats) || {}).whats || '';
  const corpo = `<a class="btn link" href="#/equipe">‹ Equipe</a>
  <section class="card nf-func" id="notas">${S.leitura ? '' : formNFHTML(servicosCfg())}${S.nfAviso || ''}
    ${prontasHTML ? `<p class="nf-alerta">${prontas.length === 1 ? '1 nota pronta' : prontas.length + ' notas prontas'} para enviar ao cliente</p>${prontasHTML}` : ''}</section>
  <div class="nf-resumo">
    <div class="${pend.length ? 'alerta' : ''}"><b>${pend.length}</b><span>aguardando emissão</span></div>
    <div class="${prontas.length ? 'alerta' : ''}"><b>${prontas.length}</b><span>prontas, falta enviar ao cliente</span></div>
    <div><b>${validas.filter((n) => n.status === 'enviada').length}</b><span>enviadas em ${nomeMes(mk).split(' ')[0]}</span></div>
    <div><b>${brl(validas.reduce((a, n) => a + (Number(n.valor) || 0), 0))}</b><span>${validas.length} nota${validas.length === 1 ? '' : 's'} pedida${validas.length === 1 ? '' : 's'} em ${nomeMes(mk).split(' ')[0]}</span></div>
  </div>
  <div class="navdata"><a class="btn ic" href="#/nfs/${somaMes(mk, -1)}">‹</a><b>${nomeMes(mk)}</b><a class="btn ic" href="#/nfs/${somaMes(mk, 1)}">›</a></div>
  <div class="abas-nf">${[['abertas', 'Em aberto'], ['todas', 'Todas do mês'], ['pendente', 'Aguardando'], ['emitida', 'Prontas'], ['enviada', 'Enviadas'], ['cancelada', 'Canceladas']].map(([k, t]) => `<a href="#" data-act="nfFiltro" data-f="${k}" class="${filtro === k ? 'ativo' : ''}">${t}</a>`).join('')}</div>
  ${lista.length ? lista.map(linha).join('') : '<p class="mini">Nenhuma nota neste filtro.</p>'}
  <section class="card"><h3>Quem pode solicitar nota fiscal</h3>
    ${funcsAc.length ? funcsAc.map(({ a, f }) => `<label class="chk"><input type="checkbox" data-act="nfPode" data-uid="${a.id}" ${a.nf ? 'checked' : ''}> ${esc(f.nome)}</label>`).join('<br>') : '<p class="mini">Crie primeiro o acesso dos funcionários ao app (Equipe → Ponto e acesso).</p>'}
    <p class="mini">Quem está marcado vê o espaço "Notas fiscais" no app do ponto: faz pedidos, recebe as notas prontas e envia ao cliente.</p>
  </section>
  <section class="card"><h3>Perfil "Nota fiscal" (quem emite)</h3>
    ${perfis.length ? perfis.map((p) => `<div class="item-folha"><span class="fixo-desc"><b>${esc(p.nome || p.id)}</b> · ${esc(p.id)}${p.whats ? ' · WhatsApp ' + esc(p.whats) : ''}<br><label class="chk mini"><input type="checkbox" data-act="nfContas" data-email="${esc(p.id)}" ${p.contas === true ? 'checked' : ''}> Também vê, lança e paga as Contas a pagar</label><br><label class="chk mini"><input type="checkbox" data-act="nfFinanceiro" data-email="${esc(p.id)}" ${p.financeiro === true ? 'checked' : ''}> Financeiro completo: salários, despesas, contas, extrato e resultado (o lançamento do dia só consulta)</label></span><button class="btn link mini perigo" data-act="nfRemoverPerfil" data-email="${esc(p.id)}">remover</button></div>`).join('') : '<p class="mini">Nenhum perfil cadastrado ainda.</p>'}
    <form id="fPerfilNF" class="grade-folha">
      <label>Nome<input name="nome" required placeholder="ex.: Escritório Contábil"></label>
      <label>E-mail de acesso<input name="email" type="email" required autocomplete="off"></label>
      <label>Senha (6+)<input name="senha" minlength="6" required autocomplete="new-password"></label>
      <label>WhatsApp para avisos<input name="whats" inputmode="tel" placeholder="(51) 9…"></label>
      <button class="btn">Criar perfil</button>
    </form>
    <p class="mini">Esse perfil entra no mesmo endereço do app e só vê as notas fiscais: as que precisa emitir e as já emitidas. Com <b>Contas a pagar</b> marcado, vê também as contas, menos as marcadas como reservadas (salários). Com <b>Financeiro completo</b>, vê e edita salários, despesas, contas e valores reais, e vê o extrato e o resultado; não lança o dia, não mexe em acessos nem em ajustes.</p>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Notas fiscais');
  S.nfAviso = '';
  ligarEmitir(() => telaNFAdmin(mk), 'adm');
  if (!S.leitura) ligarFormNF(quemNF(), nfWhats);
  prepararProntas(prontas);
  const pre = S.nfPrefill, fm = document.getElementById('fNF');
  if (pre && fm) {
    const det = fm.closest('details'); if (det) det.open = true;
    fm.insertAdjacentHTML('afterbegin', `<p class="nf-ok">🧾 Nota do fechamento nº ${pre.numero} da Sulgás: confira os dados e toque em <b>Enviar pedido</b>.</p>`);
    fm.cliente.value = pre.cliente; fm.endereco.value = pre.endereco; fm.doc.value = pre.doc;
    fm.servico.value = '__outro'; fm.servico.dispatchEvent(new Event('change'));
    fm.servicoOutro.value = pre.servico; fm.valor.value = Number(pre.valor).toFixed(2).replace('.', ',');
    fm.scrollIntoView({ behavior: 'smooth' });
  }
  const fp = document.getElementById('fPerfilNF');
  fp.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const fd = new FormData(fp), email = String(fd.get('email')).trim().toLowerCase(), senha = String(fd.get('senha'));
    fp.querySelector('button').disabled = true;
    let aviso = '';
    try { await S.store.criarAcesso(email, senha); }
    catch (e) { if (/email-already-in-use/.test(e.code || e.message)) aviso = ' (esse e-mail já tinha conta: entra com a senha que já usa)'; else { fp.querySelector('button').disabled = false; return toast('Não consegui criar: ' + e.message, true); } }
    const ja = await S.store.get('perfisNF', email);
    await S.store.set('perfisNF', email, { ...(ja && ja.contas === true ? { contas: true } : {}), ...(ja && ja.financeiro === true ? { financeiro: true } : {}), nome: String(fd.get('nome')).trim(), email, whats: String(fd.get('whats') || '').trim(), criado: new Date().toISOString() });
    agendarPortal(); toast('Perfil criado' + aviso); telaNFAdmin(mk);
  };
}

// ---------- LISTA DE COMPRAS ----------
// compras/{id}: pedido do funcionário (status 'pedido') → administrador compra e registra a entrega ('entregue')
// entregas sem pedido também viram documentos 'entregue' (solicitante 'adm'); assim o consumo fica todo num lugar
const PRODUTOS_PADRAO = [['Metacil', 'L'], ['Xampu automotivo', 'L'], ['Limpa-vidros', 'L'], ['Pretinho (pneu)', 'L'], ['Cera', 'L'], ['Silicone', 'L'], ['Desengraxante', 'L'], ['Flanela', 'un'], ['Pano de microfibra', 'un'], ['Esponja', 'un'], ['Aromatizante', 'un'], ['Saco de lixo', 'pct'], ['Papel toalha', 'pct']].map(([nome, un]) => ({ nome, un }));
async function guardarProdutoNovo(nome) {
  const lista = produtosCfg();
  if (lista.some((p) => normTxt(p.nome) === normTxt(nome))) return;
  S.cfg.produtos = [...lista, { nome, un: '' }];
  try { await salvarCfg(); } catch (e) { /* segue sem cadastrar */ }
}
const ordemAlfa = (l) => l.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
const produtosCfg = () => (S.cfg && S.cfg.produtos && S.cfg.produtos.length ? S.cfg.produtos : PRODUTOS_PADRAO);
const qtdBR = (q) => String(Math.round((Number(q) || 0) * 100) / 100).replace('.', ',');
const numBR = (t) => Number(String(t || '').replace(/\./g, '').replace(',', '.'));
const unDe = (c) => (c.un ? ' ' + esc(c.un) : '');

// rascunho da lista fica guardado no aparelho até ser enviado (mesmo se fechar o app)
function carregarRascunho() { if (!S.cpRascunho) { try { S.cpRascunho = JSON.parse(localStorage.getItem('anita.cpRascunho') || '[]'); } catch (e) { S.cpRascunho = []; } if (S.cpRascunho.length) S.cpFormAberto = true; } }
const guardarRascunho = () => { try { localStorage.setItem('anita.cpRascunho', JSON.stringify(S.cpRascunho || [])); } catch (e) { /* sem armazenamento */ } };
function formCompraHTML(produtos, naLista = []) {
  const ja = new Set(naLista.map((x) => normTxt(x)));
  carregarRascunho();
  const rasc = S.cpRascunho || [];
  const noRasc = new Set(rasc.map((r) => normTxt(r.item)));
  const ops = ordemAlfa(produtos).filter((p) => !noRasc.has(normTxt(p.nome)));
  return `<form id="fCompra" class="nf-form">
    <div class="cp-add">
      <select name="item"><option value="">escolha o produto…</option>${ops.map((p) => `<option value="${esc(p.nome)}" data-un="${esc(p.un || '')}">${esc(p.nome)}${ja.has(normTxt(p.nome)) ? ' (já está na lista)' : ''}</option>`).join('')}</select>
      <button type="button" class="btn ic" data-act="cpOutro" title="Produto que não está no menu">＋</button>
    </div>
    <input name="outro" class="cp-outro-in" placeholder="escreva o produto que não está no menu" ${S.cpOutroAberto ? '' : 'hidden'}>
    <div class="cp-add2"><label class="chk"><input type="checkbox" name="urgente"> urgente</label><button type="button" class="btn" data-act="cpIncluir">Incluir</button></div>
    <div class="cp-rasc">${rasc.length ? rasc.map((r, i) => `<div class="cp-item ${r.urgente ? 'urg' : ''}"><span><b>${esc(r.item)}</b>${r.urgente ? ' <em>urgente</em>' : ''}</span><button type="button" class="btn link mini" data-act="cpRascTirar" data-i="${i}">×</button></div>`).join('') : '<p class="mini">Escolha um produto e toque em Incluir. Repita para cada produto; use o ＋ para um produto que não está no menu.</p>'}</div>
    <label>Observação (opcional)<input name="obs" placeholder="marca, tamanho, está acabando…" value="${esc(S.cpObs || '')}"></label>
    ${rasc.length ? `<p class="mini cp-rasc-aviso">📝 Lista em montagem: ${rasc.length} produto${rasc.length === 1 ? '' : 's'}. Ainda não foi enviada.</p>` : ''}
    <button class="btn grande" ${rasc.length ? '' : 'disabled'}>Enviar lista${rasc.length ? ` (${rasc.length})` : ''}</button>
    <p class="mini">Não precisa dizer a quantidade: quem compra decide.</p>
  </form>`;
}
// redesenha só o formulário, mantendo o que já foi incluído
function redesenharFormCompra() {
  const fm = document.getElementById('fCompra'); if (!fm) return;
  S.cpObs = fm.obs.value;
  fm.outerHTML = formCompraHTML(S.cpProdutos || PRODUTOS_PADRAO, S.cpNaLista || []);
  ligarFormCompra(S.cpQuem, S.cpDepois);
}
function cpIncluir() {
  const fm = document.getElementById('fCompra'); if (!fm) return;
  const outro = fm.outro.value.trim(), o = fm.item.selectedOptions[0];
  const item = outro || fm.item.value;
  if (!item) return toast('Escolha o produto (ou escreva no ＋)', true);
  S.cpRascunho = S.cpRascunho || [];
  if (S.cpRascunho.some((r) => normTxt(r.item) === normTxt(item))) return toast('Esse produto já foi incluído', true);
  S.cpRascunho.push({ item, un: outro ? '' : ((o && o.dataset.un) || ''), urgente: fm.urgente.checked });
  S.cpOutroAberto = false; guardarRascunho();
  redesenharFormCompra();
}
function ligarFormCompra(quem, depois) {
  const fm = document.getElementById('fCompra'); if (!fm) return;
  S.cpQuem = quem; S.cpDepois = depois;
  fm.outro.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); cpIncluir(); } };
  fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const itens = S.cpRascunho || [], obs = fm.obs.value.trim();
    if (!itens.length) return toast('Inclua pelo menos um produto', true);
    const btn = fm.querySelector('button.grande'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const lote = 'cp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      let i = 0;
      for (const it of itens) await S.store.setHora('compras', `${lote}_${i++}`, { ...it, obs, lote, solicitante: quem.fid, solicitanteNome: quem.nome, status: 'pedido' }, ['criado']);
      toast(itens.length === 1 ? 'Lista enviada: 1 produto' : `Lista enviada: ${itens.length} produtos`);
      S.cpRascunho = []; S.cpObs = ''; guardarRascunho(); depois();
    } catch (e) { btn.disabled = false; btn.textContent = 'Enviar lista'; toast(ehPermissao(e) ? 'Seu acesso à lista de compras ainda não foi liberado. Avise o Alexandre.' : 'Não consegui enviar: ' + e.message, true); }
  };
}
const linhaPedido = (c, extra = '') => `<div class="cp-item ${c.urgente ? 'urg' : ''}"><span><b>${esc(c.item)}</b>${c.qtd ? ` · ${qtdBR(c.qtd)}${unDe(c)}` : ''}${c.urgente ? ' <em>urgente</em>' : ''}<small>${esc(c.solicitanteNome || '')} · ${horaBR(c.criado)}${c.obs ? ' · ' + esc(c.obs) : ''}</small></span>${extra}</div>`;

// --- bloco do funcionário ---
function blocoComprasFunc(compras, portal) {
  const pf = S.perfil;
  carregarRascunho();
  // histórico: as listas que este funcionário enviou, da mais recente para a mais antiga
  const minhas = {};
  for (const c of compras.filter((x) => x.solicitante === pf.funcId && !x.parcial && !x.incluidoPor)) (minhas[c.lote || c.id] = minhas[c.lote || c.id] || []).push(c);
  const parciais = compras.filter((x) => x.parcial || x.incluidoPor);
  const histListas = Object.entries(minhas).map(([k, itens]) => ({ k, itens: [...itens, ...parciais.filter((x) => x.lote === k)], em: msDe(itens[0].criado) })).sort((a, b) => b.em - a.em).slice(0, 25);
  const stItem = (c) => (c.status === 'entregue' ? `<span class="cp-st ok">✅ ${qtdBR(c.entregue.qtd)}${unDe(c)} em ${dataBR(c.entregue.em).slice(0, 5)}</span>` : c.status === 'cancelado' ? '<span class="cp-st canc">não será comprado</span>' : '<span class="cp-st pend">⏳ aguardando</span>');
  const resumo = (l) => { const n = l.itens.filter((c) => !c.parcial).length, ent = l.itens.filter((c) => c.status === 'entregue').length, ab = l.itens.filter((c) => c.status === 'pedido').length; return ab ? `${ab} aguardando` : `${ent ? 'entregue' : 'encerrada'}`; };
  const blocoHist = histListas.length ? `<h4>Minhas listas</h4>${histListas.map((l) => `<details class="nf-card"><summary><span><b>Lista de ${horaBR(l.em)}</b><small>${l.itens.filter((c) => !c.parcial).length} produto${l.itens.filter((c) => !c.parcial).length === 1 ? '' : 's'} · ${resumo(l)}</small></span><span>›</span></summary>
      ${l.itens.sort((a, b) => a.item.localeCompare(b.item, 'pt-BR') || msDe(a.criado) - msDe(b.criado)).map((c) => `<div class="cp-hist"><span>${esc(c.item)}${c.urgente ? ' <em>urgente</em>' : ''}${c.incluidoPor ? ' <small>(incluído pelo Alexandre)</small>' : ''}${c.parcial ? ' <small>(restante)</small>' : ''}</span>${stItem(c)}</div>`).join('')}
      ${l.itens[0].obs ? `<p class="mini">Obs.: ${esc(l.itens[0].obs)}</p>` : ''}</details>`).join('')}` : '';
  const abertos = compras.filter((c) => c.status === 'pedido').sort((a, b) => (b.urgente - a.urgente) || msDe(a.criado) - msDe(b.criado));
  const entregues = compras.filter((c) => c.status === 'entregue' && c.entregue && (c.entregue.em || '') >= E.addDias(hojeISO(), -30)).sort((a, b) => ((b.entregue || {}).em || '').localeCompare((a.entregue || {}).em || '')).slice(0, 12);
  return `<section class="card nf-func" id="compras">
    <h3>🛒 Lista de compras</h3>
    <details class="nf-nova" ${S.cpFormAberto ? 'open' : ''}><summary class="btn">＋ Pedir produto</summary>${(S.cpProdutos = (portal && portal.produtos) || PRODUTOS_PADRAO, S.cpNaLista = abertos.map((c) => c.item), formCompraHTML(S.cpProdutos, S.cpNaLista))}</details>
    ${abertos.length ? `<h4>Na lista (${abertos.length})</h4>${abertos.map((c) => linhaPedido(c)).join('')}` : '<p class="mini">Nada na lista agora.</p>'}
    ${entregues.length ? `<h4>Entregues nos últimos 30 dias</h4>${entregues.map((c) => `<div class="cp-item ok"><span><b>${esc(c.item)}</b> · ${qtdBR(c.entregue.qtd)}${unDe(c)}<small>entregue em ${dataBR(c.entregue.em)}</small></span></div>`).join('')}` : ''}
    <p class="mini">Confira a lista antes de pedir, para não repetir o que um colega já pediu.</p>
    ${blocoHist}
  </section>`;
}
function ligarComprasFunc() {
  const d = document.querySelector('#compras .nf-nova'); if (d) d.ontoggle = (ev) => { S.cpFormAberto = ev.target.open; };
  ligarFormCompra(quemNF(), () => { S.cpFormAberto = false; telaFuncionario().then(() => { const a = document.getElementById('compras'); if (a) a.scrollIntoView({ behavior: 'smooth' }); }); });
}

// --- painel do administrador (#/compras) ---
// guarda o que já foi digitado nas listas antes de redesenhar a tela (incluir/tirar produto)
function guardarTelaCompras() {
  S.cpTela = {};
  document.querySelectorAll('.cp-tr').forEach((tr) => { S.cpTela[tr.dataset.id] = { q: tr.querySelector('.cp-qtd').value, v: tr.querySelector('.cp-val').value, e: tr.querySelector('.cp-ent').checked, f: tr.querySelector('.cp-segue').checked }; });
  const d = document.querySelector('.cp-data'); if (d) S.cpTela._data = d.value;
}
async function telaComprasAdmin() {
  const [cpAb, cpEnt] = await Promise.all([S.store.consulta('compras', [['status', '==', 'pedido']]).catch(() => []), S.store.consulta('compras', [['entregue.em', '>=', `${somaMes(mkDe(hojeISO()), -6)}-01`]]).catch(() => [])]);
  const compras = juntarPorId(cpAb, cpEnt);
  S.cpCache = compras;
  if (!S.acessos) S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  const produtos = produtosCfg();
  const abertos = compras.filter((c) => c.status === 'pedido').sort((a, b) => (b.urgente - a.urgente) || msDe(a.criado) - msDe(b.criado));
  const entregues = compras.filter((c) => c.status === 'entregue' && c.entregue);
  // consumo: últimos 6 meses, por produto
  const mkH = mkDe(hojeISO()), mks = [5, 4, 3, 2, 1, 0].map((i) => somaMes(mkH, -i));
  const cons = {};
  for (const c of entregues) {
    const mk = (c.entregue.em || '').slice(0, 7); if (!mks.includes(mk)) continue;
    const k = c.item + '|' + (c.un || ''); const r = (cons[k] = cons[k] || { item: c.item, un: c.un || '', m: {}, valor: 0, n: 0 });
    r.m[mk] = (r.m[mk] || 0) + (Number(c.entregue.qtd) || 0); r.valor += Number(c.entregue.valor) || 0; r.n++;
  }
  const linhasCons = Object.values(cons).sort((a, b) => a.item.localeCompare(b.item));
  const gastoMes = (mk) => entregues.filter((c) => (c.entregue.em || '').slice(0, 7) === mk).reduce((a, c) => a + (Number(c.entregue.valor) || 0), 0);
  const hist = entregues.slice().sort((a, b) => (b.entregue.em || '').localeCompare(a.entregue.em || '') || msDe(b.criado) - msDe(a.criado)).slice(0, 40);
  const funcsAc = S.acessos.map((a) => ({ a, f: S.funcs.find((x) => x.id === a.funcId) })).filter((x) => x.f);
  // listas enviadas (cada envio do funcionário é uma lista; pedidos antigos sem lista ficam sozinhos)
  const grupos = {};
  for (const c of abertos) (grupos[c.lote || c.id] = grupos[c.lote || c.id] || []).push(c);
  const listas = Object.entries(grupos).map(([k, itens]) => ({ k, itens: itens.sort((a, b) => (b.urgente - a.urgente) || a.item.localeCompare(b.item, 'pt-BR')), c0: itens[0] })).sort((a, b) => msDe(a.c0.criado) - msDe(b.c0.criado));
  const ro = S.leitura ? 'disabled' : '';
  const cardLista = (l) => `<section class="card cp-lista" data-lote="${esc(l.k)}">
    <div class="nf-cab"><b>Lista de ${esc(l.c0.solicitanteNome || '?')}</b><small>${horaBR(l.c0.criado)}</small></div>
    ${l.c0.obs ? `<p class="mini">“${esc(l.c0.obs)}”</p>` : ''}
    <div class="cp-tab">
    ${l.itens.map((c) => `<div class="cp-tr ${c.urgente ? 'urg' : ''}" data-id="${c.id}">
      <input type="checkbox" class="cp-ent" ${ro} aria-label="entregar">
      <input class="cp-nome" value="${esc(c.item)}" data-act-edit="item" ${ro}>${c.urgente ? '<em>urgente</em>' : ''}${c.parcial ? '<i class="cp-parc">resto</i>' : ''}
      <input class="cp-qtd" inputmode="decimal" placeholder="qtd entregue" ${ro}>
      <input class="cp-un" value="${esc(c.un || '')}" data-act-edit="un" ${ro}>
      <input class="cp-val" inputmode="decimal" placeholder="R$ pago" ${ro}>
      <label class="cp-falta"><input type="checkbox" class="cp-segue" ${ro}> ainda falta</label>
      ${S.leitura ? '<span></span>' : `<button class="btn link mini perigo cp-x" data-act="cpCancelar" data-id="${c.id}" title="tirar da lista">×</button>`}
    </div>`).join('')}</div>
    ${S.leitura ? '' : `<div class="cp-add"><input class="cp-novo-txt" placeholder="escreva outro produto" style="flex:1;min-width:8rem"><select class="cp-novo"><option value="">ou escolha da lista…</option>${ordemAlfa(produtos).map((p) => `<option value="${esc(p.nome)}" data-un="${esc(p.un || '')}">${esc(p.nome)}</option>`).join('')}</select><button class="btn" data-act="cpAdmIncluir">Incluir</button></div>
    <div class="linha livre cp-fim"><label>Entregue em <input type="date" class="cp-data" value="${hojeISO()}"></label><button class="btn grande" data-act="cpEntregar">Registrar entrega dos marcados</button></div>
    <p class="mini">Pode entregar em etapas: marque só o que está levando agora, com a quantidade. O que não for marcado continua na lista. Levou só uma parte de um produto? Marque "ainda falta" e ele continua na lista.</p>`}
  </section>`;
  const formEntrega = (c) => `<form class="fEntrega linha livre" data-id="${c ? c.id : ''}">
      ${c ? '' : `<input name="itemOutro" placeholder="escreva o produto" style="min-width:9rem"><select name="item"><option value="">ou escolha…</option>${ordemAlfa(produtos).map((p) => `<option value="${esc(p.nome)}" data-un="${esc(p.un || '')}">${esc(p.nome)}</option>`).join('')}</select>`}
      <input name="qtd" inputmode="decimal" required placeholder="qtd${c && c.un ? ' (' + esc(c.un) + ')' : ''}" style="max-width:5.5rem">
      <input name="un" placeholder="un." value="${c ? esc(c.un || '') : ''}" style="max-width:4rem">
      <input type="date" name="em" value="${hojeISO()}" required style="max-width:9.5rem">
      <input name="valor" inputmode="decimal" placeholder="R$ pago (opc.)" style="max-width:8rem">
      <button class="btn">${c ? 'Entreguei' : 'Registrar'}</button></form>`;
  const corpo = `<a class="btn link" href="#/equipe">‹ Equipe</a>
  <h3>🛒 Listas em aberto <small>${abertos.length} produto${abertos.length === 1 ? '' : 's'}</small></h3>
  ${listas.length ? listas.map(cardLista).join('') : '<section class="card"><p class="mini">Nenhuma lista em aberto.</p></section>'}
  ${S.leitura ? '' : `<section class="card"><h3>Registrar entrega sem pedido</h3>${formEntrega(null)}</section>`}
  <section class="card"><h3>Consumo dos últimos 6 meses</h3>
    ${linhasCons.length ? `<div class="tab-rol"><table class="tab"><thead><tr><th>Produto</th>${mks.map((mk) => `<th>${nomeMes(mk).slice(0, 3)}</th>`).join('')}<th>Média/mês</th><th>Gasto</th></tr></thead><tbody>
      ${linhasCons.map((r) => { const tot = mks.reduce((a, mk) => a + (r.m[mk] || 0), 0); return `<tr><td>${esc(r.item)}${r.un ? ` <small>(${esc(r.un)})</small>` : ''}</td>${mks.map((mk) => `<td>${r.m[mk] ? qtdBR(r.m[mk]) : '—'}</td>`).join('')}<td><b>${qtdBR(tot / 6)}</b></td><td>${r.valor ? brl(r.valor) : '—'}</td></tr>`; }).join('')}
      <tr class="tot"><td>Gasto total</td>${mks.map((mk) => `<td>${gastoMes(mk) ? brl(gastoMes(mk)) : '—'}</td>`).join('')}<td></td><td><b>${brl(mks.reduce((a, mk) => a + gastoMes(mk), 0))}</b></td></tr>
    </tbody></table></div>` : '<p class="mini">As entregas registradas aparecem aqui, mês a mês.</p>'}
  </section>
  <section class="card"><details><summary><b>Entregas registradas</b> <small>últimas ${hist.length}</small></summary>
    ${hist.map((c) => `<div class="cp-item ok"><span><b>${esc(c.item)}</b> · ${qtdBR(c.entregue.qtd)}${unDe(c)}${c.entregue.valor ? ' · ' + brl(c.entregue.valor) : ''}<small>entregue em ${dataBR(c.entregue.em)}${c.solicitante !== 'adm' ? ` · pedido de ${esc(c.solicitanteNome || '')} em ${horaBR(c.criado)}` : ' · sem pedido'}</small></span><button class="btn link mini perigo" data-act="cpExcluir" data-id="${c.id}">excluir</button></div>`).join('') || '<p class="mini">Nenhuma entrega ainda.</p>'}
  </details></section>
  <section class="card"><h3>Quem pode pedir</h3>
    ${funcsAc.length ? funcsAc.map(({ a, f }) => `<label class="chk"><input type="checkbox" data-act="cpPode" data-uid="${a.id}" ${a.compras ? 'checked' : ''}> ${esc(f.nome)}</label>`).join('<br>') : '<p class="mini">Crie primeiro o acesso dos funcionários ao app (Equipe → Ponto e acesso).</p>'}
    <p class="mini">Quem está marcado vê a "Lista de compras" no app do ponto (vale no próximo acesso ao app).</p>
  </section>
  <section class="card"><details><summary><b>Produtos da lista</b> <small>${produtos.length}</small></summary>
    <div id="cpProdutos">${produtos.map((p, i) => `<div class="linha"><input data-prod="${i}" data-k="nome" value="${esc(p.nome)}"><input data-prod="${i}" data-k="un" value="${esc(p.un || '')}" placeholder="unidade" style="max-width:6rem"><button class="btn link mini perigo" data-act="cpProdDel" data-i="${i}">×</button></div>`).join('')}</div>
    <button class="btn link" data-act="cpProdAdd">＋ produto</button> <button class="btn" data-act="cpProdSalvar">Salvar produtos</button>
  </details></section>`;
  $app.innerHTML = moldura(corpo, 'Lista de compras');
  // edição da lista: nome e unidade salvam ao sair do campo; digitar quantidade já marca "entregar"
  document.querySelectorAll('.cp-tr').forEach((tr) => {
    const c = S.cpCache.find((x) => x.id === tr.dataset.id);
    const g = (S.cpTela || {})[tr.dataset.id];
    if (g) { tr.querySelector('.cp-qtd').value = g.q; tr.querySelector('.cp-val').value = g.v; tr.querySelector('.cp-ent').checked = g.e; tr.querySelector('.cp-segue').checked = g.f; }
    tr.querySelectorAll('[data-act-edit]').forEach((inp) => inp.onchange = async () => {
      if (S.leitura || !c) return; const k = inp.dataset.actEdit, v = inp.value.trim(); if (!v && k === 'item') { inp.value = c.item; return; }
      const { id, ...r } = c; r[k] = v; try { await S.store.set('compras', id, r); c[k] = v; toast('Lista atualizada'); } catch (e) { toast('Não consegui salvar: ' + e.message, true); }
    });
    const q = tr.querySelector('.cp-qtd'); q.oninput = () => { tr.querySelector('.cp-ent').checked = numBR(q.value) > 0; };
  });
  document.querySelectorAll('.fEntrega').forEach((fm) => {
    if (fm.item) fm.item.onchange = () => { const o = fm.item.selectedOptions[0]; if (o) fm.un.value = o.dataset.un || ''; };
    fm.onsubmit = async (ev) => {
      ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
      const fd = new FormData(fm), qtd = numBR(fd.get('qtd')), valor = numBR(fd.get('valor')) || 0;
      if (!(qtd > 0)) return toast('Confira a quantidade', true);
      const entregue = { qtd, em: fd.get('em'), ...(valor > 0 ? { valor: C.r2(valor) } : {}) };
      try {
        if (fm.dataset.id) {
          const c = S.cpCache.find((x) => x.id === fm.dataset.id), { id, ...r } = c;
          await S.store.set('compras', id, { ...r, un: String(fd.get('un') || r.un || '').trim(), status: 'entregue', entregue });
        } else {
          const livre = String(fd.get('itemOutro') || '').trim(), nomeItem = livre || fm.item.value;
          if (!nomeItem) return toast('Escreva ou escolha o produto', true);
          if (livre) await guardarProdutoNovo(livre);
          await S.store.setHora('compras', 'cp' + Date.now().toString(36), { item: nomeItem, qtd, un: String(fd.get('un') || ''), solicitante: 'adm', solicitanteNome: 'Administração', status: 'entregue', entregue }, ['criado']);
        }
        toast('Entrega registrada'); telaComprasAdmin();
      } catch (e) { toast('Não consegui salvar: ' + e.message, true); }
    };
  });
}

// ---------- LIVRO DO CAIXA (passagem de turno entre os atendentes) ----------
// caixaNotas/{id}: { tipo, valor?, quem?, texto, dia, autor (fid | 'adm'), autorNome, criado (hora do servidor) }
// funcionário liberado só cria (não edita nem apaga): fica um registro confiável de quem disse o quê e quando
const CX_TIPOS = {
  fechei: { ic: '🔒', nome: 'Fechei o caixa', valor: 'Dinheiro que ficou no caixa', cor: 'azul' },
  abri: { ic: '🔓', nome: 'Abri o caixa', valor: 'Dinheiro que encontrei', cor: 'azul' },
  faltou: { ic: '🔻', nome: 'Faltou dinheiro', valor: 'Quanto faltou', cor: 'verm' },
  sobrou: { ic: '🔺', nome: 'Sobrou dinheiro', valor: 'Quanto sobrou', cor: 'verde' },
  vale: { ic: '💵', nome: 'Vale / retirada', valor: 'Valor', quem: true, cor: 'amar' },
  recado: { ic: '💬', nome: 'Recado', cor: 'cinza' },
};
const cxMs = (n) => msDe(n.criado);
function cxLinha(n, vistoAte) {
  const t = CX_TIPOS[n.tipo] || CX_TIPOS.recado;
  const novo = vistoAte != null && cxMs(n) > vistoAte;
  return `<div class="cx-nota cx-${t.cor} ${novo ? 'novo' : ''} ${n.autor === 'adm' ? 'adm' : ''}">
    <div class="cx-cab"><b>${t.ic} ${t.nome}${n.valor ? ` · ${brl(n.valor)}` : ''}${n.quem ? ` · ${esc(n.quem)}` : ''}</b>${novo ? '<em>novo</em>' : ''}</div>
    ${n.texto ? `<p>${esc(n.texto)}</p>` : ''}
    <small>${esc(n.autorNome || '?')} · ${horaBR(n.criado)}</small></div>`;
}
function cxForm() {
  const tipo = S.cxTipo || '';
  const t = CX_TIPOS[tipo];
  return `<div class="cx-botoes">${Object.entries(CX_TIPOS).map(([k, v]) => `<button type="button" class="cx-bt ${k === tipo ? 'ativo' : ''}" data-act="cxTipo" data-t="${k}">${v.ic}<span>${v.nome}</span></button>`).join('')}</div>
    ${t ? `<form id="fCaixa" class="nf-form">
      ${t.valor ? `<label>${t.valor} (R$)<input name="valor" inputmode="decimal" placeholder="0,00" ${tipo === 'recado' ? '' : 'required'}></label>` : ''}
      ${t.quem ? '<label>Quem pegou<input name="quem" required placeholder="nome"></label>' : ''}
      <label>${tipo === 'recado' ? 'Recado' : 'Explique (opcional)'}<textarea name="texto" rows="2" ${tipo === 'recado' ? 'required' : ''} placeholder="${tipo === 'faltou' || tipo === 'sobrou' ? 'o que pode ter acontecido' : tipo === 'vale' ? 'motivo, se vai descontar…' : 'escreva aqui'}"></textarea></label>
      <button class="btn grande">Registrar</button>
    </form>` : '<p class="mini">Toque no que aconteceu para registrar.</p>'}`;
}
function ligarCaixa(quem, depois) {
  const fm = document.getElementById('fCaixa'); if (!fm) return;
  fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const fd = new FormData(fm), valor = numBR(fd.get('valor')) || 0;
    if (CX_TIPOS[S.cxTipo].valor && S.cxTipo !== 'recado' && !(valor >= 0 && String(fd.get('valor') || '').trim())) return toast('Coloque o valor', true);
    const btn = fm.querySelector('button.grande'); btn.disabled = true;
    try {
      await S.store.setHora('caixaNotas', 'cx' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), {
        tipo: S.cxTipo, ...(valor ? { valor: C.r2(valor) } : {}), ...(fd.get('quem') ? { quem: String(fd.get('quem')).trim() } : {}),
        texto: String(fd.get('texto') || '').trim(), dia: hojeISO(), autor: quem.fid, autorNome: quem.nome,
      }, ['criado']);
      toast('Registrado no livro do caixa'); S.cxTipo = ''; depois();
    } catch (e) { btn.disabled = false; toast(ehPermissao(e) ? 'Seu acesso ao livro do caixa ainda não foi liberado. Avise o Alexandre.' : 'Não consegui registrar: ' + e.message, true); }
  };
}
// --- no app do ponto ---
function blocoCaixaFunc(notas) {
  let visto = 0; try { visto = Number(localStorage.getItem('anita.cxVisto') || 0); } catch (e) { /* sem armazenamento */ }
  const rec = notas.slice().sort((a, b) => cxMs(b) - cxMs(a));
  const ult = rec.filter((n) => cxMs(n) >= Date.now() - 4 * 864e5).slice(0, 15);
  const novos = rec.filter((n) => cxMs(n) > visto && n.autor !== S.perfil.funcId).length;
  return `<section class="card cx-func" id="caixa">
    <h3>📒 Livro do caixa${novos ? ` <em class="cx-badge">${novos} novo${novos === 1 ? '' : 's'}</em>` : ''}</h3>
    <p class="mini">Para quem fecha e quem abre o caixa se falarem: registre aqui o que aconteceu.</p>
    <div class="cx-area">${cxForm()}</div>
    <h4>Últimos registros</h4>
    ${ult.length ? ult.map((n) => cxLinha(n, n.autor === S.perfil.funcId ? null : visto)).join('') : '<p class="mini">Nada registrado nos últimos dias.</p>'}
  </section>`;
}
function ligarCaixaFunc() {
  ligarCaixa(quemNF(), () => telaFuncionario().then(() => { const a = document.getElementById('caixa'); if (a) a.scrollIntoView({ behavior: 'smooth' }); }));
  // depois de mostrar, os registros contam como vistos neste aparelho
  setTimeout(() => { try { localStorage.setItem('anita.cxVisto', String(Date.now())); } catch (e) { /* sem armazenamento */ } }, 4000);
}
// --- painel do administrador (#/caixa) ---
async function telaCaixaAdmin(mkSel) {
  const mk = mkSel || mkDe(hojeISO());
  const todas = await S.store.consulta('caixaNotas', [['dia', '>=', `${mk}-01`], ['dia', '<=', `${mk}-31`]]).catch(() => []);
  if (!S.acessos) S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  const doMes = todas.filter((n) => (n.dia || '').slice(0, 7) === mk).sort((a, b) => cxMs(b) - cxMs(a));
  const soma = (t) => doMes.filter((n) => n.tipo === t).reduce((a, n) => a + (Number(n.valor) || 0), 0);
  const vales = {}; for (const n of doMes.filter((x) => x.tipo === 'vale')) vales[n.quem || '?'] = (vales[n.quem || '?'] || 0) + (Number(n.valor) || 0);
  const porDia = {}; for (const n of doMes) (porDia[n.dia] = porDia[n.dia] || []).push(n);
  const funcsAc = S.acessos.map((a) => ({ a, f: S.funcs.find((x) => x.id === a.funcId) })).filter((x) => x.f);
  const corpo = `<a class="btn link" href="#/equipe">‹ Equipe</a>
  <div class="nf-resumo">
    <div class="${soma('faltou') ? 'alerta' : ''}"><b>${brl(soma('faltou'))}</b><span>faltou no caixa em ${nomeMes(mk).split(' ')[0]}</span></div>
    <div><b>${brl(soma('sobrou'))}</b><span>sobrou no caixa</span></div>
    <div><b>${brl(soma('vale'))}</b><span>em vales${Object.keys(vales).length ? ': ' + Object.entries(vales).map(([q, v]) => `${esc(q)} ${brl(v)}`).join(', ') : ''}</span></div>
  </div>
  <div class="navdata"><a class="btn ic" href="#/caixa/${somaMes(mk, -1)}">‹</a><b>${nomeMes(mk)}</b><a class="btn ic" href="#/caixa/${somaMes(mk, 1)}">›</a></div>
  ${S.leitura ? '' : `<section class="card cx-func"><h3>Escrever no livro</h3><div class="cx-area">${cxForm()}</div></section>`}
  ${Object.keys(porDia).length ? Object.entries(porDia).sort((a, b) => b[0].localeCompare(a[0])).map(([dia, ns]) => `<section class="card"><h4>${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(dia + 'T12:00').getDay()]} ${dataBR(dia)}</h4>${ns.map((n) => cxLinha(n, null)).join('')}</section>`).join('') : '<section class="card"><p class="mini">Nada registrado neste mês.</p></section>'}
  <section class="card"><h3>Quem usa o livro do caixa</h3>
    ${funcsAc.length ? funcsAc.map(({ a, f }) => `<label class="chk"><input type="checkbox" data-act="cxPode" data-uid="${a.id}" ${a.caixa ? 'checked' : ''}> ${esc(f.nome)}</label>`).join('<br>') : '<p class="mini">Crie primeiro o acesso dos funcionários ao app (Equipe → Ponto e acesso).</p>'}
    <p class="mini">Quem está marcado vê o "Livro do caixa" no app do ponto, lê tudo e escreve (não apaga nem altera). Os sócios veem esta tela.</p>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Livro do caixa');
  ligarCaixa(quemNF(), () => telaCaixaAdmin(mk));
}

// ---------- TELA: comunicados (#/comunicados) ----------
const PARTE_COM = 700000; // caracteres base64 por documento (limite do Firestore é 1 MB)
async function telaComunicados() {
  const funcs = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const lista = (await S.store.list('comunicados').catch(() => [])).sort((a, b) => (a.criado < b.criado ? 1 : -1));
  if (!S.acessos) S.acessos = await S.store.list('equipeAcesso').catch(() => []);
  const lidos = {}; for (const l of await S.store.list('comunicadosLidos').catch(() => [])) (lidos[l.com] = lidos[l.com] || {})[l.fid] = typeof l.em === 'number' ? l.em : l.em && l.em.toMillis ? l.em.toMillis() : 0;
  const comAcesso = new Set(S.acessos.map((a) => a.funcId));
  const perfisNF = (await S.store.list('perfisNF').catch(() => [])).map((p) => ({ id: 'nf:' + p.id, nome: (p.nome || p.id) + ' (notas fiscais)' }));
  const alvo = (c) => [...funcs.filter((f) => (c.todos || (c.para || []).includes(f.id)) && (!comAcesso.size || comAcesso.has(f.id))), ...perfisNF];
  const hora = (ms) => ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '';
  const leituras = (c) => { const a = alvo(c), l = lidos[c.id] || {}; return { a, l, n: a.filter((f) => l[f.id]).length }; };
  const nome = (id) => ((S.funcs.find((x) => x.id === id) || {}).nome || '?').split(' ')[0];
  const destinos = (c, pref) => `<label class="chk"><input type="checkbox" name="todos" ${!c || c.todos ? 'checked' : ''} data-act="comTodos"> <b>Todos</b></label>
    ${funcs.map((f) => `<label class="chk"><input type="checkbox" name="para" value="${f.id}" ${c && !c.todos && (c.para || []).includes(f.id) ? 'checked' : ''} ${!c || c.todos ? 'disabled' : ''}> ${esc(f.nome.split(' ')[0])}</label>`).join('')}`;
  const kb = (n) => n > 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.round(n / 1e3) + ' KB';
  const cards = lista.map((c) => `<details class="card com-item ${c.publicado ? '' : 'oculto'}">
      <summary><span>${c.publicado ? '🟢' : '⚪'} <b>${esc(c.titulo)}</b></span><small>${new Date(c.criado).toLocaleDateString('pt-BR')} · ${c.publicado ? (c.todos ? 'todos' : (c.para || []).map(nome).join(', ') || 'ninguém') : 'oculto'}${c.publicado ? (() => { const r = leituras(c); return ` · 👁 <b>${r.n} de ${r.a.length}</b> abriram`; })() : ''}</small></summary>
      ${c.publicado ? (() => { const r = leituras(c); return `<div class="com-leit"><b>Quem abriu</b>${r.a.map((f) => `<div class="${r.l[f.id] ? 'ok' : 'nao'}"><span>${r.l[f.id] ? '✅' : '⏳'} ${esc(f.id.startsWith('nf:') ? f.nome : f.nome.split(' ')[0])}</span><small>${r.l[f.id] ? 'abriu em ' + hora(r.l[f.id]) : 'ainda não abriu'}</small></div>`).join('') || '<p class="mini">Ninguém com acesso ao app entre os destinatários.</p>'}</div>`; })() : ''}
      <form class="fComEdit" data-id="${c.id}">
        <label>Título <input name="titulo" value="${esc(c.titulo)}" required></label>
        <label>Descrição (opcional) <input name="descricao" value="${esc(c.descricao || '')}"></label>
        <p class="mini">Arquivo: ${esc(c.nomeArq || '')} (${kb(c.tamanho || 0)})</p>
        <label class="chk"><input type="checkbox" name="publicado" ${c.publicado ? 'checked' : ''}> <b>Visível no app dos funcionários</b></label>
        <fieldset class="destinos"><legend>Para quem</legend>${destinos(c)}</fieldset>
        <div class="linha"><button class="btn">Salvar</button><button type="button" class="btn link" data-act="comAbrir" data-id="${c.id}">Abrir PDF</button><button type="button" class="btn link perigo" data-act="comExcluir" data-id="${c.id}">Excluir</button></div>
      </form></details>`).join('');
  const corpo = `<a class="btn link" href="#/equipe">‹ Equipe</a>
  <section class="card"><h3>📢 Novo comunicado</h3>
    <form id="fComNovo">
      <label>Título <input name="titulo" required placeholder="ex.: Premiação da Lavagem"></label>
      <label>Descrição (opcional) <input name="descricao" placeholder="uma linha explicando o que é"></label>
      <label>Arquivo PDF <input type="file" name="arq" accept="application/pdf,.pdf" required></label>
      <label class="chk"><input type="checkbox" name="publicado" checked> <b>Visível no app dos funcionários</b></label>
      <fieldset class="destinos"><legend>Para quem</legend>${destinos(null)}</fieldset>
      <button class="btn">Enviar comunicado</button>
    </form>
    <p class="mini">Os funcionários veem os comunicados no ícone 📢 do app do ponto. Quem emite as notas fiscais recebe todos os comunicados visíveis. Desmarque "Visível" para esconder sem apagar.</p>
  </section>
  <h3>Comunicados (${lista.length})</h3>${cards || '<p class="mini">Nenhum comunicado ainda.</p>'}`;
  $app.innerHTML = moldura(corpo, 'Comunicados');
  const ler = (fm) => {
    const fd = new FormData(fm), todos = fd.get('todos') === 'on', para = todos ? [] : fd.getAll('para');
    return { titulo: String(fd.get('titulo') || '').trim(), descricao: String(fd.get('descricao') || '').trim(), publicado: fd.get('publicado') === 'on', todos, para };
  };
  const novo = document.getElementById('fComNovo');
  novo.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const d = ler(novo), arq = novo.arq.files[0];
    if (!arq) return toast('Escolha o PDF', true);
    if (!d.todos && !d.para.length) return toast('Escolha para quem vai o comunicado', true);
    if (arq.size > 8e6) return toast('PDF grande demais (máx. 8 MB)', true);
    const btn = novo.querySelector('button'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const b64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = erro; r.readAsDataURL(arq); });
      const id = 'c' + Date.now().toString(36), partes = Math.ceil(b64.length / PARTE_COM);
      const acesso = { publicado: d.publicado, todos: d.todos, para: d.para };
      for (let i = 0; i < partes; i++) await S.store.set('comunicadosArq', `${id}_${i}`, { ...acesso, dados: b64.slice(i * PARTE_COM, (i + 1) * PARTE_COM) });
      const agora = new Date().toISOString(); await S.store.set('comunicados', id, { ...d, nomeArq: arq.name, tamanho: arq.size, partes, criado: agora, ...(d.publicado ? { publicadoEm: agora } : {}) });
      agendarPortal(); toast('Comunicado enviado'); telaComunicados();
    } catch (e) { toast('Não consegui enviar: ' + e.message, true); btn.disabled = false; btn.textContent = 'Enviar comunicado'; }
  };
  document.querySelectorAll('.fComEdit').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault(); if (S.leitura) return toast('Seu acesso é só de visualização', true);
    const d = ler(fm), c = lista.find((x) => x.id === fm.dataset.id);
    if (!d.todos && !d.para.length && d.publicado) return toast('Escolha para quem vai o comunicado', true);
    try {
      for (let i = 0; i < c.partes; i++) { const p = await S.store.get('comunicadosArq', `${c.id}_${i}`); if (p) await S.store.set('comunicadosArq', `${c.id}_${i}`, { ...p, publicado: d.publicado, todos: d.todos, para: d.para }); }
      const { id, ...resto } = c; await S.store.set('comunicados', c.id, { ...resto, ...d, ...(d.publicado && !c.publicado ? { publicadoEm: new Date().toISOString() } : {}) });
      agendarPortal(); toast('Comunicado salvo'); telaComunicados();
    } catch (e) { toast('Não consegui salvar: ' + e.message, true); }
  });
}
async function abrirComunicado(id, partes, nomeArq, btn) {
  const janela = window.open('', '_blank');
  const txt = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'Abrindo…'; }
  try {
    let b64 = '';
    for (let i = 0; i < partes; i++) { const p = await S.store.get('comunicadosArq', `${id}_${i}`); if (!p) throw new Error('arquivo incompleto'); b64 += p.dados; }
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    if (janela) janela.location.href = url;
    else { const a = document.createElement('a'); a.href = url; a.download = nomeArq || 'comunicado.pdf'; document.body.appendChild(a); a.click(); a.remove(); }
    try { const lidos = new Set(JSON.parse(localStorage.getItem('anita.comLidos') || '[]')); lidos.add(id); localStorage.setItem('anita.comLidos', JSON.stringify([...lidos])); } catch (e) { /* sem armazenamento */ }
  } catch (e) { if (janela) janela.close(); toast('Não consegui abrir o comunicado: ' + e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = txt; } }
}
// ---------- TELA: férias (#/ferias) ----------
const FORMAS_COB = [['banco', 'Banco de horas'], ['nenhuma', 'Sem cobertura']];
async function telaFerias() {
  const hoje = hojeISO(), funcs = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const nome = (id) => ((S.funcs.find((x) => x.id === id) || {}).nome || '—').split(' ')[0];
  const todas = funcs.flatMap((f) => (f.ferias || []).filter((v) => v.ini && v.fim).map((v) => ({ f, v })));
  const proximas = todas.filter(({ v }) => v.fim >= hoje).sort((a, b) => (a.v.ini < b.v.ini ? -1 : 1));
  const sobrepoe = (a, b) => a.v.ini <= b.v.fim && b.v.ini <= a.v.fim;
  const conflitos = [];
  for (let i = 0; i < todas.length; i++) for (let j = i + 1; j < todas.length; j++) { const a = todas[i], b = todas[j]; if (a.f.id !== b.f.id && (a.f.funcao || 'lavador') === (b.f.funcao || 'lavador') && sobrepoe(a, b) && a.v.fim >= hoje) conflitos.push(`${a.f.nome.split(' ')[0]} e ${b.f.nome.split(' ')[0]} (mesma função) de férias juntos entre ${dataBR(a.v.ini > b.v.ini ? a.v.ini : b.v.ini).slice(0, 5)} e ${dataBR(a.v.fim < b.v.fim ? a.v.fim : b.v.fim).slice(0, 5)}`); }
  const cards = funcs.map((f) => {
    const sf = E.saldoFerias(f, hoje), lista = [...(f.ferias || [])].sort((a, b) => ((a.ini || '') < (b.ini || '') ? 1 : -1));
    const outros = funcs.filter((o) => o.id !== f.id);
    const parceiro = E.parceiroDe(E.pessoaDe(f), ctxEscala());
    const linha = (v) => {
      const dias = v.ini && v.fim ? E.diasEntre(v.ini, v.fim) : 0, av = v.ini && v.fim ? E.avisosFerias(v, (f.ferias || []).filter((x) => x.periodo && x.periodo === v.periodo)) : [];
      const st = !v.ini ? '' : v.fim < hoje ? '<span class="tag">tirada</span>' : v.ini <= hoje ? '<span class="tag n3">em andamento</span>' : '<span class="tag n2">marcada</span>';
      return `<div class="fer-linha">
        <div class="fer-datas"><input type="date" class="hora-in" style="width:8.6rem" data-fer="${f.id}" data-id="${v.id}" data-k="ini" value="${v.ini || ''}"> a <input type="date" class="hora-in" style="width:8.6rem" data-fer="${f.id}" data-id="${v.id}" data-k="fim" value="${v.fim || ''}"> <b>${dias ? `${dias} dias` : ''}</b> ${st}</div>
        <div class="fer-cob"><label>Quem cobre<select data-fer="${f.id}" data-id="${v.id}" data-k="cobre"><option value="">ninguém</option>${outros.map((o) => `<option value="${o.id}" ${v.cobre === o.id ? 'selected' : ''}>${esc(o.nome.split(' ')[0])}</option>`).join('')}</select></label>
        <label>Horas de quem cobre<select data-fer="${f.id}" data-id="${v.id}" data-k="forma">${FORMAS_COB.map(([k, t]) => `<option value="${k}" ${(v.forma === 'nenhuma' ? 'nenhuma' : 'banco') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Obs.<input data-fer="${f.id}" data-id="${v.id}" data-k="obs" value="${esc(v.obs || '')}" placeholder="ex.: abono, 13º, pagamento até…"></label>
        <button class="x" data-act="ferDel" data-f="${f.id}" data-id="${v.id}" title="apagar">✕</button></div>
        <!--av:${f.id}:${v.id}-->
        ${av.length ? `<small class="neg">⚠ ${av.join(' · ')}</small>` : ''}
      </div>`;
    };
    return `<section class="card" id="fer-${f.id}"><h3>${esc(f.nome)} <small>${f.admissao ? `admissão ${dataBR(f.admissao)}` : '<span class="neg">sem data de admissão no cadastro</span>'}</small></h3>
      ${f.admissao ? `<div class="kpis"><div class="kpi"><small>Direito adquirido</small><b>${sf.direito} dias</b><small>${sf.periodos.filter((p) => p.completo).length} período(s) completo(s)</small></div>
        <div class="kpi"><small>Tirados / marcados</small><b>${sf.gozados} / ${sf.marcados}</b><small>dias</small></div>
        <div class="kpi"><small>Saldo</small><b class="${sf.saldo > 0 ? 'alerta' : ''}">${sf.saldo} dias</b>${sf.vence ? `<small>tirar até ${dataBR(sf.vence)}</small>` : ''}</div></div>
        ${sf.vencidos.length ? `<p class="mini neg">⚠ Período aquisitivo ${sf.vencidos.map((p) => `${dataBR(p.ini).slice(0, 5)}/${p.ini.slice(2, 4)}–${dataBR(p.fim).slice(0, 5)}/${p.fim.slice(2, 4)}`).join(', ')} passou do prazo sem as férias completas: pela CLT (art. 137) as férias fora do prazo são pagas em dobro. Confirme com o contador.</p>` : ''}
        ${sf.emCurso ? `<p class="mini">Período aquisitivo atual: ${dataBR(sf.emCurso.ini)} a ${dataBR(sf.emCurso.fim)} (dá direito a mais 30 dias a partir de ${dataBR(E.addDias(sf.emCurso.fim, 1))}).</p>` : ''}` : '<p class="mini">Preencha a data de admissão na ficha (Equipe) para o app calcular o direito e o prazo.</p>'}
      ${lista.map(linha).join('') || '<p class="mini">Nenhuma férias registrada.</p>'}
      <form class="fFerias linha" data-f="${f.id}"><input type="date" name="ini" required title="início"><input type="date" name="fim" required title="fim"><select name="cobre"><option value="">quem cobre</option>${outros.map((o) => `<option value="${o.id}" ${o.id === parceiro ? 'selected' : ''}>${esc(o.nome.split(' ')[0])}</option>`).join('')}</select><select name="forma">${FORMAS_COB.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><button class="btn">+ Lançar férias</button></form>
    </section>`;
  }).join('');
  const corpo = `
  <p><a href="#/equipe" class="btn link">‹ Equipe</a></p>
  <section class="card"><h3>🏖️ Férias da equipe <small>30 dias a cada 12 meses de trabalho</small></h3>
    ${proximas.length ? `<div class="rola"><table class="tab"><thead><tr><th>Quem</th><th>Período</th><th>Dias</th><th>Cobre</th></tr></thead><tbody>
    ${proximas.map(({ f, v }) => `<tr><td><b>${esc(f.nome.split(' ')[0])}</b></td><td>${dataBR(v.ini).slice(0, 5)} a ${dataBR(v.fim).slice(0, 5)}/${v.fim.slice(2, 4)}</td><td>${E.diasEntre(v.ini, v.fim)}</td><td>${v.cobre ? `${esc(nome(v.cobre))} <small>${(FORMAS_COB.find(([k]) => k === (v.forma || 'banco')) || [])[1] || ''}</small>` : '—'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Nenhuma férias marcada daqui para frente.</p>'}
    ${conflitos.length ? `<p class="mini neg">⚠ ${conflitos.join(' · ')}</p>` : ''}
    <p class="mini">Durante as férias o funcionário sai da escala e do ponto, não recebe prêmio diário nos dias de férias, recebe o <b>bônus mensal proporcional</b> aos dias úteis fora das férias e <b>não recebe VT nem VA</b> dos dias de férias (o VT do mês já desconta esses dias). Quem cobre faz o horário de cobertura da ficha (ou o normal) e aparece na escala e no ponto como "cobre férias"; se o dia for a folga dele pelo sábado trabalhado, ele trabalha mesmo assim e o dia inteiro conta como hora a mais; as horas a mais dele vão para o banco de horas (acerto pela CCT no fim de novembro).</p>
    <p class="mini">Regras da CLT: até 3 períodos, um com pelo menos 14 dias e os outros com pelo menos 5; não começar nos 2 dias antes do descanso semanal; avisar com 30 dias e pagar (com 1/3) até 2 dias antes do início.</p>
  </section>
  ${cards}`;
  let av = []; try { av = await S.store.list('avisosFerias'); } catch (e) { /* sem acesso */ }
  const stAv = Object.fromEntries(av.map((a) => [a.id, a]));
  $app.innerHTML = moldura(corpo.replace(/<!--av:([^:]+):([^>]+)-->/g, (m, fid, vid) => { const a = stAv[`${fid}_${vid}`]; return a ? `<small class="${a.encaminhado ? 'ok' : 'alerta'}">${a.encaminhado ? `✅ contador avisado${a.encaminhadoPor ? ` por ${esc(a.encaminhadoPor)}` : ''}${a.encaminhadoEm ? ` em ${dataBR(String(a.encaminhadoEm).slice(0, 10))}` : ''}` : '⏳ aviso enviado ao administrativo; ainda não encaminhado ao contador'}</small>` : ''; }), 'Férias');
  document.querySelectorAll('.fFerias').forEach((fm) => fm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fm), f = S.funcs.find((x) => x.id === fm.dataset.f), ini = fd.get('ini'), fim = fd.get('fim');
    if (fim < ini) return toast('O fim é antes do início', true);
    f.ferias = [...(f.ferias || []), { id: 'v' + Date.now().toString(36), ini, fim, cobre: fd.get('cobre') || '', forma: fd.get('forma') || 'banco', obs: '' }];
    await salvarFunc(f);
    const tr = await reorganizarSabadosFerias();
    agendarPortal(); toast(`Férias lançadas: ${E.diasEntre(ini, fim)} dias${tr ? ` · ${tr}` : ''}`, false); telaFerias();
  });
}
// refaz os sábados do ano a partir de 'desde', com as mesmas pessoas e a mesma quantidade por sábado,
// contando quantos sábados cada um já fez (quem perdeu a vez num sábado fechado entra primeiro). As folgas acompanham.
function reorganizarSabados(ce, desde) {
  const ano = desde.slice(0, 4), doAno = Object.entries(ce.sabados).filter(([k]) => k.startsWith(ano));
  const ids = [...new Set(doAno.flatMap(([, l]) => l))];
  if (!ids.length) return '';
  const porSabado = Math.max(1, ...doAno.map(([, l]) => l.length));
  const jaFeitos = {}; for (const [k, l] of doAno) if (k < desde) for (const id of l) jaFeitos[id] = (jaFeitos[id] || 0) + 1;
  const pessoas = ctxEscala().pessoas, ord = pessoas.map((p) => p.id).filter((id) => ids.includes(id));
  for (const k of Object.keys(ce.sabados)) if (k.startsWith(ano) && k >= desde) delete ce.sabados[k];
  Object.assign(ce.sabados, E.gerarRodizio(Number(ano), ord, porSabado, desde, ce.fechados, pessoas, jaFeitos));
  return `Sábados reorganizados a partir de ${dataBR(Object.keys(ce.sabados).filter((k) => k >= desde).sort()[0] || desde)}, mantendo a alternância e as folgas.`;
}
// depois de mexer em férias: tira de férias quem estava marcado num sábado e põe outra pessoa (mesma função, menos sábados no ano)
async function reorganizarSabadosFerias() {
  const ce = cfgEscala(), ctx = ctxEscala(), r = E.ajustarFerias(ce.sabados, ctx.pessoas, hojeISO());
  if (!r.trocas.length) return '';
  ce.sabados = r.sabados; S.cfg.escala = ce; await salvarCfg();
  const nome = (id) => ((S.funcs.find((x) => x.id === id) || {}).nome || '?').split(' ')[0];
  return 'sábados reorganizados: ' + r.trocas.map((t) => `${dataBR(t.sab).slice(0, 5)} ${nome(t.sai)} → ${t.entra ? nome(t.entra) : 'ninguém livre'}`).join(', ');
}

// ---------- TELA: comparativo CCT (hoje x regra nova) ----------
async function mediasCCT(p) {
  const atual = mkDe(hojeISO()), out = [];
  const cfgAnt = { ...S.cfg, vigencia: '9999-12-31' }, cfgNova = { ...S.cfg, vigencia: '2000-01-01' };
  for (let i = 1; i <= 24 && out.length < (Number(p.mesesBase) || 6); i++) {
    const mk = somaMes(atual, -i), M = await mes(mk);
    if (!M || !Object.keys(M.dias || {}).length) continue;
    const a = C.apuraMes(mk, M, cfgAnt, S.funcs);
    if (!a.tot.contados) continue;
    const n = C.apuraMes(mk, M, cfgNova, S.funcs);
    const leg = mk <= C.ULTIMO_PREMIO_PLANILHA && (M.folhaLegado || []).map((e) => Number(e.premio ?? e.extras) || 0).filter(Boolean);
    out.push({ mk, contados: a.tot.contados, receita: a.tot.receita, antigo: leg && leg.length ? leg.sort((x, y) => leg.filter((v) => v === y).length - leg.filter((v) => v === x).length || x - y)[0] : a.tot.premioPessoaDia, novo: C.r2(n.tot.premioPessoaDia + ((C.faixaMes(n.tot.contados, cfgNova) || {}).valor || 0)) });
  }
  const med = (k) => (out.length ? C.r2(out.reduce((s, x) => s + x[k], 0) / out.length) : 0);
  return { meses: out.reverse(), premioHoje: med('antigo'), premioNovo: med('novo'), receita: med('receita') };
}

async function telaCCT() {
  const p = K.prm(S.cfg), hoje = hojeISO();
  const auto = await mediasCCT(p);
  const medias = { premioHoje: p.premioHojeManual ?? auto.premioHoje, premioNovo: p.premioNovoManual ?? auto.premioNovo, receita: p.receitaManual ?? auto.receita };
  const funcs = S.funcs.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const linhas = funcs.map((f) => { const pe = K.pessoa(f, p, hoje); return { pe, r: K.calcula(pe, p, medias) }; });
  const inc = linhas.filter((l) => l.pe.incluir);
  const tot = (fn) => C.r2(inc.reduce((a, l) => a + fn(l), 0));
  const tH = tot((l) => l.r.hoje.total), tN = tot((l) => l.r.nova.total), dif = C.r2(tN - tH), anual = tot((l) => l.r.anual);
  const pc = (v) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
  const inp = (id, k, v, extra = '') => `<input id="cct-${id}-${k}" data-cctp="${id}" data-k="${k}" inputmode="decimal" value="${v == null ? '' : fmtN(v)}" ${extra}>`;
  const par = (k, rot, suf = '') => `<label>${rot}${suf ? ` <small>${suf}</small>` : ''}<input id="cct-par-${k}" data-cct="${k}" inputmode="decimal" value="${fmtN(p[k])}"></label>`;
  const sinal = (v) => `<b class="${v > 0 ? 'neg' : v < 0 ? 'pos' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${brl(Math.abs(v))}</b>`;

  const cards = linhas.map(({ pe, r }) => `<section class="card func ${pe.incluir ? '' : 'riscado'}" id="cct-${pe.id}">
    <h3>${esc(pe.nome)} <small>${pe.incluir ? `diferença ${sinal(r.dif)}/mês` : 'fora da conta'}</small></h3>
    <div class="grade-folha">
      <label>Função<select id="cct-${pe.id}-funcao" data-cctp="${pe.id}" data-k="funcao">${K.FUNCOES.map(([v, t]) => `<option value="${v}" ${pe.funcao === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Anos de casa${inp(pe.id, 'anos', pe.anos)}</label>
      <div class="calc">piso CCT <b>${brl(r.piso)}</b></div>
      <label class="chk"><input type="checkbox" id="cct-${pe.id}-caixa" data-cctp="${pe.id}" data-k="caixa" ${pe.caixa ? 'checked' : ''}> Faz caixa</label>
      <label class="chk insal-cel"><input type="checkbox" id="cct-${pe.id}-insal" data-cctp="${pe.id}" data-k="insal" ${pe.insal ? 'checked' : ''}> Insalubre <input class="pct-in" id="cct-${pe.id}-insalPct" data-cctp="${pe.id}" data-k="insalPct" inputmode="decimal" value="${fmtN(pe.insalPct != null ? pe.insalPct : p.insalPct)}" title="percentual sobre o salário mínimo (CCT: ${fmtN(p.insalPct)}%)">%</label>
      <label class="chk insal-cel"><input type="checkbox" id="cct-${pe.id}-temVa" data-cctp="${pe.id}" data-k="temVa" ${pe.temVa ? 'checked' : ''}> VA R$ <input class="pct-in" style="width:4.2rem" id="cct-${pe.id}-vaValor" data-cctp="${pe.id}" data-k="vaValor" inputmode="decimal" value="${fmtN(pe.vaValor != null ? pe.vaValor : K.vaProporcional(pe, p))}" title="vale-alimentação do mês: ${brl(p.va)} × ${pe.vtDias} dias trabalhados ÷ ${p.vaDiasBase} (CCT, proporcional). Digite outro valor se quiser."></label>
      <label class="chk"><input type="checkbox" id="cct-${pe.id}-incluir" data-cctp="${pe.id}" data-k="incluir" ${pe.incluir ? 'checked' : ''}> Incluir</label>
      <label>Salário hoje (R$)${inp(pe.id, 'salario', pe.salario)}</label>
      <label>VT por dia (R$)${inp(pe.id, 'vtDia', pe.vtDia)}</label>
      <label>Dias de VT${inp(pe.id, 'vtDias', pe.vtDias)}</label>
      <label>Prêmio hoje (R$)${inp(pe.id, 'premioHoje', pe.premioHoje, `placeholder="${fmtN(medias.premioHoje)} (média)"`)}</label>
      <label>Prêmio regra nova (R$)${inp(pe.id, 'premioNovo', pe.premioNovo, `placeholder="${fmtN(medias.premioNovo)} (média)"`)}</label>
      <label>VA pago hoje (R$)${inp(pe.id, 'vaHoje', pe.vaHoje)}</label>
    </div>
    <table class="tab"><thead><tr><th></th><th class="r">Hoje</th><th class="r">Regra nova</th></tr></thead><tbody>
      ${K.ITENS.filter(([k]) => r.hoje[k] || r.nova[k]).map(([k, t]) => `<tr><td>${t}${k === 'premio' && p.premioCenario === 'antigo' ? ' <small>(mantém a regra antiga)</small>' : ''}</td><td class="r">${brl(r.hoje[k])}</td><td class="r">${brl(r.nova[k])}</td></tr>`).join('')}
      <tr class="tot"><td>Total / mês</td><td class="r">${brl(r.hoje.total)}</td><td class="r">${brl(r.nova.total)}</td></tr>
    </tbody></table>
    ${Object.keys(pe.editado).length ? `<button class="btn link mini" data-act="cctLimpar" data-id="${pe.id}">voltar aos valores do cadastro</button>` : ''}
  </section>`).join('');

  // adoção: 13 meses a partir do mês que vem
  const ini = somaMes(mkDe(hoje), 1); let acum = 0, ateCCT = 0;
  const meses = Array.from({ length: 13 }, (_, i) => { const mk = somaMes(ini, i), nova = mk >= p.adocao, extra = nova ? dif : 0; acum = C.r2(acum + extra); if (mk <= '2027-01') ateCCT = acum; return { mk, nova, custo: nova ? tN : tH, extra, acum }; });

  const corpo = `
  <p><a href="#/equipe" class="btn link">‹ Equipe</a></p>
  <section class="card"><h3>Comparativo: hoje × regra nova <small>CCT 2026/2027 + regulamento de premiação</small></h3>
    <div class="seg"><button class="${p.premioCenario !== 'antigo' ? 'on' : ''}" data-act="cctCenario" data-v="novo">Prêmio pelo regulamento novo</button><button class="${p.premioCenario === 'antigo' ? 'on' : ''}" data-act="cctCenario" data-v="antigo">Mantendo o prêmio antigo</button></div>
    <div class="kpis seis">
      <div class="kpi"><small>Hoje / mês</small><b>${brl(tH)}</b></div>
      <div class="kpi"><small>Regra nova / mês</small><b>${brl(tN)}</b></div>
      <div class="kpi"><small>Diferença / mês</small>${sinal(dif)}<small>${tH ? pc(dif / tH) : ''}</small></div>
      <div class="kpi"><small>Diferença / ano</small>${sinal(anual)}<small>com 13º e férias</small></div>
      <div class="kpi"><small>Folha ÷ receita</small><b>${medias.receita ? `${pc(tH / medias.receita)} → ${pc(tN / medias.receita)}` : '—'}</b><small>receita média ${brl(medias.receita)}</small></div>
      <div class="kpi"><small>Pessoas na conta</small><b>${inc.length}</b></div>
    </div>
    <div class="rola"><table class="tab"><thead><tr><th>Nome</th><th class="r">Hoje</th><th class="r">Nova</th><th class="r">Dif.</th></tr></thead><tbody>
      ${inc.map(({ pe, r }) => `<tr data-ancora="cct-${pe.id}" class="clic"><td><b>${esc(pe.nome)}</b></td><td class="r">${brl(r.hoje.total)}</td><td class="r">${brl(r.nova.total)}</td><td class="r">${sinal(r.dif)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td class="r">${brl(tH)}</td><td class="r">${brl(tN)}</td><td class="r">${sinal(dif)}</td></tr></tbody></table></div>
    <p class="mini">Os valores vêm do cadastro de cada funcionário; o que você mudar aqui fica só neste comparativo e não altera a folha. Não inclui encargos (INSS/FGTS), horas extras nem descontos.</p>
  </section>
  ${cards}
  <section class="card"><h3>Quando adotar</h3>
    <label>Passar a pagar pela regra nova a partir de<input type="month" id="cct-par-adocao" data-cct="adocao" value="${p.adocao}"></label>
    <p class="mini">Folha hoje ${brl(tH)} · pela regra nova ${brl(tN)} por mês.</p>
    <p>Custo extra até jan/27 (fim da CCT atual): <b>${brl(ateCCT)}</b> · em 13 meses: <b>${brl(acum)}</b></p>
    <div class="rola"><table class="tab"><thead><tr><th>Mês</th><th>Regra</th><th class="r">Extra no mês</th><th class="r">Acumulado</th></tr></thead><tbody>
      ${meses.map((m) => `<tr><td>${nomeMes(m.mk).slice(0, 3)}/${m.mk.slice(2, 4)}</td><td>${m.nova ? '<span class="tag n3">nova</span>' : '<span class="tag">hoje</span>'}</td><td class="r">${m.extra ? brl(m.extra) : '—'}</td><td class="r">${brl(m.acum)}</td></tr>`).join('')}
    </tbody></table></div>
  </section>
  <section class="card"><h3>Premissas <small>valores da CCT 2026/2027; campo vazio volta ao da convenção</small></h3>
    <div class="grade-folha">
      ${par('minimo', 'Salário mínimo nacional (R$)')}${par('pisoLavador', 'Piso lavador (R$)')}${par('pisoGeral', 'Piso geral (R$)')}
      ${par('pisoSeco', 'Piso manobrista/seco (R$)')}${par('caixaPct', 'Grat. caixa (%)', 'sobre o salário')}${par('insalPct', 'Insalubridade (%)', 'sobre o mínimo')}
      ${par('quinqPct', 'Quinquênio (%)')}${par('va', 'VA mês cheio (R$)')}${par('vaDiasBase', 'Dias de referência do VA')}${par('mesesBase', 'Meses para as médias')}
      <label>Prêmio médio hoje (R$)<input id="cct-par-premioHojeManual" data-cct="premioHojeManual" inputmode="decimal" value="${p.premioHojeManual != null ? fmtN(p.premioHojeManual) : ''}" placeholder="${fmtN(auto.premioHoje)}"></label>
      <label>Prêmio médio regra nova (R$)<input id="cct-par-premioNovoManual" data-cct="premioNovoManual" inputmode="decimal" value="${p.premioNovoManual != null ? fmtN(p.premioNovoManual) : ''}" placeholder="${fmtN(auto.premioNovo)}"></label>
      <label>Receita média (R$)<input id="cct-par-receitaManual" data-cct="receitaManual" inputmode="decimal" value="${p.receitaManual != null ? fmtN(p.receitaManual) : ''}" placeholder="${fmtN(auto.receita)}"></label>
    </div>
    <p class="mini">Médias dos últimos ${auto.meses.length} meses (prêmio antigo: o valor pago na planilha até out/26; prêmio novo: recalculado pelo regulamento) (deixe em branco para usar o automático):</p>
    <div class="rola"><table class="tab"><thead><tr><th>Mês</th><th class="r">Carros</th><th class="r">Prêmio antigo</th><th class="r">Prêmio novo</th><th class="r">Receita</th></tr></thead><tbody>
      ${auto.meses.map((m) => `<tr><td>${nomeMes(m.mk).slice(0, 3)}/${m.mk.slice(2, 4)}</td><td class="r">${m.contados}</td><td class="r">${brl(m.antigo)}</td><td class="r">${brl(m.novo)}</td><td class="r">${brl(m.receita)}</td></tr>`).join('')}
      <tr class="tot"><td>Média</td><td></td><td class="r">${brl(auto.premioHoje)}</td><td class="r">${brl(auto.premioNovo)}</td><td class="r">${brl(auto.receita)}</td></tr></tbody></table></div>
    <p class="mini">Prêmio novo = prêmios diários + bônus mensal, para quem trabalhou todos os dias.</p>
  </section>
  <section class="card"><details><summary><b>O que diz a convenção</b> <small>CCT 2026/2027, vigente de 01/02/2026 a 31/01/2027</small></summary>
    <table class="tab"><tbody>${K.CLAUSULAS.map(([c, d, q]) => `<tr><td><b>${esc(c)}</b><small>${esc(d)}</small><small><i>${esc(q)}</i></small></td></tr>`).join('')}</tbody></table>
  </details>
  <p class="mini alerta">Atenção: a CCT já está em vigor. Pisos, VA e insalubridade (quando constatada) já são devidos por ela; adiar pode gerar passivo trabalhista. Confirme com o contador.</p></section>`;
  $app.innerHTML = moldura(corpo, 'Comparativo CCT');
}

// ---------- TELA: demonstrativo (Regulamento 4.3) ----------
async function telaDemo(mk, id) {
  if (!mk || !id) { location.hash = '#/equipe'; return; }
  const M = await mes(mk);
  const ap = C.apuraMes(mk, M, S.cfg, S.funcs);
  const pf = ap.porFunc[id];
  const f = S.funcs.find((x) => x.id === id) || { nome: id };
  if (!pf) { $app.innerHTML = moldura('<div class="card">Sem dados.</div>'); return; }
  const presMap = {};
  ap.lista.forEach((l) => { presMap[l.iso] = C.presencaDia(l.dia, l.iso, S.funcs, (M.folhaLegado || []).map((e) => e.id), S.cfg)[id]; });
  const fm = ap.faixaMes;
  const corpo = `
  <div class="naoimprime linha"><a class="btn" href="#/equipe/${mk}">‹ Equipe</a><button class="btn" data-act="imprimir">Imprimir / PDF</button></div>
  <section class="card demo">
    <h2>Demonstrativo do Prêmio da Lavagem</h2>
    <p>ANITA PARKING ESTACIONAMENTO LTDA. · CNPJ 29.215.496/0001-00</p>
    <p><b>${esc(f.nome)}</b>${f.funcao ? ` · ${esc(f.funcao)}` : ''} · Mês de apuração: <b>${nomeMes(mk)}</b></p>
    <div class="rola"><table class="tab"><thead><tr><th>Data</th><th>Pres.</th><th>Veículos</th><th>Base de cálculo</th><th>Faixa</th><th>Prêmio</th></tr></thead><tbody>
    ${ap.lista.filter((l) => l.temDados || presMap[l.iso]).map((l) => { const s = presMap[l.iso] || 'X'; const v = s === 'T' && l.regra === 'nova' ? (l.valorPessoa ?? l.porPessoa) : 0;
      return `<tr><td>${dataBR(l.iso).slice(0, 5)} <small>${SEM[C.diaSemana(l.iso)].slice(0, 3)}</small></td><td>${C.PRESENCA[s].curto}</td><td>${l.contados}</td><td>${brl(l.base)}</td><td>${l.regra === 'nova' ? (l.faixa.pct ? pct(l.faixa.pct) : '—') : 'antiga'}</td><td>${v ? brl(v) : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>
    <table class="tab desp"><tbody>
      <tr><td>Soma dos prêmios diários</td><td class="r">${brl(pf.premioDiario)}</td></tr>
      <tr><td>Veículos contados no mês (equipe): ${ap.tot.contados}${fm ? ` · Meta mensal ${fm.nivel}` : ' · meta mensal não atingida'}</td><td></td></tr>
      <tr><td>Dias trabalhados ${pf.T} de ${pf.previstos} previstos (${pf.previstos ? Math.round(pf.presencaPct * 100) : 0}%; mínimo ${S.cfg.presencaMin}%)</td><td></td></tr>
      <tr><td>Bônus mensal</td><td class="r">${brl(pf.bonus)}</td></tr>
      <tr class="tot"><td>Prêmio do mês</td><td class="r">${brl(pf.premioTotal)}</td></tr>
    </tbody></table>
    <p class="mini">Apurado conforme o Regulamento do Programa de Premiação da Lavagem. Contestação em até 5 dias úteis do recebimento (cláusula 4.5).</p>
    <div class="assin"><span>Empresa</span><span>Empregado(a)</span></div>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Demonstrativo');
}

// ---------- TELA: análise ----------
async function carregarTodosMeses() {
  if (S.todosCarregados) return;
  for (const m of await S.store.list('meses')) { const { id, ...r } = m; if (!S.meses[id]) { guardarMes(id, r); if (migrarDespesasPlanilha(id, S.meses[id])) salvarMes(id); } }
  S.todosCarregados = true;
}
const pctVar = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);
const seta = (v, inverso) => v == null ? '' : `<span class="var ${(inverso ? -v : v) >= 0 ? 'pos' : 'neg'}">${v > 0 ? '▲' : v < 0 ? '▼' : '='} ${Math.abs(v)}%</span>`;

function graficoBarras(itens, { valor, rotulo, fmt = (v) => v, destaque = () => false, alt = 150 }) {
  const n = itens.length; if (!n) return '';
  const w = Math.max(18, Math.min(60, 320 / n)), max = Math.max(...itens.map(valor), 1), h = alt;
  return `<svg class="grafico barras" viewBox="0 0 ${n * w} ${h + 26}" preserveAspectRatio="none">${itens.map((it, i) => {
    const v = valor(it), bh = (v / max) * (h - 16);
    return `<rect class="${destaque(it) ? 'n3' : 'n1'}" x="${i * w + 3}" y="${h - bh}" width="${w - 6}" height="${bh}" rx="2"><title>${esc(rotulo(it))}: ${esc(fmt(v))}</title></rect>
      ${n <= 16 ? `<text x="${i * w + w / 2}" y="${h - bh - 3}" class="val">${esc(fmt(v))}</text>` : ''}
      <text x="${i * w + w / 2}" y="${h + 12}">${esc(rotulo(it))}</text>`;
  }).join('')}</svg>`;
}

async function telaAnalise(tipo, ref) {
  status('Carregando…'); await carregarTodosMeses(); status('');
  let ini, fim, rotulo;
  if (tipo === 'per') { [ini, fim] = ref.split('~'); if (!fim || fim < ini) fim = ini; rotulo = `${dataBR(ini)} a ${dataBR(fim)}`; }
  else { const p = A.periodo(tipo, ref); ini = p.ini; fim = p.fim; rotulo = p.rotulo || nomeMes(mkDe(ini)); }
  const an = A.analisar(ini, fim, S.meses, S.cfg, S.funcs);
  const pa = A.anterior(ini, fim, tipo);
  const ant = A.analisar(pa.ini, pa.fim, S.meses, S.cfg, S.funcs);
  const t = an.tot, ta = ant.tot;
  const kpi = (nome, v, va, fmt = brl, inverso) => `<div class="kpi"><small>${nome}</small><b>${fmt(v)}</b>${ta.dias ? seta(pctVar(v, va), inverso) : ''}</div>`;
  const nf = (v) => String(v).replace('.', ',');
  const porDowUteis = an.porDow.filter((d) => d.i >= 1 && d.i <= 5);
  const fracos = [...porDowUteis].sort((a, b) => a.carros - b.carros || a.avulso - b.avulso);
  const nomeCampo = (k) => ((S.cfg.pagamentos || []).find((c) => c.k === k) || {}).nome || k;
  const totCampos = Object.values(an.campos).reduce((a, b) => a + b, 0) || 1;
  const navAlvo = (n) => tipo === 'per' ? null : `#/analise/${tipo}/${A.deslocar(tipo, ini, n)}`;

  const corpo = `
  <div class="seg periodo">${[['mes', 'Mês'], ['tri', 'Trimestre'], ['ano', 'Ano'], ['per', 'Período']].map(([k, n]) => `<button data-act="anTipo" data-t="${k}" class="${tipo === k ? 'on' : ''}">${n}</button>`).join('')}</div>
  ${tipo === 'per' ? `<div class="linha livre"><input type="date" id="anIni" value="${ini}"><span>a</span><input type="date" id="anFim" value="${fim}"><button class="btn" data-act="anAplicar">ok</button></div>`
    : `<div class="navdata"><a class="btn ic" href="${navAlvo(-1)}">‹</a><b class="titmes">${esc(rotulo)}</b><a class="btn ic" href="${navAlvo(1)}">›</a></div>`}
  ${!t.dias ? '<section class="card"><p class="vazio">Sem movimento registrado neste período.</p></section>' : `
  <p class="mini centro">${t.dias} dias com movimento${ta.dias ? ` · comparação com ${pa.rotulo || `${dataBR(pa.ini)} a ${dataBR(pa.fim)}`}` : ''}</p>
  <div class="kpis seis">
    ${kpi('Receita', t.receita, ta.receita)}
    ${kpi('Ao contador', t.aoContador, ta.aoContador)}
    ${kpi('Estacionamento', t.estacionamento, ta.estacionamento)}
    ${kpi('Lavagens pagas', t.valorPagas, ta.valorPagas)}
    ${kpi('Carros lavados', t.contados, ta.contados, (v) => String(v))}
    ${kpi('Média por dia', t.mediaCarros, ta.mediaCarros, (v) => nf(v) + ' carros')}
    ${kpi('Ticket médio lavagem', t.ticket, ta.ticket)}
    ${an.res.mesesInteiros ? kpi('Resultado', C.r2(an.res.resultado), ant.res.mesesInteiros ? C.r2(ant.res.resultado) : 0) : `<div class="kpi"><small>Resultado</small><b>—</b><small>só com meses inteiros</small></div>`}
  </div>

  <section class="card"><h3>Movimento por dia da semana <small>média por dia aberto</small></h3>
    ${graficoBarras(an.porDow, { valor: (d) => d.carros, rotulo: (d) => d.nome.slice(0, 3), fmt: nf, destaque: (d) => d.carros === Math.max(...an.porDow.map((x) => x.carros)) })}
    <table class="tab"><thead><tr><th>Dia</th><th>Carros</th><th>Caixa avulso</th><th>Estac. avulso</th><th>Meta ${S.cfg.metaDia}+</th></tr></thead><tbody>
    ${an.porDow.map((d) => `<tr><td>${d.nome}<small>${d.n} dias</small></td><td><b>${nf(d.carros)}</b></td><td>${brl(d.avulso)}</td><td>${brl(d.estAvulso)}</td><td>${d.i === 6 ? '—' : `${Math.round((d.metaBatida / d.n) * 100)}%`}</td></tr>`).join('')}
    </tbody></table>
    <p class="mini">Caixa avulso = dinheiro + PIX + cartões do dia (sem mensalistas, convênios e faturas, que caem em datas de cobrança). Estac. avulso = caixa avulso − lavagens pagas.</p>
    ${fracos.length >= 2 ? `<div class="dica"><b>Para a escala 5x2:</b> os dias úteis mais fortes são <b>${[...fracos].reverse().slice(0, 2).map((d) => d.nome.toLowerCase()).join(' e ')}</b> (equipe completa). Os mais fracos, ${fracos.slice(0, 2).map((d) => `<b>${d.nome.toLowerCase()}</b> (${nf(d.carros)} carros/dia)`).join(' e ')}, são os melhores candidatos a folgas. Sábado (9h30–15h30) tem média de ${nf((an.porDow.find((d) => d.i === 6) || { carros: 0 }).carros)} carros.</div>` : ''}
  </section>

  <section class="card"><h3>Evolução</h3>
    ${an.porMes.length > 1
      ? graficoBarras(an.porMes, { valor: (m) => m.contados, rotulo: (m) => `${m.mk.slice(5)}/${m.mk.slice(2, 4)}`, fmt: (v) => String(v), destaque: (m) => m.contados === Math.max(...an.porMes.map((x) => x.contados)) })
        + `<table class="tab"><thead><tr><th>Mês</th><th>Carros</th><th>Receita</th><th>Lavagens</th><th>Despesas</th><th>Resultado</th></tr></thead><tbody>${an.porMes.map((m) => `<tr data-href="#/mes/${m.mk}"><td>${nomeMes(m.mk).replace(/ (\d{4})$/, '/$1').slice(0, 3)}/${m.mk.slice(2, 4)}</td><td>${m.contados}</td><td>${brl(m.receita)}</td><td>${brl(m.valorPagas)}</td><td>${m.despesas == null ? '<small>parcial</small>' : brl(m.despesas)}</td><td class="${m.resultado < 0 ? 'neg' : ''}">${m.resultado == null ? '<small>parcial</small>' : brl(m.resultado)}</td></tr>`).join('')}</tbody></table>`
      : graficoBarras(an.dias, { valor: (d) => d.contados, rotulo: (d) => String(Number(d.iso.slice(8))), fmt: (v) => String(v), destaque: (d) => d.contados >= (Number(S.cfg.metaDia) || 10) })}
  </section>

  <section class="card"><h3>Destaques</h3>
    <h4>Dias com mais carros lavados</h4>
    <table class="tab"><tbody>${an.topCarros.map((d) => `<tr data-href="#/hoje/${d.iso}"><td>${dataBR(d.iso)} <small>${A.DOW[d.dow]}</small></td><td class="r"><b>${d.contados}</b> carros</td><td class="r">${brl(d.valorPagas)}</td></tr>`).join('')}</tbody></table>
    <h4>Dias de maior movimento no caixa (avulso)</h4>
    <table class="tab"><tbody>${an.topAvulso.map((d) => `<tr data-href="#/hoje/${d.iso}"><td>${dataBR(d.iso)} <small>${A.DOW[d.dow]}</small></td><td class="r"><b>${brl(d.avulso)}</b></td><td class="r">${d.contados} carros</td></tr>`).join('')}</tbody></table>
    <h4>Dias úteis mais fracos</h4>
    <table class="tab"><tbody>${an.fracosUteis.map((d) => `<tr data-href="#/hoje/${d.iso}"><td>${dataBR(d.iso)} <small>${A.DOW[d.dow]}</small></td><td class="r">${d.contados} carro${d.contados === 1 ? "" : "s"}</td><td class="r">${brl(d.avulso)}</td></tr>`).join('')}</tbody></table>
    <p class="mini">Meta da equipe (${S.cfg.metaDia}+ carros) batida em ${an.metaBatida} de ${an.dias.filter((d) => d.dow !== 6).length} dias úteis.</p>
  </section>

  <section class="card"><h3>Lavagens <small>${t.contados} contadas</small></h3>
    <p>Pagas <b>${t.pagas}</b> · Sulgás <b>${t.sulgas}</b> · Cortesias <b>${t.cort}</b>${t.retornos ? ` · Retornos <b>${t.retornos}</b>` : ''}</p>
    <p class="mini">Valor médio por lavagem paga: <b>${brl(t.ticket)}</b>.</p>
    ${an.servicos.length ? (() => { const nTot = an.servicos.reduce((a, x) => a + x.n, 0); const semPreco = t.pagas - nTot; return `<h4>Quais serviços saem mais</h4>
      <table class="tab"><thead><tr><th>Serviço / preço</th><th>Qtd</th><th>%</th><th>Total</th></tr></thead><tbody>${an.servicos.slice(0, 12).map((x) => `<tr><td>${x.nome && x.nome.replace(/\s/g, '') !== brl(x.valor).replace(/\s/g, '') ? `${esc(x.nome)}<small>${brl(x.valor)}</small>` : brl(x.valor)}</td><td>${x.n}</td><td>${Math.round((x.n / nTot) * 100)}%</td><td>${brl(x.total)}</td></tr>`).join('')}</tbody></table>
      <p class="mini">Preço de cada lavagem: tirado das fórmulas da planilha (ex.: 2×69,90 + 54,90) e dos lançamentos no app.${semPreco > 0 ? ` ${semPreco} lavagens do período ficaram de fora porque o dia foi digitado só com o total, sem fórmula.` : ''}</p>
      ${an.servicos.every((x) => !x.nome || x.nome.replace(/\s/g, '') === brl(x.valor).replace(/\s/g, '')) ? '<p class="mini">Dica: dê nomes aos botões de preço em ⚙️ Ajustes (ex.: "Completa SUV") e esta tabela passa a mostrar o serviço.</p>' : ''}`; })() : '<p class="mini">Ainda não há preços de lavagens neste período.</p>'}
  </section>

  <section class="card"><h3>Formas de recebimento</h3>
    ${barras(Object.entries(an.campos).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ nome: nomeCampo(k), valor: v })), (g) => `<small>${Math.round((g.valor / totCampos) * 100)}% da receita</small>`)}
  </section>`}`;
  $app.innerHTML = moldura(corpo, 'Análise');
  S.ctxAn = { tipo, ini, fim };
}

// ---------- TELA: despesas ----------
const nomeCat = (id) => (S.cfg.categorias.find((c) => c.id === id) || {}).nome || (id ? '(tipo removido)' : 'Sem tipo');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// grupos de despesa para o painel do mês (% da receita e % das despesas)
const GRUPOS_DESP = [
  ['pessoal', 'Folha e pessoal', /salari|folha|\bvt\b|vale|premio|premia|extra|encargo|inss|fgts|ferias|13/, ['folha', 'vt', 'premios', 'encargos']],
  ['impostos', 'Impostos', /imposto|simples|\bdas\b|tributo/, ['impostos']],
  ['ocupacao', 'Aluguel, água e energia', /aluguel|iptu|agua|energia|luz|internet|telefone|condominio/, ['aluguel', 'luz']],
  ['operacao', 'Operação (produtos e manutenção)', /produto|manutenc|conserto|material|lavagem/, ['produtos', 'manutencao']],
  ['adm', 'Administrativo', /contador|contabil|software|sistema|tarifa|banc|divulga/, ['contador', 'software', 'divulgacao', 'tarifas']],
  ['socios', 'Pró-labore / retiradas', /pro.?labore|retirada|\balex\b/, ['prolabore']],
];
const pctRec = (v, rec) => (rec ? `${(Math.abs(v) / rec * 100).toFixed(1).replace('.', ',')}%` : '');
function grupoDe(d) {
  const t = normV(`${d.desc || ''} ${d.cat ? nomeCat(d.cat) : ''}`);
  for (const [id, , re, cats] of GRUPOS_DESP) if ((d.cat && cats.includes(d.cat)) || (!d.cat && re.test(t))) return id;
  if (d.cat) for (const [id, , re] of GRUPOS_DESP) if (re.test(t)) return id;
  return 'outros';
}
function blocoGruposDesp(res, receita) {
  const g = {};
  const soma = (d, v) => { const k = grupoDe(d); g[k] = C.r2((g[k] || 0) + v); };
  for (const d of res.auto) soma(d, Number(d.valor) || 0);
  for (const d of res.legadas) soma(d, Number(d.valor) || 0);
  for (const d of res.manuais) soma(d, C.valorDesp(d));
  const total = Object.values(g).reduce((a, v) => a + v, 0);
  const nomes = Object.fromEntries([...GRUPOS_DESP.map(([id, n]) => [id, n]), ['outros', 'Outros']]);
  const linhas = Object.entries(g).filter(([, v]) => Math.abs(v) > 0.009).sort((a, b) => b[1] - a[1]);
  return `<h4>Por grupo</h4><table class="tab desp grupos-desp"><thead><tr><th>Grupo</th><th class="r">Valor</th><th class="r">% receita</th><th class="r">% despesas</th></tr></thead><tbody>
    ${linhas.map(([k, v]) => `<tr><td>${nomes[k]}<div class="barra-g"><span style="width:${total ? Math.max(2, Math.round(v / total * 100)) : 0}%"></span></div></td><td class="r">−${brl(v)}</td><td class="r"><b>${pctRec(v, receita)}</b></td><td class="r">${total ? `${(v / total * 100).toFixed(1).replace('.', ',')}%` : ''}</td></tr>`).join('')}
    <tr class="tot"><td>Total de despesas</td><td class="r">−${brl(total)}</td><td class="r"><b>${pctRec(total, receita)}</b></td><td class="r">100%</td></tr>
    <tr class="tot"><td>Resultado</td><td class="r"><b>${brl(res.resultado)}</b></td><td class="r"><b>${receita ? `${(res.resultado / receita * 100).toFixed(1).replace('.', ',')}%` : ''}</b></td><td></td></tr>
  </tbody></table>`;
}
function porTipo(lista) {
  const g = {};
  for (const d of lista) { const k = d.cat || ''; g[k] = g[k] || { nome: d.cat ? nomeCat(d.cat) : (d.desc || 'Sem tipo'), valor: 0, n: 0 }; g[k].valor = C.r2(g[k].valor + C.valorDesp(d)); g[k].n++; }
  return Object.values(g).sort((a, b) => b.valor - a.valor);
}
function agrupar(lista, chave) {
  const g = {};
  for (const x of lista) { const k = chave(x); if (!k) continue; g[k] = g[k] || { nome: k, valor: 0, qtd: 0, n: 0, un: x.un || '' }; g[k].valor = C.r2(g[k].valor + (Number(x.valor) || 0)); g[k].qtd += Number(x.qtd) || 0; g[k].n++; }
  return Object.values(g).sort((a, b) => b.valor - a.valor);
}
const barras = (grupos, extra = () => '') => { const max = Math.max(1, ...grupos.map((g) => g.valor)); return `<table class="tab"><tbody>${grupos.map((g) => `<tr><td>${esc(g.nome)}${extra(g)}<div class="mbar"><i style="width:${(g.valor / max) * 100}%"></i></div></td><td class="r">${brl(g.valor)}</td></tr>`).join('')}</tbody></table>`; };

function catFixa(f) {
  if (f.cat && S.cfg.categorias.some((c) => c.id === f.cat)) return f.cat;
  const d = (f.desc || '').toLowerCase();
  if (/\balex\b|pr[oó][- ]?labore|retirada/.test(d)) return 'prolabore';
  const w = d.split(/[\s/]+/)[0];
  return (S.cfg.categorias.find((c) => w && c.nome.toLowerCase().includes(w)) || {}).id || 'outros';
}

function rascunhoDespesa(mk) {
  const hoje = hojeISO();
  return { id: uid(), data: mkDe(hoje) === mk ? hoje : `${mk}-01`, cat: 'produtos', forn: '', desc: '', itens: [], valor: 0, obs: '' };
}

async function telaDespesas(mk) {
  const M = await mes(mk);
  if (S.ctxDesp !== mk) S.despEd = null;
  S.ctxDesp = mk;
  const res = C.resultadoMes(C.apuraMes(mk, M, S.cfg, S.funcs), M, S.cfg, S.funcs);
  const fora = new Set(res.trocadas.map((t) => t.id).filter(Boolean)); // estimativas trocadas pelo valor real: guardadas, mas não somam
  const lista = (M.despesas || []).map((d, i) => ({ ...d, _i: i, total: C.valorDesp(d) })).filter((d) => !fora.has(d.id));
  const total = C.r2([...lista, ...res.reais.map((x) => ({ total: x.valor }))].reduce((a, d) => a + d.total, 0));
  const itens = lista.flatMap((d) => (d.itens || []).map((i) => ({ ...i, forn: d.forn })));
  const ed = S.despEd;
  const fixasLancadas = lista.some((d) => d.fixa);

  const editor = !ed ? '' : (() => {
    const d = ed.d;
    const soma = C.valorDesp(d);
    return `<section class="card editor" id="editorDesp">
      <h3>${ed.novo ? 'Nova despesa' : 'Editar despesa'}</h3>
      <div class="grade2">
        <label>Data<input type="date" data-ed="data" value="${d.data}"></label>
        <label>Tipo<select data-ed="cat">${S.cfg.categorias.map((c) => `<option value="${c.id}" ${d.cat === c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      </div>
      <label>Fornecedor<input data-ed="forn" list="fornList" value="${esc(d.forn)}" placeholder="Escolha ou digite um novo" autocomplete="off"></label>
      <datalist id="fornList">${S.cfg.fornecedores.map((f) => `<option value="${esc(f.nome)}">${esc(f.obs || '')}</option>`).join('')}</datalist>
      <label>Descrição (opcional)<input data-ed="desc" value="${esc(d.desc)}" placeholder="Ex.: nota 1234, compra do mês"></label>
      <h4>Itens / materiais</h4>
      ${d.itens.map((it, i) => `<div class="item">
        <input data-edi="${i}" data-k="mat" list="matList" value="${esc(it.mat)}" placeholder="Material" autocomplete="off">
        <input data-edi="${i}" data-k="qtd" inputmode="decimal" value="${fmtN(it.qtd)}" placeholder="Qtd" class="q">
        <input data-edi="${i}" data-k="un" value="${esc(it.un || '')}" placeholder="un" class="u">
        <input data-edi="${i}" data-k="valor" inputmode="decimal" value="${fmtN(it.valor)}" placeholder="R$" class="v">
        <button class="x" data-act="delItem" data-i="${i}">✕</button></div>`).join('')}
      <datalist id="matList">${S.cfg.materiais.map((m) => `<option value="${esc(m.nome)}">${m.un ? esc(m.un) : ''}${m.ultimo ? ' · último ' + brl(m.ultimo) : ''}</option>`).join('')}</datalist>
      <button class="btn link" data-act="addItem">+ Item</button>
      ${d.itens.length ? `<p class="somaitens">Total da nota: <b id="somaDesp">${brl(soma)}</b></p>`
        : `<label>Valor total (sem itens)<input data-ed="valor" inputmode="decimal" value="${fmtN(d.valor)}" placeholder="R$"></label><p class="mini">Para compras de material, use "+ Item": o total vira a soma dos itens.</p>`}
      <label>Observação<input data-ed="obs" value="${esc(d.obs || '')}" placeholder="Forma de pagamento, vencimento…"></label>
      <div class="linha"><button class="btn grande" data-act="salvarDesp">Salvar</button></div>
      <div class="linha"><button class="btn link" data-act="cancelarDesp">Cancelar</button>${ed.novo ? '' : '<span style="flex:1"></span><button class="btn link perigo" data-act="excluirDesp">Excluir despesa</button>'}</div>
    </section>`;
  })();

  const autoMes = !M.semAuto && mk > ULTIMO_MES_PLANILHA;
  const corpo = `${CT.abas('despesas')}
  <div class="navdata"><a class="btn ic" href="#/despesas/${somaMes(mk, -1)}">‹</a><b class="titmes">${nomeMes(mk)}</b><a class="btn ic" href="#/despesas/${somaMes(mk, 1)}">›</a></div>
  <p><a class="btn link" href="#/verificar/${mk}">🔎 Pente fino do mês (procurar duplicados)</a></p>
  <div class="kpis"><div class="kpi"><small>Despesas lançadas</small><b>${brl(total)}</b></div><div class="kpi"><small>Lançamentos</small><b>${lista.length + res.reais.length}</b></div></div>
  ${editor || `<div class="linha"><button class="btn grande" data-act="novaDesp">+ Nova despesa</button></div>
    ${(S.cfg.despesasFixas || []).length && !fixasLancadas && mk > MES_PARCIAL_PLANILHA ? `<button class="btn link" data-act="lancarFixas">Lançar despesas fixas do mês (${S.cfg.despesasFixas.map((d) => esc(d.desc)).join(', ')})</button>` : ''}`}

  ${autoMes ? `<p class="mini centro">Salários, VT, prêmios e impostos entram sozinhos (da folha e do caixa) no resultado do mês. Aqui lance as demais despesas. A guia do Simples paga em Contas a pagar entra no lugar da estimativa.</p>` : ''}
  ${CT.cartaoReais(mk, res)}
  ${lista.length || res.reais.length ? `<section class="card"><h3>Por tipo</h3>${barras(porTipo([...lista, ...res.reais]))}</section>` : ''}

  <section class="card"><h3>Lançamentos</h3>
    ${lista.length ? `<table class="tab"><tbody>${[...lista].sort((a, b) => (b.data || '').localeCompare(a.data || '')).map((d) => `<tr data-act="editarDesp" data-i="${d._i}" class="clic">
      <td>${d.data ? dataBR(d.data).slice(0, 5) : ''}</td>
      <td><b>${esc(d.forn || d.desc || nomeCat(d.cat))}</b>${d.origem === 'planilha' ? ' <span class="tag">planilha</span>' : ''}<small>${esc(nomeCat(d.cat))}${d.itens && d.itens.length ? ' · ' + d.itens.map((i) => esc(i.mat)).join(', ') : (d.desc && d.forn ? ' · ' + esc(d.desc) : '')}</small></td>
      <td class="r">${brl(d.total)}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio">Nenhuma despesa lançada neste mês.</p>'}
    ${(M.despesasLegado || []).length ? `<details><summary class="mini">Despesas importadas da planilha (${brl(M.despesasLegado.reduce((a, d) => a + (Number(d.valor) || 0), 0))})</summary><table class="tab"><tbody>${M.despesasLegado.map((d) => `<tr><td>${esc(d.desc)}${d.obs ? `<small>${esc(d.obs)}</small>` : ''}</td><td class="r">${brl(d.valor)}</td></tr>`).join('')}</tbody></table></details>` : ''}
  </section>

  ${itens.length ? `<section class="card"><h3>Por material</h3>${barras(agrupar(itens, (i) => i.mat), (g) => `<small>${g.qtd ? `${fmtN(C.r2(g.qtd))} ${esc(g.un)} · ` : ''}${g.n} compra${g.n > 1 ? 's' : ''}</small>`)}</section>` : ''}
  ${lista.some((d) => d.forn) ? `<section class="card"><h3>Por fornecedor</h3>${barras(agrupar(lista.map((d) => ({ forn: d.forn, valor: d.total })), (x) => x.forn))}</section>` : ''}

  <section class="card"><h3>Cadastros</h3>
    <details><summary>Fornecedores <small>${S.cfg.fornecedores.length}</small></summary>
      ${S.cfg.fornecedores.map((f, i) => `<div class="linha"><input data-cad="fornecedores" data-i="${i}" data-k="nome" value="${esc(f.nome)}"><input data-cad="fornecedores" data-i="${i}" data-k="obs" value="${esc(f.obs || '')}" placeholder="Telefone, CNPJ…"><button class="x" data-act="delCad" data-cad="fornecedores" data-i="${i}">✕</button></div>`).join('')}
      <button class="btn link" data-act="addCad" data-cad="fornecedores">+ Fornecedor</button></details>
    <details><summary>Tipos de despesa <small>${S.cfg.categorias.length}</small></summary>
      ${S.cfg.categorias.map((c, i) => `<div class="linha"><input data-cad="categorias" data-i="${i}" data-k="nome" value="${esc(c.nome)}"><button class="x" data-act="delCad" data-cad="categorias" data-i="${i}">✕</button></div>`).join('')}
      <button class="btn link" data-act="addCad" data-cad="categorias">+ Tipo</button></details>
    <details><summary>Materiais <small>${S.cfg.materiais.length}</small></summary>
      ${S.cfg.materiais.map((m, i) => `<div class="linha"><input data-cad="materiais" data-i="${i}" data-k="nome" value="${esc(m.nome)}"><input data-cad="materiais" data-i="${i}" data-k="un" value="${esc(m.un || '')}" placeholder="un" style="max-width:4.5rem"><button class="x" data-act="delCad" data-cad="materiais" data-i="${i}">✕</button></div>`).join('')}
      <button class="btn link" data-act="addCad" data-cad="materiais">+ Material</button></details>
    <p class="mini">Fornecedores e materiais novos digitados numa despesa entram aqui sozinhos. Excluir do cadastro não apaga despesas já lançadas.</p>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Despesas');
}

function aprenderCadastros(d) {
  let mudou = false;
  if (d.forn && !S.cfg.fornecedores.some((f) => f.nome.toLowerCase() === d.forn.toLowerCase())) { S.cfg.fornecedores.push({ id: uid(), nome: d.forn }); mudou = true; }
  for (const it of d.itens || []) {
    if (!it.mat) continue;
    let m = S.cfg.materiais.find((x) => x.nome.toLowerCase() === it.mat.toLowerCase());
    if (!m) { m = { id: uid(), nome: it.mat }; S.cfg.materiais.push(m); mudou = true; }
    if (it.un && !m.un) { m.un = it.un; mudou = true; }
    if (it.valor && it.qtd) { const u = C.r2(it.valor / it.qtd); if (m.ultimo !== u) { m.ultimo = u; mudou = true; } }
  }
  S.cfg.fornecedores.sort((a, b) => a.nome.localeCompare(b.nome)); S.cfg.materiais.sort((a, b) => a.nome.localeCompare(b.nome));
  return mudou;
}

// ---------- TELA: Sulgás ----------
async function lavagensSulgas(iso) {
  const per = C.periodoSulgas(iso);
  const mks = [...new Set([mkDe(per.ini), mkDe(per.fim)])];
  for (const mk of mks) await mes(mk);
  const itens = [];
  for (const mk of mks) {
    const M = S.meses[mk];
    for (const s of M.sulgasLista || []) if (s.data >= per.ini && s.data <= per.fim) itens.push({ ...s, ticket: String(s.ticket || '').replace(/\.0+$/, ''), origem: 'planilha' });
    for (const [dd, dia] of Object.entries(M.dias)) {
      const di = `${mk}-${dd}`; if (di < per.ini || di > per.fim) continue;
      (dia.lav || []).forEach((l) => { if (l.t === 'sulgas') itens.push({ data: di, placa: l.placa || '', nome: l.mot || '', valor: l.v, ticket: l.ticket || '' }); });
      if (dia.sulgas && !(M.sulgasLista || []).some((s) => s.data === di)) for (let i = 0; i < dia.sulgas; i++) itens.push({ data: di, placa: '(sem placa)', valor: S.cfg.sulgasValor });
    }
  }
  itens.sort((a, b) => a.data.localeCompare(b.data) || String(a.ticket || '').localeCompare(String(b.ticket || '')));
  return { per, itens };
}

// ---------- Sulgás: fechamentos (da impressão anterior até a atual) ----------
const PRIMEIRO_INICIO_SULGAS = '2026-11-19'; // dia seguinte ao último período da planilha (19/10 a 18/11)
async function fechamentosSulgas() {
  if (!S.fechSul) S.fechSul = ((await S.store.get('sulgas', 'fechamentos')) || {}).lista || [];
  return S.fechSul;
}
async function salvarFechamentosSulgas() { await S.store.set('sulgas', 'fechamentos', { lista: S.fechSul }); }
// lavagens Sulgás lançadas no app ainda não incluídas em nenhum fechamento
async function sulgasEmAberto() {
  const fechs = await fechamentosSulgas();
  const ini = fechs.length ? fechs[fechs.length - 1].fim : PRIMEIRO_INICIO_SULGAS;
  const fim = hojeISO();
  const itens = [];
  for (const mk of A.mesesEntre(ini, fim)) {
    const M = await mes(mk);
    for (const [dd, dia] of Object.entries(M.dias)) {
      const di = `${mk}-${dd}`; if (di < ini || di > fim) continue;
      (dia.lav || []).forEach((l, i) => { if (l.t === 'sulgas' && !l.fat) itens.push({ data: di, placa: l.placa || '', nome: l.mot || motoristaDe(l.placa) || '', valor: l.v, ticket: l.ticket || '', ref: [mk, dd, i] }); });
    }
  }
  itens.sort((a, b) => a.data.localeCompare(b.data) || String(a.ticket).localeCompare(String(b.ticket)));
  return { ini, fim, itens };
}

async function telaSulgasPdf(ref) {
  let per, itens, titulo, fech = null;
  if (ref === 'aberto') { const ab = await sulgasEmAberto(); per = { ini: ab.ini, fim: ab.fim }; itens = ab.itens; titulo = 'PRÉVIA (período ainda não fechado)'; }
  else if (/^f/.test(ref)) { fech = (await fechamentosSulgas()).find((f) => f.id === ref); if (!fech) { $app.innerHTML = moldura('<div class="card">Fechamento não encontrado.</div>'); return; } per = { ini: fech.ini, fim: fech.fim }; itens = fech.itens; }
  else { ({ per, itens } = await lavagensSulgas(ref)); }
  const mot = (s) => s.nome || motoristaDe(s.placa) || '';
  const total = C.r2(itens.reduce((a, b) => a + (Number(b.valor) || 0), 0));
  const porValor = {}; for (const s of itens) { const k = C.r2(s.valor).toFixed(2); porValor[k] = (porValor[k] || 0) + 1; }
  const porPlaca = {}; for (const s of itens) { const k = s.placa || '—'; porPlaca[k] = porPlaca[k] || { n: 0, mot: mot(s) }; porPlaca[k].n++; }
  const voltar = fech || ref === 'aberto' ? '#/sulgas' : `#/sulgas/${per.ini}`;
  $app.innerHTML = `<div class="pdf-barra naoimprime"><a class="btn" href="${voltar}">‹ Voltar</a><button class="btn grande-inline" data-act="enviarPdf" disabled>📲 Enviar PDF</button><button class="btn" data-act="imprimir">🖨️</button></div>
    <p class="mini centro naoimprime">"Enviar PDF" abre o WhatsApp (ou outro app) com o arquivo já anexado. 🖨️ imprime.</p>
    <div class="pdf"><section class="pdf-pag">
      <header class="pdf-cab"><div class="pdf-marca"><img src="icons/logo.png" alt=""><div><b>ANITA PARKING ESTACIONAMENTO LTDA.</b><small>CNPJ 29.215.496/0001-00 · Porto Alegre/RS</small></div></div><div class="pdf-tit">Lavagens Sulgás<small>Período de ${dataBR(per.ini)} a ${dataBR(per.fim)}</small>${fech ? `<small>Fechamento nº ${fech.numero}</small>` : ''}${titulo ? `<small class="previa">${titulo}</small>` : ''}</div></header>
      <div class="pdf-resumo tres">
        <div><span>${itens.length}</span><small>lavagens no período</small></div>
        <div><span>${Object.keys(porPlaca).length}</span><small>veículos atendidos</small></div>
        <div class="tot"><span>${brl(total)}</span><small>valor a faturar</small></div>
      </div>
      <table class="pdf-tab"><thead><tr><th>#</th><th>Data</th><th>Ticket</th><th>Placa</th><th>Motorista / usuário</th><th style="text-align:right">Valor</th></tr></thead><tbody>
      ${itens.map((s, i) => `<tr><td>${i + 1}</td><td>${dataBR(s.data)}</td><td>${esc(s.ticket || '—')}</td><td><b>${esc(s.placa)}</b></td><td>${esc(mot(s))}</td><td style="text-align:right">${brl(s.valor)}</td></tr>`).join('')}
      <tr class="t"><td colspan="5">Total: ${Object.entries(porValor).map(([v, n]) => `${n} × ${brl(Number(v))}`).join(' + ')}</td><td style="text-align:right">${brl(total)}</td></tr>
      </tbody></table>
      <h4>Resumo por veículo</h4>
      <table class="pdf-tab"><thead><tr><th>Placa</th><th>Motorista / usuário</th><th style="text-align:right">Lavagens</th></tr></thead><tbody>
      ${Object.entries(porPlaca).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).map(([pl, x]) => `<tr><td><b>${esc(pl)}</b></td><td>${esc(x.mot)}</td><td style="text-align:right">${x.n}</td></tr>`).join('')}
      </tbody></table>
      <div class="pdf-assinatura">${S.cfg.assinatura ? `<img src="${S.cfg.assinatura}" alt="">` : '<div class="espaco"></div>'}<span><b>${esc(S.cfg.assinaturaNome || 'Alexandre Rosa')}</b><br>Responsável · Anita Parking Estacionamento</span></div>
      <p class="pdf-nota">${fech ? `Fechamento emitido em ${dataBR(fech.gerado.slice(0, 10))}. ` : `Gerado em ${dataBR(hojeISO())}. `}${fech || ref === 'aberto' ? 'Período: da impressão anterior até esta impressão.' : 'Período de faturamento do dia 19 ao dia 18 (planilha).'}</p>
    </section></div>`;
  document.title = `Lavagens Sulgás ${dataBR(per.ini).replace(/\//g, '-')} a ${dataBR(per.fim).replace(/\//g, '-')}`;
  window.scrollTo(0, 0);
  // gera já o arquivo PDF (o compartilhamento precisa acontecer logo depois do toque)
  S.pdfPronto = null;
  const nomeArq = `Lavagens Sulgas ${dataBR(per.ini).replace(/\//g, '-')} a ${dataBR(per.fim).replace(/\//g, '-')}.pdf`;
  S.pdfTexto = `Olá! Segue a relação das lavagens Sulgás de ${dataBR(per.ini)} a ${dataBR(per.fim)}: ${itens.length} lavagens, total ${brl(total)}. Anita Parking Estacionamento.`;
  pdfSulgas({ per, itens, fech, titulo, total, porValor, porPlaca, mot }).then((bytes) => {
    S.pdfPronto = new File([bytes], nomeArq, { type: 'application/pdf' });
    const b = document.querySelector('[data-act=enviarPdf]'); if (b) b.disabled = false;
  }).catch((e) => { const b = document.querySelector('[data-act=enviarPdf]'); if (b) b.textContent = 'PDF indisponível'; console.error(e); });
}
// PDF de verdade das lavagens Sulgás, montado no aparelho
async function pdfSulgas({ per, itens, fech, titulo, total, porValor, porPlaca, mot }) {
  const { PdfMini, jpegDe } = await PDFM();
  const d = new PdfMini(), M = 36, L = d.W - 2 * M, AZ = '#0a2540', CINZA = '#666666';
  let logo = null, ass = null;
  try { logo = await jpegDe('icons/logo.png', 240); } catch (e) { /* sem logo */ }
  try { if (S.cfg.assinatura) ass = await jpegDe(S.cfg.assinatura, 500); } catch (e) { /* sem assinatura */ }
  // cabeçalho
  if (logo) d.imagem(logo, M, 30, 50, 50);
  d.texto(M + 60, 50, 'ANITA PARKING ESTACIONAMENTO LTDA.', { tam: 11, negrito: true, cor: AZ });
  d.texto(M + 60, 64, 'CNPJ 29.215.496/0001-00 · Porto Alegre/RS', { tam: 8.5, cor: CINZA });
  d.texto(M + L, 46, 'Lavagens Sulgás', { tam: 16, negrito: true, cor: AZ, alinha: 'dir' });
  d.texto(M + L, 60, `Período de ${dataBR(per.ini)} a ${dataBR(per.fim)}`, { tam: 9, alinha: 'dir' });
  if (fech) d.texto(M + L, 72, `Fechamento nº ${fech.numero}`, { tam: 9, alinha: 'dir' });
  if (titulo) d.texto(M + L, 84, titulo, { tam: 8.5, negrito: true, cor: '#b42318', alinha: 'dir' });
  d.linha(M, 92, M + L, 92, { cor: '#f2b632', espessura: 2 });
  // resumo
  const caixas = [[String(itens.length), 'lavagens no período'], [String(Object.keys(porPlaca).length), 'veículos atendidos'], [brl(total), 'valor a faturar']];
  const cw = (L - 16) / 3;
  caixas.forEach(([v, r], i) => { const x = M + i * (cw + 8); d.retangulo(x, 102, cw, 42, { preenche: i === 2 ? '#0a2540' : '#f2f5f9' }); d.texto(x + cw / 2, 122, v, { tam: 15, negrito: true, cor: i === 2 ? '#ffffff' : AZ, alinha: 'centro' }); d.texto(x + cw / 2, 136, r, { tam: 8, cor: i === 2 ? '#dddddd' : CINZA, alinha: 'centro' }); });
  // tabela genérica com quebra de página
  let y = 160;
  const tabela = (cols, linhas, rodape) => {
    const cab = () => { d.retangulo(M, y, L, 17, { preenche: AZ }); let x = M; for (const c of cols) { d.texto(c.dir ? x + c.w - 4 : x + 4, y + 12, c.t, { tam: 8.5, negrito: true, cor: '#ffffff', alinha: c.dir ? 'dir' : 'esq' }); x += c.w; } y += 17; };
    cab();
    linhas.forEach((ln, i) => {
      if (y > d.H - 60) { d.novaPagina(); y = 40; cab(); }
      if (i % 2) d.retangulo(M, y, L, 15, { preenche: '#f4f6f9' });
      let x = M; ln.forEach((v, j) => { const c = cols[j]; d.texto(c.dir ? x + c.w - 4 : x + 4, y + 11, d.caber(v, c.w - 8, 8.5, c.neg), { tam: 8.5, negrito: c.neg, alinha: c.dir ? 'dir' : 'esq' }); x += c.w; });
      y += 15;
    });
    if (rodape) { if (y > d.H - 60) { d.novaPagina(); y = 40; } d.linha(M, y, M + L, y, { cor: AZ, espessura: 1 }); d.texto(M + 4, y + 13, d.caber(rodape[0], L - 90, 8.5, true), { tam: 8.5, negrito: true }); d.texto(M + L - 4, y + 13, rodape[1], { tam: 9.5, negrito: true, alinha: 'dir' }); y += 20; }
  };
  const resto = L - 22 - 62 - 66 - 66 - 72;
  tabela([{ t: '#', w: 22 }, { t: 'Data', w: 62 }, { t: 'Ticket', w: 66 }, { t: 'Placa', w: 66, neg: true }, { t: 'Motorista / usuário', w: resto }, { t: 'Valor', w: 72, dir: true }],
    itens.map((s2, i) => [String(i + 1), dataBR(s2.data), s2.ticket || '—', s2.placa || '', mot(s2), brl(s2.valor)]),
    ['Total: ' + Object.entries(porValor).map(([v, n]) => `${n} × ${brl(Number(v))}`).join(' + '), brl(total)]);
  // resumo por veículo
  y += 8; if (y > d.H - 100) { d.novaPagina(); y = 40; }
  d.texto(M, y + 10, 'Resumo por veículo', { tam: 10.5, negrito: true, cor: AZ }); y += 18;
  tabela([{ t: 'Placa', w: 90, neg: true }, { t: 'Motorista / usuário', w: L - 90 - 80 }, { t: 'Lavagens', w: 80, dir: true }],
    Object.entries(porPlaca).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).map(([pl, x]) => [pl, x.mot || '', String(x.n)]));
  // assinatura
  if (y > d.H - 120) { d.novaPagina(); y = 40; }
  y += 24;
  if (ass) { const h = 42, w = Math.min(180, (ass.w / ass.h) * h); d.imagem(ass, M + L - 200 + (200 - w) / 2, y, w, h); }
  y += 46; d.linha(M + L - 200, y, M + L, y, { cor: '#333333', espessura: 0.8 });
  d.texto(M + L - 100, y + 12, S.cfg.assinaturaNome || 'Alexandre Rosa', { tam: 9, negrito: true, alinha: 'centro' });
  d.texto(M + L - 100, y + 24, 'Responsável · Anita Parking Estacionamento', { tam: 8, cor: CINZA, alinha: 'centro' });
  d.texto(M, d.H - 28, `${fech ? `Fechamento emitido em ${dataBR(fech.gerado.slice(0, 10))}.` : `Gerado em ${dataBR(hojeISO())}.`} Período: da impressão anterior até esta impressão.`, { tam: 7.5, cor: CINZA });
  return d.gerar();
}

function blocoFrota() {
  return `<section class="card"><h3>Frota Sulgás <small>${S.frota.length} veículos</small></h3>
    <details><summary>Ver / editar frota</summary>
    <table class="tab"><tbody>${S.frota.map((v, i) => `<tr><td>${esc(v.placa)}</td><td><small>${esc(v.modelo || '')}</small></td><td><small>${esc(v.nome || '')}</small></td><td><button class="x" data-act="delVeic" data-i="${i}">✕</button></td></tr>`).join('')}</tbody></table>
    <form class="linha" id="fVeic"><input name="placa" placeholder="Placa" required autocapitalize="characters" style="max-width:6.5rem"><input name="modelo" placeholder="Modelo" style="max-width:6rem"><input name="nome" placeholder="Usuário"><button class="btn">+</button></form>
    </details></section>`;
}
function ligarFormFrota(depois) {
  const f = document.getElementById('fVeic'); if (!f) return;
  f.onsubmit = async (ev) => {
    ev.preventDefault(); const fd = new FormData(f);
    S.frota.push({ placa: fd.get('placa').toUpperCase().trim(), modelo: fd.get('modelo').trim(), nome: fd.get('nome').trim() });
    await salvarFrota(); depois();
  };
}

async function telaSulgasAberto() {
  S.nfPrefill = null;
  const { ini, fim, itens } = await sulgasEmAberto();
  const fechs = await fechamentosSulgas();
  const nfsSul = {}; await Promise.all(fechs.filter((f) => f.nfId).map(async (f) => { try { const n = await S.store.get('nfs', f.nfId); if (n) nfsSul[f.nfId] = { id: f.nfId, ...n }; } catch (e) { /* sem acesso */ } }));
  const botaoNF = (f) => {
    const n = f.nfId && nfsSul[f.nfId];
    if (n && n.status !== 'cancelada') return n.status === 'pendente' ? '<button class="btn mini" disabled>⏳ NF solicitada</button>' : `<button class="btn mini" disabled>✅ NF emitida</button>${n.nf ? ` <a class="tag" href="#/nfs" title="ver no painel de notas">ver</a>` : ''}`;
    return S.leitura ? '' : `<button class="btn mini" data-act="sulNF" data-id="${f.id}">🧾 Solicitar NF</button>`;
  };
  const total = C.r2(itens.reduce((a, b) => a + (Number(b.valor) || 0), 0));
  const corpo = `
  <div class="kpis"><div class="kpi"><small>Em aberto desde ${dataBR(ini).slice(0, 5)}</small><b>${itens.length} lavagens</b></div><div class="kpi"><small>Valor a faturar</small><b>${brl(total)}</b></div></div>
  <section class="card"><h3>Período em aberto <small>${dataBR(ini)} a hoje</small></h3>
    ${itens.length ? `<table class="tab"><thead><tr><th>Data</th><th>Ticket</th><th>Placa</th><th>Usuário</th><th>Valor</th></tr></thead><tbody>
    ${itens.map((x) => `<tr data-href="#/hoje/${x.data}"><td>${dataBR(x.data).slice(0, 5)}</td><td><small>${esc(x.ticket || '—')}</small></td><td>${esc(x.placa)}</td><td><small>${esc(x.nome)}</small></td><td>${brl(x.valor)}</td></tr>`).join('')}</tbody></table>
    <div class="linha"><button class="btn pdfbtn" data-act="fecharSulgas">📄 Fechar período e gerar PDF</button><a class="btn link" href="#/sulgaspdf/aberto">ver prévia</a><button class="btn link" data-act="copiarSulgasAberto">copiar lista</button></div>
    <p class="mini">Ao fechar, estas ${itens.length} lavagens ficam marcadas como cobradas e o próximo período começa a partir de hoje.</p>`
    : '<p class="vazio">Nenhuma lavagem Sulgás em aberto.</p>'}
  </section>
  <section class="card"><h3>Fechamentos anteriores</h3>
    ${fechs.length ? `<table class="tab"><thead><tr><th>Nº</th><th>Período</th><th>Lavagens</th><th>Total</th><th></th></tr></thead><tbody>
    ${[...fechs].reverse().map((f, i) => `<tr><td>${f.numero}</td><td>${dataBR(f.ini).slice(0, 5)} a ${dataBR(f.fim).slice(0, 5)}<small>${f.fim.slice(0, 4)}</small></td><td>${f.itens.length}</td><td>${brl(f.total)}</td><td><a class="tag" href="#/sulgaspdf/${f.id}">PDF</a> ${botaoNF(f)}${i === 0 && !f.nfId ? ` <button class="btn link mini perigo" data-act="desfazerSulgas" data-id="${f.id}">desfazer</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mini">Nenhum fechamento ainda. O primeiro vai de 19/11/2026 (depois do último período da planilha) até a data em que você imprimir.</p>'}
    <a class="btn link" href="#/sulgas/2026-11-18">Consultar períodos antigos da planilha (19 a 18)</a>
  </section>
  ${blocoFrota()}`;
  $app.innerHTML = moldura(corpo, 'Contrato Sulgás');
  S.ctxSul = { iso: hojeISO(), itens, per: { ini, fim } };
  ligarFormFrota(() => telaSulgasAberto());
}

async function telaSulgas(iso) {
  const { per, itens } = await lavagensSulgas(iso);
  const nomeDe = (pl) => { const v = veiculo(pl); return v ? `${v.nome || ''} ${v.modelo ? '· ' + v.modelo : ''}` : ''; };
  const total = itens.reduce((a, b) => a + (Number(b.valor) || 0), 0);
  const corpo = `
  <div class="navdata"><a class="btn ic" href="#/sulgas/${somaDias(per.ini, -1)}">‹</a><b class="titmes semcap">${dataBR(per.ini).slice(0, 5)} a ${dataBR(per.fim)}</b><a class="btn ic" href="#/sulgas/${somaDias(per.fim, 1)}">›</a></div>
  <a class="hojelink" href="#/sulgas">← voltar ao período em aberto</a>
  <p class="mini centro">Consulta pelos períodos antigos da planilha (19 a 18).</p>
  <div class="kpis"><div class="kpi"><small>Lavagens no período</small><b>${itens.length}</b></div><div class="kpi"><small>Valor a faturar</small><b>${brl(total)}</b></div></div>
  <section class="card"><h3>Lavagens Sulgás</h3>
    ${itens.length ? `<table class="tab"><thead><tr><th>Data</th><th>Ticket</th><th>Placa</th><th>Usuário</th><th>Valor</th></tr></thead><tbody>
    ${itens.map((s) => `<tr data-href="#/hoje/${s.data}"><td>${dataBR(s.data).slice(0, 5)}</td><td><small>${esc(s.ticket || '—')}</small></td><td>${esc(s.placa)}</td><td><small>${esc(s.nome || nomeDe(s.placa))}</small></td><td>${brl(s.valor)}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio">Nenhuma lavagem Sulgás neste período.</p>'}
    <div class="linha">${itens.length ? `<a class="btn pdfbtn" href="#/sulgaspdf/${per.ini}">📄 PDF para imprimir</a>` : ''}<button class="btn link" data-act="copiarSulgas">Copiar lista para enviar</button></div>
  </section>
  ${blocoFrota()}`;
  $app.innerHTML = moldura(corpo, 'Contrato Sulgás');
  S.ctxSul = { iso, itens, per };
  ligarFormFrota(() => telaSulgas(iso));
}

// ---------- TELA: ajustes ----------
async function telaAjustes() {
  const c = S.cfg;
  const u = S.store.usuario();
  const corpo = `
  <section class="card"><h3>Banco de dados</h3>
    ${S.store.modo === 'firebase'
      ? `<p>Conectado ao Firebase <b>${esc((lerConfigFirebase() || {}).projectId)}</b> como <b>${esc(u && u.email)}</b>.</p>
         <div class="linha"><button class="btn" data-act="sair">Sair</button><button class="btn link" data-act="desconectar">Desconectar este aparelho</button></div>
         <details class="livre"><summary>Trocar minha senha</summary>
           <form id="fMinhaSenha" class="linha livre"><input type="password" name="senha" minlength="6" required autocomplete="new-password" placeholder="nova senha (6+)"><input type="password" name="senha2" minlength="6" required autocomplete="new-password" placeholder="repita a nova senha"><button class="btn senha-ok">Trocar senha</button></form>
         </details>`
      : `<p><b>Modo local:</b> os dados ficam só neste aparelho. Toque abaixo para voltar a usar o banco na nuvem.</p>
         <button class="btn" data-act="voltarFirebase">Conectar ao Firebase do estacionamento</button>
         <details><summary class="mini">Usar outro projeto Firebase</summary>
         <textarea id="fbcfg" rows="5" placeholder="const firebaseConfig = { apiKey: ..., projectId: ... }"></textarea>
         <button class="btn" data-act="conectar">Conectar</button></details>`}
  </section>

  ${S.socio || S.store.modo !== 'firebase' ? '' : '<section class="card" id="cardSeguranca"><h3>🔒 Segurança do acesso</h3><div class="mini">Carregando…</div></section>'}
  ${S.socio ? `<section class="card"><h3>Seu acesso</h3><p>${S.leitura ? '👁 Você pode <b>ver</b> tudo no app, mas não alterar. Para editar, peça ao Alexandre.' : '✏️ Você pode ver e editar.'}</p><p class="mini">O PDF de pagamento do dia 1º fica em Equipe → quadro "Pagamento" → "📄 PDF para o financeiro".</p></section>` : `<section class="card" id="cardSocios"><h3>Sócios <small>acesso para ver o app; editar só se você liberar</small></h3><div id="listaSocios" class="mini">Carregando…</div>
    <form id="fSocio" class="linha"><input name="nome" placeholder="nome" required><input name="email" type="email" placeholder="e-mail" required><input name="senha" placeholder="senha (6+)" minlength="6" required><button class="btn">Cadastrar sócio</button></form>
    <p class="mini">O sócio entra no mesmo endereço do app com o e-mail e a senha. Depois de cadastrar o primeiro sócio, publique de novo as regras do Firebase (Equipe → Ponto e acesso da equipe → Regras).</p></section>`}
  <form class="card" id="fRegras">
    <h3>Regras de premiação</h3>
    <label>Início da vigência do regulamento novo<input type="date" name="vigencia" value="${c.vigencia}"></label>
    <p class="mini">Dias antes desta data usam a regra antiga (prêmio importado da planilha).</p>
    <h4>Prêmio diário (segunda a sexta)</h4>
    ${c.faixasDia.map((f, i) => `<div class="linha"><input name="fdNome${i}" value="${esc(f.nome)}" style="max-width:6rem"><label class="inl">a partir de<input name="fdMin${i}" inputmode="numeric" value="${f.min}"></label><label class="inl">carros<input name="fdPct${i}" inputmode="decimal" value="${fmtN(f.pct)}">%</label></div>`).join('')}
    <h4>Sábado</h4>
    <div class="linha"><label class="inl">a partir de<input name="sabMin" inputmode="numeric" value="${c.sabadoMin}"></label><label class="inl">carros<input name="sabPct" inputmode="decimal" value="${fmtN(c.sabadoPct)}">%</label></div>
    <h4>Bônus mensal (valor fixo por pessoa)</h4>
    ${c.faixasMes.map((f, i) => `<div class="linha"><label class="inl">a partir de<input name="fmMin${i}" inputmode="numeric" value="${f.min}"></label><label class="inl">carros R$<input name="fmVal${i}" inputmode="decimal" value="${fmtN(f.valor)}"></label></div>`).join('')}
    <label>Presença mínima para o bônus (%)<input name="presencaMin" inputmode="numeric" value="${c.presencaMin}"></label>
    <h4>Regra antiga (até a vigência)</h4>
    ${(() => { const ra = { ...C.ANTIGA_PADRAO, ...(c.regraAntiga || {}) }; return `<div class="linha"><label class="inl"><input name="raPct" inputmode="decimal" value="${fmtN(ra.pctMin)}">% até</label><label class="inl"><input name="raLim" inputmode="numeric" value="${ra.limite}"> pagas; acima, % = nº de pagas</label></div>
    <div class="linha"><label class="inl">Sulgás: R$<input name="raSulBase" inputmode="decimal" value="${fmtN(ra.sulgasBase)}"></label><label class="inl">×<input name="raSulPct" inputmode="decimal" value="${fmtN(ra.sulgasPct)}">%</label></div>`; })()}
    <h4>Outros</h4>
    <div class="grade2">
      <label>Valor por lavagem Sulgás<input name="sulgasValor" inputmode="decimal" value="${fmtN(c.sulgasValor)}"></label>
      <label>Imposto (% s/ faturamento declarado)<input name="impostoPct" inputmode="decimal" value="${fmtN(c.impostoPct)}"></label>
      <label>Meta diária da equipe (carros)<input name="metaDia" inputmode="numeric" value="${c.metaDia}"></label>
    </div>
    <button class="btn grande">Salvar regras</button>
  </form>

  <section class="card"><h3>Convênio de sábados e feriados</h3>
    ${(() => { const c = cfgConv(); return `<div class="grade2">
      <label>Nome do convênio<input data-conv="nome" value="${esc(c.nome)}"></label>
      <label>Texto na "Tabela de Preço"<input data-conv="filtro" value="${esc(c.filtro)}"></label>
      <label>Valor por dia (R$)<input data-conv="valorDia" inputmode="decimal" value="${fmtN(c.valorDia)}"></label>
      <label>Vagas simultâneas incluídas<input data-conv="vagas" inputmode="numeric" value="${c.vagas}"></label>
      <label>Valor por carro extra (R$)<input data-conv="valorExtra" inputmode="decimal" value="${fmtN(c.valorExtra)}"></label>
      <label>Período do convênio: início<input type="time" data-conv="inicio" value="${esc(c.inicio)}"></label>
      <label>Período do convênio: fim<input type="time" data-conv="fechamento" value="${esc(c.fechamento)}"></label>
    </div>
    <label>Como contar os carros extras<select data-conv="regra">${Object.entries(V.REGRAS).map(([k, n]) => `<option value="${k}" ${c.regra === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <p class="mini">Dias já calculados mantêm os valores da época. Num dia, use "Recalcular" para aplicar os novos.</p>`; })()}
  </section>

  <section class="card"><h3>Campos do caixa do dia</h3>
    <p class="mini">Renomeie, inclua ou tire campos. "Por nome" abre a lista de quem pagou (ex.: mensalistas, convênios). Campos tirados somem do caixa, mas os valores antigos continuam no histórico.</p>
    ${c.pagamentos.filter((x) => x.ativo !== false).map((x, i) => `<div class="linha campo-cx"><input data-campo-cx="${x.k}" data-k="nome" value="${esc(x.nome)}"><label class="chk mini"><input type="checkbox" data-campo-cx="${x.k}" data-k="detalhar" ${x.detalhar ? 'checked' : ''}> por nome</label>${i ? `<button class="x" data-act="subirCampo" data-k="${x.k}" title="subir">↑</button>` : ''}<button class="x" data-act="offCampo" data-k="${x.k}" title="tirar do caixa">✕</button></div>`).join('')}
    <button class="btn link" data-act="addCampo">+ Novo campo</button>
    ${c.pagamentos.some((x) => x.ativo === false) ? `<details><summary class="mini">Campos tirados do caixa</summary>${c.pagamentos.filter((x) => x.ativo === false).map((x) => `<div class="linha"><span style="flex:1">${esc(x.nome)}</span><button class="btn link" data-act="onCampo" data-k="${x.k}">voltar para o caixa</button></div>`).join('')}</details>` : ''}
  </section>

  <section class="card"><h3>Botões de preço das lavagens</h3>
    <p class="mini">Dê nomes (ex.: “Completa SUV”) para lançar mais rápido.</p>
    ${c.precos.map((p, i) => [p, i]).sort((a, b) => (Number(a[0].valor) || 0) - (Number(b[0].valor) || 0)).map(([p, i]) => `<div class="linha"><input data-preco="${i}" data-k="nome" value="${esc(p.nome)}"><input data-preco="${i}" data-k="valor" inputmode="decimal" value="${fmtN(p.valor)}" style="max-width:6rem"><button class="x" data-act="delPreco" data-i="${i}">✕</button></div>`).join('')}
    <button class="btn link" data-act="addPreco">+ Novo preço</button>
  </section>

  <section class="card"><h3>Despesas fixas do mês</h3>
    <p class="mini">Viram um botão no painel do mês para lançar tudo de uma vez.</p>
    ${(c.despesasFixas || []).map((d, i) => `<div class="fixa"><div class="linha"><input data-fixa="${i}" data-k="desc" value="${esc(d.desc)}"><input data-fixa="${i}" data-k="valor" inputmode="decimal" value="${fmtN(d.valor)}" style="max-width:6rem"><button class="x" data-act="delFixa" data-i="${i}">✕</button></div>
      <select data-fixa="${i}" data-k="cat">${c.categorias.map((ct) => `<option value="${ct.id}" ${catFixa(d) === ct.id ? 'selected' : ''}>${esc(ct.nome)}</option>`).join('')}</select></div>`).join('')}
    <button class="btn link" data-act="addFixa">+ Nova despesa fixa</button>
  </section>

  <section class="card"><h3>Assinatura nos relatórios</h3>
    ${c.assinatura ? `<div class="assin-prev"><img src="${c.assinatura}" alt="assinatura"><small>${esc(c.assinaturaNome || 'Alexandre Rosa')} · Responsável</small></div>` : '<p class="mini">Nenhuma assinatura cadastrada.</p>'}
    <label>Nome abaixo da assinatura<input data-assin-nome value="${esc(c.assinaturaNome || 'Alexandre Rosa')}"></label>
    <div class="linha"><label class="btn arquivo">${c.assinatura ? 'Trocar imagem' : 'Enviar imagem da assinatura'}<input type="file" id="assinArq" accept="image/*" hidden></label>${c.assinatura ? '<button class="btn link perigo" data-act="assinRemover">remover</button>' : ''}</div>
    <p class="mini">Foto ou desenho da assinatura em fundo branco. O app limpa o fundo e recorta. Fica guardada só no seu Firebase (não vai para o GitHub) e aparece no PDF da Sulgás.</p>
  </section>

  <section class="card"><h3>Backup em Excel</h3>
    <p class="mini">Planilha completa: resumo mensal, caixa diário, lavagens, mensalistas, despesas, folha, funcionários e Sulgás.</p>
    <div class="linha"><button class="btn" data-act="excelBaixar">⬇️ Baixar Excel</button><button class="btn" data-act="excelEnviar">✉️ Enviar por e-mail</button></div>
    <p class="mini">Envio automático: todo <b>dia 15</b> para <b>${EMAIL_BACKUP}</b> (pelo GitHub).</p>
  </section>

  <section class="card"><h3>Dados</h3>
    <label class="btn arquivo">Importar histórico (.json)<input type="file" accept=".json,application/json" id="fImport" hidden></label>
    <button class="btn" data-act="exportar">Baixar backup (.json)</button>
    <p class="mini">Versão ${VERSAO} · <a href="./atualizar.html">forçar atualização</a></p>
  </section>`;
  $app.innerHTML = moldura(corpo, 'Ajustes');
  const fms = document.getElementById('fMinhaSenha');
  if (fms) fms.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fms), a = String(fd.get('senha')), b = String(fd.get('senha2'));
    if (a !== b) return toast('As duas senhas não são iguais', true);
    try { await S.store.au.updatePassword(S.store.user, a); toast('Senha trocada. Use a nova senha no próximo login.'); fms.reset(); }
    catch (e) { toast(/recent-login/.test(e.code || '') ? 'Por segurança, saia, entre de novo e troque a senha logo em seguida.' : 'Não consegui trocar: ' + e.message, true); }
  };
  if (!S.socio) { montarSocios(); montarSeguranca(); }

  document.getElementById('fRegras').onsubmit = async (ev) => {
    ev.preventDefault(); const fd = new FormData(ev.target);
    c.vigencia = fd.get('vigencia');
    c.faixasDia = c.faixasDia.map((f, i) => ({ nome: fd.get('fdNome' + i), min: num(fd.get('fdMin' + i)), pct: num(fd.get('fdPct' + i)) }));
    c.sabadoMin = num(fd.get('sabMin')); c.sabadoPct = num(fd.get('sabPct'));
    c.faixasMes = c.faixasMes.map((f, i) => ({ min: num(fd.get('fmMin' + i)), valor: num(fd.get('fmVal' + i)) }));
    for (const k of ['presencaMin', 'sulgasValor', 'impostoPct', 'metaDia']) c[k] = num(fd.get(k));
    c.regraAntiga = { pctMin: num(fd.get('raPct')), limite: num(fd.get('raLim')), sulgasBase: num(fd.get('raSulBase')), sulgasPct: num(fd.get('raSulPct')) };
    await salvarCfg(); toast('Regras salvas');
  };
  document.getElementById('fImport').onchange = (ev) => importar(ev.target.files[0]);
}

async function importar(file) {
  if (!file) return;
  let h; try { h = JSON.parse(await file.text()); } catch { return toast('Arquivo inválido', true); }
  if (h.tipo !== 'estacionamento-anita-historico' && h.tipo !== 'estacionamento-anita-backup') return toast('Este arquivo não é do app', true);
  if (!confirm(`Importar ${Object.keys(h.meses || {}).length} meses, ${(h.funcionarios || []).length} funcionários e ${(h.frota || []).length} veículos? Dias já lançados no app são mantidos.`)) return;
  status('Importando…');
  try {
    const temCfg = await S.store.get('config', 'app');
    if (h.config && (!temCfg || h.tipo === 'estacionamento-anita-backup')) await S.store.set('config', 'app', h.config);
    for (const f of h.funcionarios || []) if (h.tipo === 'estacionamento-anita-backup' || !S.funcs.find((x) => x.id === f.id)) await S.store.set('funcionarios', f.id, f);
    if ((h.frota || []).length) {
      const atualFrota = ((await S.store.get('frota', 'lista')) || {}).veiculos || [];
      const np = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const mescla = h.tipo === 'estacionamento-anita-backup' ? h.frota : [...atualFrota, ...h.frota.filter((v) => !atualFrota.some((a) => np(a.placa) === np(v.placa)))];
      await S.store.set('frota', 'lista', { veiculos: mescla });
    }
    let i = 0; const ks = Object.keys(h.meses || {});
    for (const mk of ks) {
      const atual = (await S.store.get('meses', mk)) || { dias: {} };
      const novo = h.meses[mk];
      const dias = { ...(novo.dias || {}) };
      for (const [dd, d] of Object.entries(atual.dias || {})) {
        if (!d.legado || h.tipo === 'estacionamento-anita-backup') { // preserva o que foi lançado no app
          const nv = (novo.dias || {})[dd];
          if (nv && nv.precos && !d.precos && Number(d.valor || 0) === Number(nv.valor || 0)) d.precos = nv.precos;
          dias[dd] = d;
        }
      }
      await S.store.set('meses', mk, { ...novo, ...atual, ...(h.tipo === 'estacionamento-anita-backup' ? novo : {}), dias, folhaLegado: novo.folhaLegado || atual.folhaLegado, despesasLegado: novo.despesasLegado || atual.despesasLegado, sulgasLista: novo.sulgasLista || atual.sulgasLista });
      status(`Importando ${++i}/${ks.length}`);
    }
    if (h.tipo === 'estacionamento-anita-backup') for (const c of ['valoresReais', 'contas', 'extrato']) for (const { id, ...d } of h[c] || []) await S.store.set(c, id, d);
    await carregarBase(); toast('Histórico importado!'); status('Salvo ✓'); location.hash = '#/mes/' + mkDe(hojeISO()); rotear();
  } catch (e) { toast('Falha ao importar: ' + e.message, true); }
}

// assinatura: fundo branco vira transparente, traço engrossado, recorte e altura fixa
async function processarAssinatura(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Imagem inválida')); i.src = URL.createObjectURL(file); });
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const W = Math.round(img.width * k), H = Math.round(img.height * k);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); cx.drawImage(img, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;
  const a = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) { const lum = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]; const v = 255 - lum; a[i] = v < 50 ? 0 : Math.min(255, (v - 50) * 2.5); }
  const g = new Uint8ClampedArray(W * H); // engrossa (máximo 3×3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < H && xx >= 0 && xx < W && a[yy * W + xx] > m) m = a[yy * W + xx]; } g[y * W + x] = m; }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y * W + x] > 90) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('Não encontrei a assinatura na imagem');
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const tmp = document.createElement('canvas'); tmp.width = cw; tmp.height = ch;
  const tc = tmp.getContext('2d'), out = tc.createImageData(cw, ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const o = (y * cw + x) * 4; out.data[o] = 17; out.data[o + 1] = 24; out.data[o + 2] = 39; out.data[o + 3] = g[(y + y0) * W + x + x0]; }
  tc.putImageData(out, 0, 0);
  const fh = 200, fw = Math.round(cw * fh / ch);
  const fin = document.createElement('canvas'); fin.width = fw; fin.height = fh;
  const fc = fin.getContext('2d'); fc.imageSmoothingQuality = 'high'; fc.drawImage(tmp, 0, 0, fw, fh);
  return fin.toDataURL('image/png');
}

async function gerarExcel() {
  status('Gerando Excel…');
  const meses = {};
  for (const m of await S.store.list('meses')) { const { id, ...r } = m; meses[id] = S.meses[id] || r; migrarDespesasPlanilha(id, meses[id]); }
  const bytes = montarPlanilha({ cfg: S.cfg, funcs: S.funcs, frota: S.frota, meses });
  status('');
  return new File([bytes], nomeArquivoBackup(hojeISO()), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function baixarArquivo(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function excelEnviar() {
  const file = await gerarExcel();
  const assunto = `Backup Estacionamento Anita ${dataBR(hojeISO())}`;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: assunto, text: `${assunto} (enviar para ${EMAIL_BACKUP})` }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  baixarArquivo(file);
  toast('Excel baixado. Anexe no e-mail que vai abrir.');
  setTimeout(() => { location.href = `mailto:${EMAIL_BACKUP}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent('Backup em anexo (' + file.name + ').')}`; }, 800);
}

async function exportar() {
  const meses = {};
  for (const m of await S.store.list('meses')) { const { id, ...r } = m; meses[id] = r; }
  const out = { tipo: 'estacionamento-anita-backup', versao: 1, gerado: new Date().toISOString(), config: S.cfg, funcionarios: S.funcs, frota: S.frota, meses };
  for (const c of ['valoresReais', 'contas', 'extrato']) out[c] = await S.store.list(c).catch(() => []);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
  a.download = `backup-anita-${hojeISO()}.json`; a.click();
}

CT.ligar({ S, $app, esc, brl, num, fmtN, dataBR, hojeISO, somaMes, nomeMes, toast, moldura, mes, gravarMes, uid, nomeCat, telaDespesas, molduraNF });

// ---------- eventos (delegação) ----------
$app.addEventListener('click', async (ev) => {
  const anc = ev.target.closest('tr[data-ancora]'); if (anc) { const alvo = document.getElementById(anc.dataset.ancora); if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const tr = ev.target.closest('tr[data-href]'); if (tr && !ev.target.closest('button,input')) { location.hash = tr.dataset.href; return; }
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act;
  if (act === 'irData' || act === 'feriado') return;
  if (S.leitura && !ACOES_LIVRES.has(act)) { toast('Seu acesso é só de visualização', true); return; }
  if (await CT.acao(act, el)) return;
  const ctx = S.ctxDia;
  switch (act) {
    case 'tipo': S.tipoSel = el.dataset.t; telaDia(ctx.iso); break;
    case 'escSab': {
      const ce = cfgEscala(), l = new Set(ce.sabados[el.dataset.sab] || []);
      l.has(el.dataset.id) ? l.delete(el.dataset.id) : l.add(el.dataset.id);
      ce.sabados[el.dataset.sab] = [...l]; S.cfg.escala = ce; await salvarCfg(); agendarPortal(); redesenhar(() => telaEscala(S.ctxEscala)); break;
    }
    case 'escFechado': {
      const ce = cfgEscala(), dia = el.dataset.dia, ehSab = new Date(dia + 'T12:00').getDay() === 6;
      const tinha = ce.sabados[dia] || [];
      let aviso = '';
      if (ce.fechados[dia]) {
        delete ce.fechados[dia];
        // sábado reaberto: entra de novo no rodízio, reorganizando dali em diante
        if (ehSab) aviso = reorganizarSabados(ce, dia);
      } else {
        ce.fechados[dia] = true; delete ce.sabados[dia];
        // sábado que não vai abrir: quem estava escalado não perde a vez; o rodízio se refaz a partir do próximo sábado
        if (ehSab && tinha.length) aviso = reorganizarSabados(ce, E.addDias(dia, 1));
      }
      S.cfg.escala = ce; await salvarCfg(); agendarPortal();
      if (aviso) toast(aviso);
      redesenhar(() => telaEscala(S.ctxEscala)); break;
    }
    case 'removerSocio': if (confirm(`Remover o acesso de ${el.dataset.email}?`)) { await S.store.del('socios', el.dataset.email); toast('Acesso removido'); montarSocios(); } break;
    case 'extraTudo': await definirExtra(el.dataset.f, el.dataset.dia, Number(el.dataset.max) || 0); break;
    case 'ferDel': if (confirm('Apagar estas férias?')) { const f = S.funcs.find((x) => x.id === el.dataset.f); f.ferias = (f.ferias || []).filter((v) => v.id !== el.dataset.id); await salvarFunc(f); agendarPortal(); telaFerias(); } break;
    case 'escAjustar42': {
      if (!confirm('Ajustar os horários de seg a sex de cada funcionário para 8h24 de trabalho (42h na semana)? Quem fecha o estacionamento entra mais tarde; os demais saem mais cedo. Você pode corrigir na ficha depois.')) break;
      const ce = cfgEscala(); let n = 0;
      for (const f of S.funcs.filter((x) => x.ativo !== false)) {
        const dias = JSON.parse(JSON.stringify(E.diasDoCadastro(f.horario))); let mudou = false;
        for (let d = 1; d <= 5; d++) {
          const x = dias[d], t = E.turno(x); if (!t || t.trab <= 504) continue;
          const corta = t.trab - 504, fn = E.funcionamento(ce, d);
          if (fn && t.s >= fn[1]) x.e = E.mh(t.e + corta); else x.s = E.mh(t.s - corta);
          mudou = true;
        }
        if (mudou) { f.horario = { ...(f.horario || {}), dias }; await salvarFunc(f); n++; }
      }
      agendarPortal(); toast(n ? `Horários ajustados para ${n} funcionário(s)` : 'Ninguém passava de 8h24 por dia'); telaEscala(S.ctxEscala); break;
    }
    case 'calDia': {
      const dia = el.dataset.dia, cf = S.calFer;
      if (cf && !S.leitura) {
        // modo férias: primeiro toque = início, segundo = fim; um terceiro recomeça
        if (!cf.ini || cf.fim) { cf.ini = dia; cf.fim = null; } else if (dia < cf.ini) { cf.fim = cf.ini; cf.ini = dia; } else cf.fim = dia;
      } else S.calDia = dia;
      telaCalendario(location.hash.split('/')[2] || dia.slice(0, 7)); break;
    }
    case 'calFerIni': S.calFer = { ini: null, fim: null, quem: null }; telaCalendario(location.hash.split('/')[2] || mkDe(hojeISO())); break;
    case 'calFerCancelar': S.calFer = null; telaCalendario(location.hash.split('/')[2] || mkDe(hojeISO())); break;
    case 'calFerQuem': {
      const cf = S.calFer; if (!cf) break;
      const c = document.getElementById('calFerCobre'), fo = document.getElementById('calFerForma');
      if (fo) cf.forma = fo.value;
      cf.quem = el.dataset.id; cf.cobre = undefined; if (c && c.dataset.mexeu) cf.cobre = c.value;
      telaCalendario(location.hash.split('/')[2] || mkDe(hojeISO())); break;
    }
    case 'calFerSalvar': {
      const cf = S.calFer; if (!cf || !cf.ini || !cf.quem) break;
      const ini = cf.ini, fim = cf.fim || cf.ini, f = S.funcs.find((x) => x.id === cf.quem); if (!f) break;
      const sobrepoe = (f.ferias || []).find((v) => v.ini && v.fim && !(fim < v.ini || ini > v.fim));
      if (sobrepoe && !confirm(`${f.nome.split(' ')[0]} já tem férias de ${dataBR(sobrepoe.ini)} a ${dataBR(sobrepoe.fim)}, que cruzam com esse período. Lançar mesmo assim?`)) break;
      const cobre = (document.getElementById('calFerCobre') || {}).value || '', forma = (document.getElementById('calFerForma') || {}).value || 'banco';
      f.ferias = [...(f.ferias || []), { id: 'v' + Date.now().toString(36), ini, fim, cobre, forma, obs: '' }];
      await salvarFunc(f);
      const tr = await reorganizarSabadosFerias();
      agendarPortal(); S.calFer = null; S.calDia = ini;
      toast(`Férias de ${f.nome.split(' ')[0]} lançadas: ${E.diasEntre(ini, fim)} dias${tr ? ` · ${tr}` : ''}`);
      telaCalendario(location.hash.split('/')[2] || ini.slice(0, 7)); break;
    }
    case 'calFerApagar': {
      const f = S.funcs.find((x) => x.id === el.dataset.f); if (!f) break;
      if (!confirm(`Apagar estas férias de ${f.nome.split(' ')[0]}?`)) break;
      f.ferias = (f.ferias || []).filter((v) => v.id !== el.dataset.id); await salvarFunc(f);
      const tr = await reorganizarSabadosFerias(); agendarPortal(); toast(`Férias apagadas${tr ? ` · ${tr}` : ''}`);
      telaCalendario(location.hash.split('/')[2] || mkDe(hojeISO())); break;
    }
    case 'calTipo': {
      const ce = cfgEscala(), dia = el.dataset.dia, tipo = el.dataset.tipo, ehSab = new Date(dia + 'T12:00').getDay() === 6;
      const tinha = ce.sabados[dia] || [], estavaFechado = !!ce.fechados[dia];
      let aviso = '';
      delete ce.especiais[dia];
      if (tipo === 'fechado' || tipo === 'fechadoBanco') {
        ce.fechados[dia] = tipo === 'fechadoBanco' ? 'banco' : true;
        if (ehSab) { delete ce.sabados[dia]; if (tinha.length) aviso = reorganizarSabados(ce, E.addDias(dia, 1)); }
      } else {
        delete ce.fechados[dia];
        if (ehSab && estavaFechado) aviso = reorganizarSabados(ce, dia);
        if (tipo === 'sabado') {
          // começa com quem trabalharia normalmente nesse dia (fora quem está de férias); toque nos nomes para ajustar
          const ctx = { ...ctxEscala(), ...ce, pessoas: ctxEscala().pessoas };
          const ids = ctx.pessoas.filter((p) => E.diaDe(p, dia, ctx).t).map((p) => p.id);
          ce.especiais[dia] = { tipo: 'sabado', ids };
        }
      }
      S.cfg.escala = ce; await salvarCfg(); agendarPortal();
      toast(aviso || (tipo === 'fechadoBanco' ? 'Marcado: não abrimos, descontando do banco de horas' : tipo === 'fechado' ? 'Marcado: não abrimos' : tipo === 'sabado' ? 'Marcado: horário de sábado / feriado' : 'Marcado: dia normal'));
      S.calDia = dia; telaCalendario(location.hash.split('/')[2] || dia.slice(0, 7)); break;
    }
    case 'acertoPagar': {
      const f = S.funcs.find((x) => x.id === el.dataset.f), mk = el.dataset.mk, min = Number(el.dataset.min) || 0; if (!f || min <= 0) break;
      const valor = C.r2((min / 60) * (Number(f.salario) || 0) / (S.divisorHora || 220) * 1.5);
      if (!confirm(`Lançar ${P.fmtHoras(min)} do banco de ${f.nome.split(' ')[0]} como hora extra (${brl(valor)}), no pagamento de ${dataBR(C.diaPagamento(mk))}?`)) break;
      const M = await mes(mk); M.folha = M.folha || {}; const fo = M.folha[f.id] = M.folha[f.id] || {}, ult = `${mk}-${C.pad(C.diasNoMes(mk))}`;
      fo.extras = [...(fo.extras || []).filter((e) => !e.acertoBanco), { desc: `Banco de horas: acerto de ${P.fmtHoras(min)} (50%)`, valor, acertoBanco: true, min }];
      fo.bancoUso = [...(fo.bancoUso || []).filter((u) => !u.acerto), { dia: ult, min, motivo: 'pago no acerto do banco', acerto: true }];
      M.folhaApp = true; salvarMes(mk); await gravarMes(mk).catch(() => {}); agendarPortal(); toast('Acerto lançado'); redesenhar(() => telaPontoEquipe(S.ctxPonto)); break;
    }
    case 'acertoDesfaz': {
      const mk = el.dataset.mk, M = await mes(mk), fo = ((M.folha || {})[el.dataset.f]) || {};
      fo.extras = (fo.extras || []).filter((e) => !e.acertoBanco); fo.bancoUso = (fo.bancoUso || []).filter((u) => !u.acerto);
      salvarMes(mk); await gravarMes(mk).catch(() => {}); agendarPortal(); redesenhar(() => telaPontoEquipe(S.ctxPonto)); break;
    }
    case 'bancoUsoDel': {
      const M = await mes(el.dataset.mk), fo = ((M.folha || {})[el.dataset.f]) || {};
      fo.bancoUso = (fo.bancoUso || []).filter((u) => u.dia !== el.dataset.dia);
      salvarMes(el.dataset.mk); await gravarMes(el.dataset.mk).catch(() => {}); agendarPortal(); redesenhar(() => telaPontoEquipe(S.ctxPonto)); break;
    }
    case 'premioAteLimpa': { const M = await mes(el.dataset.mk); delete M.premioAte; salvarMes(el.dataset.mk); await gravarMes(el.dataset.mk).catch(() => {}); agendarPortal(); redesenhar(() => telaEquipe(S.ctxEquipe)); break; }
    case 'ferCopiar': { const a = (S.avFerCache || []).find((x) => x.id === el.dataset.id); if (!a) break; try { await navigator.clipboard.writeText(textoAvisoFerias(a)); toast('Texto copiado: cole no WhatsApp ou e-mail do contador'); } catch (e) { prompt('Copie o texto:', textoAvisoFerias(a)); } break; }
    case 'ferEnc': {
      const a = (S.avFerCache || []).find((x) => x.id === el.dataset.id); if (!a) break;
      const v = el.dataset.v === '1', por = (S.nfPerfil && (S.nfPerfil.nome || S.nfPerfil.email)) || '';
      try { await S.store.set('avisosFerias', a.id, { ...a, encaminhado: v, encaminhadoEm: v ? new Date().toISOString() : null, encaminhadoPor: v ? por : null }); toast(v ? 'Marcado como encaminhado' : 'Desfeito'); } catch (e) { toast('Não consegui salvar: ' + e.message, true); }
      telaNF(); break;
    }
    case 'verifDelDesp': {
      const mk = el.dataset.mk, M = await mes(mk), lista = M.despesas || [];
      let i = el.dataset.id ? lista.findIndex((d) => d.id === el.dataset.id) : -1; if (i < 0) i = Number(el.dataset.i);
      const d = lista[i]; if (!d || !confirm(`Excluir esta cópia: ${d.desc} · ${brl(C.valorDesp(d))}?`)) break;
      lista.splice(i, 1); salvarMes(mk); await gravarMes(mk).catch(() => {}); toast('Cópia excluída'); telaVerificar(mk); break;
    }
    case 'vtAuto': {
      const Mp = await mes(el.dataset.mk), fo = ((Mp.folha || {})[el.dataset.f]) || {};
      delete fo.vtDias; delete fo.vaDias; salvarMes(el.dataset.mk); await gravarMes(el.dataset.mk).catch(() => {});
      toast('Voltou a contar pelos dias do calendário'); redesenhar(() => telaEquipe(S.ctxEquipe)); break;
    }
    case 'calPessoa': {
      const ce = cfgEscala(), dia = el.dataset.dia, id = el.dataset.id;
      const lista = ce.especiais[dia] ? ce.especiais[dia].ids || [] : (ce.sabados[dia] || []);
      const l = new Set(lista); l.has(id) ? l.delete(id) : l.add(id);
      if (ce.especiais[dia]) ce.especiais[dia].ids = [...l]; else ce.sabados[dia] = [...l];
      S.cfg.escala = ce; await salvarCfg(); agendarPortal();
      S.calDia = dia; telaCalendario(location.hash.split('/')[2] || dia.slice(0, 7)); break;
    }
    case 'escSemana': S.semEsc = el.dataset.d; telaEscala(S.ctxEscala); break;
    case 'escFerias': {
      const ce = cfgEscala(), ctx = ctxEscala(), r = E.ajustarFerias(ce.sabados, ctx.pessoas, hojeISO());
      if (!r.trocas.length) { toast('Nenhum sábado com gente de férias'); break; }
      const nome = (id) => ((S.funcs.find((f) => f.id === id) || {}).nome || '?').split(' ')[0];
      if (!confirm('Trocas nos sábados:\n\n' + r.trocas.map((t) => `${dataBR(t.sab)}: sai ${nome(t.sai)} (férias), entra ${t.entra ? nome(t.entra) : 'ninguém disponível'}`).join('\n') + '\n\nConfirmar?')) break;
      ce.sabados = r.sabados; S.cfg.escala = ce; await salvarCfg(); agendarPortal(); toast(`${r.trocas.length} sábado(s) ajustado(s)`); telaEscala(S.ctxEscala); break;
    }
    case 'escGerar': {
      const marcados = [...document.querySelectorAll('.esc-rod:checked')].map((x) => x.value), ano = el.dataset.ano, ce = cfgEscala();
      // intercala as funções (atendente, lavador, atendente, lavador…) para cada sábado ter um de cada
      const grupos = {}; for (const id of marcados) { const fn = (S.funcs.find((f) => f.id === id) || {}).funcao || 'lavador'; (grupos[fn] = grupos[fn] || []).push(id); }
      const gs = Object.values(grupos), ids = []; for (let i = 0; i < Math.max(0, ...gs.map((g) => g.length)); i++) for (const g of gs) if (g[i]) ids.push(g[i]);
      if (!ids.length) { toast('Escolha quem entra no rodízio', true); break; }
      const desde = [ce.desde, `${ano}-01-01`, E.addDias(hojeISO(), 1)].sort().pop();
      if (!confirm(`Gerar a escala de sábados (e as folgas) de ${dataBR(desde)} até o fim de ${ano}, considerando as férias lançadas? Os sábados já marcados nesse período serão substituídos; os anteriores ficam como estão.`)) break;
      const jaFeitos = {}; for (const [k, l] of Object.entries(ce.sabados)) if (k.startsWith(ano) && k < desde) for (const id of l) jaFeitos[id] = (jaFeitos[id] || 0) + 1;
      for (const k of Object.keys(ce.sabados)) if (k.startsWith(ano) && k >= desde) delete ce.sabados[k];
      Object.assign(ce.sabados, E.gerarRodizio(Number(ano), ids, Math.max(1, num(document.getElementById('esc-por').value) || 1), desde, ce.fechados, ctxEscala().pessoas, jaFeitos));
      S.cfg.escala = ce; await salvarCfg(); agendarPortal(); toast('Rodízio gerado'); telaEscala(S.ctxEscala); break;
    }
    case 'baterPonto': await baterPonto(el.dataset.tipo, el); break;
    case 'cpIncluir': cpIncluir(); break;
    case 'cpOutro': { S.cpOutroAberto = true; const fm = document.getElementById('fCompra'); fm.outro.hidden = false; fm.item.value = ''; fm.outro.focus(); break; }
    case 'cpRascTirar': S.cpRascunho.splice(Number(el.dataset.i), 1); guardarRascunho(); redesenharFormCompra(); break;
    case 'cpAdmIncluir': {
      const box = el.closest('.cp-lista'), sel = box.querySelector('.cp-novo'), o = sel.selectedOptions[0];
      const livre = box.querySelector('.cp-novo-txt').value.trim(), nomeItem = livre || sel.value;
      if (!nomeItem) { toast('Escreva ou escolha o produto', true); break; }
      if (livre) await guardarProdutoNovo(livre);
      const ref = S.cpCache.find((x) => (x.lote || x.id) === box.dataset.lote) || {};
      await S.store.setHora('compras', 'cp' + Date.now().toString(36), { item: nomeItem, un: livre ? '' : ((o && o.dataset.un) || ''), lote: box.dataset.lote, obs: ref.obs || '', solicitante: ref.solicitante || 'adm', solicitanteNome: ref.solicitanteNome || 'Administração', status: 'pedido', incluidoPor: 'adm' }, ['criado']);
      toast(`${nomeItem} incluído na lista`); guardarTelaCompras(); telaComprasAdmin(); break;
    }
    case 'cpEntregar': {
      const box = el.closest('.cp-lista'), em = box.querySelector('.cp-data').value || hojeISO();
      const marcados = [...box.querySelectorAll('.cp-tr')].filter((tr) => tr.querySelector('.cp-ent').checked);
      if (!marcados.length) { toast('Marque o que está entregando', true); break; }
      const semQtd = marcados.filter((tr) => !(numBR(tr.querySelector('.cp-qtd').value) > 0));
      if (semQtd.length) { toast('Coloque a quantidade de: ' + semQtd.map((tr) => tr.querySelector('.cp-nome').value).join(', '), true); break; }
      el.disabled = true;
      try {
        for (const tr of marcados) {
          const c = S.cpCache.find((x) => x.id === tr.dataset.id), { id, ...r } = c, valor = numBR(tr.querySelector('.cp-val').value) || 0;
          const item = tr.querySelector('.cp-nome').value.trim() || r.item, un = tr.querySelector('.cp-un').value.trim();
          await S.store.set('compras', id, { ...r, item, un, status: 'entregue', entregue: { qtd: numBR(tr.querySelector('.cp-qtd').value), em, ...(valor > 0 ? { valor: C.r2(valor) } : {}) } });
          // entrega parcial: o produto continua na lista para a próxima etapa
          if (tr.querySelector('.cp-segue').checked) await S.store.setHora('compras', id + 'r' + Date.now().toString(36).slice(-4), { item, un, lote: r.lote || id, obs: r.obs || '', urgente: !!r.urgente, solicitante: r.solicitante, solicitanteNome: r.solicitanteNome, status: 'pedido', parcial: true }, ['criado']);
        }
        toast(marcados.length === 1 ? 'Entrega registrada' : `${marcados.length} entregas registradas`); S.cpTela = {}; telaComprasAdmin();
      } catch (e) { el.disabled = false; toast('Não consegui salvar: ' + e.message, true); }
      break;
    }
    case 'cxTipo': { S.cxTipo = S.cxTipo === el.dataset.t ? '' : el.dataset.t; const box = el.closest('.cx-area'); box.innerHTML = cxForm(); ligarCaixa(quemNF(), S.modoFunc ? () => telaFuncionario().then(() => { const x = document.getElementById('caixa'); if (x) x.scrollIntoView({ behavior: 'smooth' }); }) : () => rotear()); const f = document.getElementById('fCaixa'); if (f) { const i = f.querySelector('input,textarea'); if (i) i.focus(); } break; }
    case 'cxPode': { const a = S.acessos.find((x) => x.id === el.dataset.uid); if (!a) break; const { id, ...resto } = a; try { await S.store.set('equipeAcesso', id, { ...resto, caixa: el.checked }); a.caixa = el.checked; toast(el.checked ? 'Liberado o livro do caixa (vale no próximo acesso ao app)' : 'Livro do caixa bloqueado para este funcionário'); } catch (e) { el.checked = !el.checked; toast('Não consegui salvar: ' + e.message, true); } break; }
    case 'cpTirar': if (confirm('Tirar este produto da lista?')) { try { await S.store.del('compras', el.dataset.id); telaFuncionario(); } catch (e) { toast('Não consegui tirar: ' + e.message, true); } } break;
    case 'cpCancelar': { const c = S.cpCache.find((x) => x.id === el.dataset.id); if (c && confirm(`Tirar ${c.item} da lista?`)) { const { id, ...r } = c; await S.store.set('compras', id, { ...r, status: 'cancelado' }); toast('Tirado da lista'); guardarTelaCompras(); telaComprasAdmin(); } break; }
    case 'cpExcluir': if (confirm('Excluir este registro de entrega?')) { await S.store.del('compras', el.dataset.id); toast('Registro excluído'); telaComprasAdmin(); } break;
    case 'cpPode': { const a = S.acessos.find((x) => x.id === el.dataset.uid); if (!a) break; const { id, ...resto } = a; try { await S.store.set('equipeAcesso', id, { ...resto, compras: el.checked }); a.compras = el.checked; toast(el.checked ? 'Pode pedir compras (vale no próximo acesso ao app)' : 'Não pode mais pedir compras'); } catch (e) { el.checked = !el.checked; toast('Não consegui salvar: ' + e.message, true); } break; }
    case 'cpProdAdd': case 'cpProdDel': case 'cpProdSalvar': {
      const lista = [...document.querySelectorAll('#cpProdutos .linha')].map((l) => ({ nome: l.querySelector('[data-k=nome]').value.trim(), un: l.querySelector('[data-k=un]').value.trim() }));
      if (act === 'cpProdDel') lista.splice(Number(el.dataset.i), 1);
      if (act === 'cpProdAdd') { lista.push({ nome: '', un: '' }); S.cfg.produtos = lista; await telaComprasAdmin(); const d = document.querySelector('#cpProdutos'); d.closest('details').open = true; d.querySelector('.linha:last-child input').focus(); break; }
      S.cfg.produtos = lista.filter((x) => x.nome); await salvarCfg(); toast('Produtos salvos'); await telaComprasAdmin(); document.querySelector('#cpProdutos').closest('details').open = true; break;
    }
    case 'tolDel': if (confirm('Remover esta tolerância especial?')) { S.cfg.tolEsp = (S.cfg.tolEsp || []).filter((t) => t.id !== el.dataset.id); await salvarCfg(); toast('Tolerância removida'); rotear(); } break;
    case 'nfIr': ev.preventDefault(); document.getElementById('notas').scrollIntoView({ behavior: 'smooth' }); break;
    case 'nfArq': await abrirArqNF(el.dataset.id, el.dataset.qual, el); break;
    case 'nfEnviar': await nfEnviarCliente(el.dataset.id); break;
    case 'nfJaEnviei': if (confirm('Marcar esta nota como já enviada ao cliente por você?')) { try { await nfMarcarEnviada(el.dataset.id); recarregarNF(); } catch (e) { toast('Não consegui marcar: ' + e.message, true); } } break;
    case 'nfPermitir': if ('Notification' in window) { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Avisos ativados neste aparelho' : 'Os avisos não foram permitidos', r !== 'granted'); if (r === 'granted') el.remove(); } break;
    case 'nfFiltro': ev.preventDefault(); S.nfFiltro = el.dataset.f; rotear(); break;
    case 'nfPode': { const a = S.acessos.find((x) => x.id === el.dataset.uid); if (!a) break; const { id, ...resto } = a; try { await S.store.set('equipeAcesso', id, { ...resto, nf: el.checked }); a.nf = el.checked; toast(el.checked ? 'Pode solicitar notas fiscais (vale no próximo acesso ao app)' : 'Não pode mais solicitar notas'); } catch (e) { el.checked = !el.checked; toast('Não consegui salvar: ' + e.message, true); } break; }
    case 'nfCancelar': { const n = S.nfCache.find((x) => x.id === el.dataset.id); if (n && confirm(`Cancelar o pedido de nota de ${n.cliente}?`)) { const { id, ...r } = n; await S.store.set('nfs', id, { ...r, status: 'cancelada' }); toast('Pedido cancelado'); rotear(); } break; }
    case 'nfExcluir': { const n = S.nfCache.find((x) => x.id === el.dataset.id); if (!n || !confirm(`Excluir de vez a nota de ${n.cliente}? Os arquivos também serão apagados.`)) break; for (const q of ['anexo', 'nf']) for (let i = 0; i < ((n[q] || {}).partes || 0); i++) await S.store.del('nfsArq', `${n.id}_${q}_${i}`); await S.store.del('nfs', n.id); toast('Nota excluída'); rotear(); break; }
    case 'nfContas': { const p = await S.store.get('perfisNF', el.dataset.email); if (!p) break; await S.store.set('perfisNF', el.dataset.email, { ...p, contas: el.checked }); toast(el.checked ? 'Contas a pagar liberadas (vale no próximo acesso)' : 'Contas a pagar retiradas'); break; }
    case 'nfFinanceiro': { const p = await S.store.get('perfisNF', el.dataset.email); if (!p) break; await S.store.set('perfisNF', el.dataset.email, { ...p, financeiro: el.checked }); toast(el.checked ? 'Financeiro liberado' : 'Financeiro retirado'); break; }
    case 'nfRemoverPerfil': if (confirm('Remover este perfil de nota fiscal? Ele deixa de ver as notas.')) { await S.store.del('perfisNF', el.dataset.email); toast('Perfil removido'); rotear(); } break;
    case 'comIr': ev.preventDefault(); (document.getElementById('comunicados-novos') || document.getElementById('comunicados')).scrollIntoView({ behavior: 'smooth' }); break;
    case 'comAbrirFunc': { await abrirComunicado(el.dataset.id, Number(el.dataset.partes), el.dataset.arq, el);
      try {
        const av = new Set(JSON.parse(localStorage.getItem('anita.comAvisados') || '[]'));
        const quemLe = S.modoNF || S.fin ? 'nf:' + String((S.store.user && S.store.user.email) || S.nfPerfil.email || '').toLowerCase() : S.perfil && S.perfil.funcId;
        if (!av.has(el.dataset.id) && quemLe && quemLe !== 'nf:') { await S.store.marcarLido(el.dataset.id, quemLe); av.add(el.dataset.id); localStorage.setItem('anita.comAvisados', JSON.stringify([...av])); }
      } catch (e) { /* confirmação de leitura fica para a próxima abertura */ } el.classList.remove('novo'); const em = el.querySelector('em'); if (em) em.parentNode.innerHTML = em.parentNode.innerHTML.replace(' · <em>novo</em>', ''); const b = document.querySelector('.com-ic em'); if (b) { const n = Number(b.textContent) - 1; if (n > 0) b.textContent = n; else b.remove(); } break; }
    case 'comAbrir': { const c = await S.store.get('comunicados', el.dataset.id); if (c) await abrirComunicado(el.dataset.id, c.partes, c.nomeArq, el); break; }
    case 'comTodos': el.closest('fieldset').querySelectorAll('[name=para]').forEach((x) => { x.disabled = el.checked; if (el.checked) x.checked = false; }); break;
    case 'comExcluir': { const c = await S.store.get('comunicados', el.dataset.id); if (!c || !confirm(`Excluir o comunicado "${c.titulo}"?`)) break; for (let i = 0; i < (c.partes || 0); i++) await S.store.del('comunicadosArq', `${el.dataset.id}_${i}`); await S.store.del('comunicados', el.dataset.id); agendarPortal(); toast('Comunicado excluído'); telaComunicados(); break; }
    case 'portalMes': S.mkPortal = el.dataset.mk; telaFuncionario(); break;
    case 'segTirarAdmin': if (confirm(`Tirar ${el.dataset.email} dos administradores?`)) { S.cfg.admins = (S.cfg.admins || []).filter((x) => x.toLowerCase() !== el.dataset.email); await salvarCfg(); toast('Administrador removido'); montarSeguranca(); } break;
    case 'segTirarPin': if (confirm('Tirar o PIN? Qualquer aparelho com o seu e-mail e senha voltará a entrar direto.')) { delete S.cfg.adminPin; await salvarCfg(); toast('PIN removido'); montarSeguranca(); } break;
    case 'segLimparAlerta': await S.store.del('alertas', 'regras'); S.alertaRegras = null; toast('Alerta apagado. Se as regras ainda estiverem abertas, ele volta no próximo acesso de um funcionário.'); montarSeguranca(); break;
    case 'sairFunc': await S.store.sair(); location.reload(); break;
    case 'publicarPortal': S.acessos = null; await publicarPortais().catch((e) => toast('Não consegui atualizar: ' + e.message, true)); break;
    case 'copiarRegras': { const ta = document.getElementById('regrasFs'); ta.select(); try { await navigator.clipboard.writeText(ta.value); } catch (e) { document.execCommand('copy'); } toast('Regras copiadas'); break; }
    case 'removerAcesso': if (confirm('Remover o acesso deste funcionário ao app?')) { await S.store.del('equipeAcesso', el.dataset.uid); toast('Acesso removido'); rotear(); } break;
    case 'delMarca': if (confirm('Apagar esta marcação?')) { await S.store.delPonto(el.dataset.f, el.dataset.id); rotear(); } break;
    case 'pontoLocalAqui': {
      try {
        el.disabled = true; el.textContent = '📍 Pegando a localização…';
        const pos = await pegarPosicao(), loc = await localTrabalho();
        await S.store.set('config', 'local', { ...loc, lat: pos.lat, lng: pos.lng, acc: Math.round(pos.acc), definido: new Date().toISOString() });
        toast(`Local definido (precisão ${Math.round(pos.acc)} m)`); rotear();
      } catch (e) { el.disabled = false; toast(e.message, true); }
      break;
    }
    case 'cctCenario': S.cfg.cct = { ...(S.cfg.cct || {}), premioCenario: el.dataset.v }; await salvarCfg(); telaCCT(); break;
    case 'cctLimpar': if (S.cfg.cct && S.cfg.cct.pessoas) delete S.cfg.cct.pessoas[el.dataset.id]; await salvarCfg(); telaCCT(); break;
    case 'addLav': {
      const pr = S.cfg.precos[+el.dataset.i]; const t = S.tipoSel;
      let cliente;
      if (t === 'cortesia') {
        cliente = (document.getElementById('cortNome').value || '').trim();
        if (!cliente) { toast('Informe quem recebeu a cortesia', true); document.getElementById('cortNome').focus(); break; }
        lembrarNome('cortesia', cliente, 0); S.cortNome = '';
      }
      addLav({ t, v: t === 'paga' ? pr.valor : 0, desc: !mesmoRotulo(pr) || t !== 'paga' ? pr.nome : undefined, ...(cliente ? { cliente } : {}) });
      break;
    }
    case 'addOutro': { const v = num(document.getElementById('outroValor').value); if (v > 0) addLav({ t: 'paga', v }); break; }
    case 'addSulgas': {
      const pl = normPlaca(document.getElementById('placaSul').value);
      if (!pl) { toast('Informe a placa', true); document.getElementById('placaSul').focus(); break; }
      const v = veiculo(pl);
      const mot = (document.getElementById('motSul').value || '').trim();
      const mod = (document.getElementById('modSul').value || '').trim();
      if (!mot) { toast('Informe o motorista', true); mostrarPlaca(); document.getElementById('motSul').focus(); break; }
      if (!v || !v.nome) {
        if (v) { v.nome = mot; if (mod && !v.modelo) v.modelo = mod; } else S.frota.push({ placa: pl, nome: mot, ...(mod ? { modelo: mod } : {}) });
        salvarFrota().catch((e) => toast('Frota não salva: ' + e.message, true));
      } else if (mot !== v.nome && document.getElementById('motPadrao').checked) {
        v.nome = mot; salvarFrota().catch((e) => toast('Frota não salva: ' + e.message, true));
      }
      const tk = (document.getElementById('ticketSul').value || '').trim();
      if (tk) {
        const dup = Object.entries(S.meses).flatMap(([mk, M]) => Object.entries(M.dias || {}).flatMap(([dd, d]) => (d.lav || []).filter((x) => x.t === 'sulgas' && x.ticket === tk).map(() => `${dd}/${mk.slice(5)}`)));
        if (dup.length && !confirm(`O ticket ${tk} já foi lançado em ${dup.join(', ')}. Lançar mesmo assim?`)) break;
      }
      addLav({ t: 'sulgas', v: Number(S.cfg.sulgasValor), placa: pl, mot, ...(tk ? { ticket: tk } : {}) });
      setTimeout(() => { const n = document.getElementById('ticketSul'); if (n) n.focus(); }, 50);
      break;
    }
    case 'detToggle': S.detAberto = S.detAberto === el.dataset.k ? null : el.dataset.k; telaDia(ctx.iso); if (S.detAberto) setTimeout(() => { const n = document.getElementById('detNome'); if (n) { n.scrollIntoView({ block: 'center' }); n.focus(); } }, 50); break;
    case 'addDet': {
      const k = S.detAberto;
      const nome = (document.getElementById('detNome').value || '').trim();
      const valor = num(document.getElementById('detValor').value);
      const obs = (document.getElementById('detObs').value || '').trim();
      if (!nome) { toast('Informe o nome', true); break; }
      if (!(valor > 0)) { toast('Informe o valor pago', true); break; }
      const d = diaAtual(); d.det = d.det || {}; if (!Array.isArray(d.det[k])) d.det[k] = [];
      d.det[k].push(obs ? { nome, valor, obs } : { nome, valor });
      recalcDet(d, k); salvarMes(ctx.mk); lembrarNome(k, nome, valor);
      telaDia(ctx.iso); setTimeout(() => { const n = document.getElementById('detNome'); if (n) n.focus(); }, 50);
      break;
    }
    case 'delDet': { const d = diaAtual(); d.det[S.detAberto].splice(+el.dataset.i, 1); recalcDet(d, S.detAberto); salvarMes(ctx.mk); telaDia(ctx.iso); break; }
    case 'addCampo': {
      const nome = prompt('Nome do novo campo do caixa (ex.: Convênio Hospital):'); if (!nome || !nome.trim()) break;
      let k = slug(nome) || 'campo'; while (campos().some((c) => c.k === k)) k += '2';
      campos().push({ k, nome: nome.trim(), ativo: true, detalhar: false }); await salvarCfg(); telaAjustes(); break;
    }
    case 'offCampo': { const c = campos().find((x) => x.k === el.dataset.k); if (confirm(`Tirar "${c.nome}" do caixa do dia? Os valores já lançados continuam no histórico e nos totais.`)) { c.ativo = false; await salvarCfg(); telaAjustes(); } break; }
    case 'onCampo': { const c = campos().find((x) => x.k === el.dataset.k); c.ativo = true; await salvarCfg(); telaAjustes(); break; }
    case 'subirCampo': { const i = campos().findIndex((x) => x.k === el.dataset.k); if (i > 0) { const l = campos(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; await salvarCfg(); telaAjustes(); } break; }
    case 'editSul': {
      const d = diaAtual(), l = d.lav[+el.dataset.i];
      const mot = prompt(`Motorista desta lavagem (placa ${l.placa || '—'}):`, l.mot || motoristaDe(l.placa));
      if (mot === null) break;
      const tk = prompt('Nº do ticket:', l.ticket || '');
      if (mot.trim()) l.mot = mot.trim();
      if (tk !== null) { if (tk.trim()) l.ticket = tk.trim(); else delete l.ticket; }
      salvarMes(ctx.mk); telaDia(ctx.iso); break;
    }
    case 'editCort': {
      const d = diaAtual(), l = d.lav[+el.dataset.i];
      const nome = prompt('Quem recebeu a cortesia?', l.cliente || '');
      if (nome === null) break;
      if (nome.trim()) { l.cliente = nome.trim(); lembrarNome('cortesia', l.cliente, 0); } else delete l.cliente;
      salvarMes(ctx.mk); telaDia(ctx.iso); break;
    }
    case 'delLav': { const d = diaAtual(); d.lav.splice(+el.dataset.i, 1); salvarMes(ctx.mk); telaDia(ctx.iso); break; }
    case 'pres': { const d = diaAtual(); fixarPresenca(d); d.presenca[el.dataset.id] = el.dataset.s; salvarMes(ctx.mk); telaDia(ctx.iso); break; }
    case 'converterDia': { const d = diaAtual(); if (confirm('Os totais deste dia serão apagados para lançar carro a carro. Continuar?')) { delete d.pagas; delete d.valor; delete d.cort; delete d.sulgas; delete d.legado; delete d.premioLeg; d.lav = []; salvarMes(ctx.mk); telaDia(ctx.iso); } break; }
    case 'folhaNoApp': {
      const mk = S.ctxEquipe, M = S.meses[mk];
      M.folha = M.folha || {};
      for (const e of M.folhaLegado || []) {
        const fo = M.folha[e.id] = M.folha[e.id] || {};
        if (e.salMes) fo.salMes = e.salMes;
        if (e.diasTrab != null) fo.diasTrab = e.diasTrab;
        if (e.vtDias != null) fo.vtDias = e.vtDias;
        if (e.vtDia != null) fo.vtDia = e.vtDia;
        if (e.descontos && !(fo.descontos || []).length) fo.descontos = [{ desc: e.obs || 'Desconto (planilha)', valor: e.descontos }];
        if (e.extras && !(fo.extras || []).length) fo.extras = [{ desc: 'Extras (planilha)', valor: e.extras }];
      }
      M.folhaApp = true; salvarMes(mk); telaEquipe(mk); break;
    }
    case 'addFolhaItem': { const M = S.meses[S.ctxEquipe]; M.folha = M.folha || {}; const fo = M.folha[el.dataset.id] = M.folha[el.dataset.id] || {}; (fo[el.dataset.k] = fo[el.dataset.k] || []).push({ desc: '', valor: 0 }); salvarMes(S.ctxEquipe); await telaEquipe(S.ctxEquipe); const ins = document.querySelectorAll(`[data-fitem="${el.dataset.id}"][data-k="${el.dataset.k}"][data-c=desc]`); if (ins.length) ins[ins.length - 1].focus(); break; }
    case 'premioAuto': { const M = S.meses[S.ctxEquipe]; delete M.folha[el.dataset.id].premioManual; delete M.folha[el.dataset.id].premioOrigem; salvarMes(S.ctxEquipe); telaEquipe(S.ctxEquipe); break; }
    case 'folhaRestaurar': { if (!confirm('Apagar as alterações feitas no app nesta folha e voltar aos valores da planilha?')) break; const M = S.meses[S.ctxEquipe]; M.folha = {}; M.folhaApp = false; salvarMes(S.ctxEquipe); telaEquipe(S.ctxEquipe); break; }
    case 'folhaVoltar': { const M = S.meses[S.ctxEquipe]; if (confirm('Voltar a mostrar a folha da planilha? Os ajustes feitos no app ficam guardados.')) { M.folhaApp = false; salvarMes(S.ctxEquipe); telaEquipe(S.ctxEquipe); } break; }
    case 'fixoMes': {
      const M = S.meses[S.ctxEquipe]; M.folha = M.folha || {}; const fo = M.folha[el.dataset.id] = M.folha[el.dataset.id] || {};
      const i = +el.dataset.i; fo.fixosOff = fo.fixosOff || [];
      fo.fixosOff = fo.fixosOff.includes(i) ? fo.fixosOff.filter((x) => x !== i) : [...fo.fixosOff, i];
      salvarMes(S.ctxEquipe); telaEquipe(S.ctxEquipe); break;
    }
    case 'delFixo': { const f = S.funcs.find((x) => x.id === el.dataset.id); if (!confirm(`Remover "${f.fixos[+el.dataset.i].desc}" dos lançamentos fixos?`)) break; f.fixos.splice(+el.dataset.i, 1); S.fichaAberta = f.id; await salvarFunc(f); telaEquipe(S.ctxEquipe); break; }
    case 'excluirFunc': { const f = S.funcs.find((x) => x.id === el.dataset.id); if (!confirm(`Excluir ${f.nome} do cadastro? O histórico de folhas e presenças continua guardado.`)) break; await S.store.del('funcionarios', f.id); S.funcs = S.funcs.filter((x) => x !== f); telaEquipe(S.ctxEquipe); break; }
    case 'delFolha': { const M = S.meses[S.ctxEquipe]; M.folha[el.dataset.id][el.dataset.k].splice(+el.dataset.i, 1); salvarMes(S.ctxEquipe); telaEquipe(S.ctxEquipe); break; }
    case 'imprimir': window.print(); break;
    case 'enviarPdf': if (!S.pdfPronto) { toast('O PDF ainda está sendo preparado…', true); break; } await (await PDFM()).compartilharArquivo(S.pdfPronto, S.pdfTexto || ''); break;
    case 'assinRemover': if (confirm('Remover a assinatura dos relatórios?')) { delete S.cfg.assinatura; await salvarCfg(); telaAjustes(); } break;
    case 'salvarDia': {
      const mk = ctx.mk, b = el; b.disabled = true; b.textContent = 'Salvando…';
      // campos com texto ainda não confirmado (ex.: observação sendo digitada)
      const obs = document.querySelector('textarea[data-campo=obs]'); if (obs) { const d = diaAtual(); if ((d.obs || '') !== obs.value) { d.obs = obs.value; S.pendente[mk] = true; } }
      try {
        await gravarMes(mk);
        const doServidor = await S.store.get('meses', mk); // confere o que ficou gravado
        if (doServidor && !S.pendente[mk]) guardarMes(mk, doServidor);
        toast(`Dia ${dataBR(ctx.iso).slice(0, 5)} salvo ✓`);
        if (navigator.vibrate) navigator.vibrate(30);
        telaDia(ctx.iso);
      } catch (e) { b.disabled = false; b.textContent = '💾 Salvar dia'; }
      break;
    }
    case 'convColar': { const t = document.getElementById('convTxt').value; if (!t.trim()) { toast('Cole o texto do relatório', true); break; } try { await processarConvenio(V.lerColado(t), ''); } catch (e) { toast(e.message, true); } break; }
    case 'convRecalc': { const d = diaAtual(); await gravarConvenio(ctx.iso, d.convSab.carros, { arquivo: d.convSab.arquivo, ignorados: d.convSab.ignorados }); telaDia(ctx.iso); break; }
    case 'convRemover': { if (!confirm('Remover o cálculo do convênio deste dia? O valor sai de Convênios no caixa.')) break; const d = diaAtual(); delete d.convSab; if (d.det && d.det.conv) { d.det.conv = d.det.conv.filter((x) => !x.auto); recalcDet(d, 'conv'); } salvarMes(ctx.mk); telaDia(ctx.iso); break; }
    case 'convCopiar': {
      const mk = S.ctxMes, c = cfgConv(), dias = Object.entries(S.meses[mk].dias).filter(([, d]) => d.convSab).sort();
      const txt = `Convênio ${c.nome} · ${nomeMes(mk)}\n` + dias.map(([dd, d]) => `${dd}/${mk.slice(5)}: ${d.convSab.res.carros} carros, pico ${d.convSab.res.pico}, ${d.convSab.res.extras} extras = ${brl(d.convSab.res.total)}`).join('\n') + `\nTotal: ${brl(dias.reduce((a, [, d]) => a + d.convSab.res.total, 0))}`;
      try { await navigator.clipboard.writeText(txt); toast('Resumo copiado'); } catch { prompt('Copie:', txt); }
      break;
    }
    case 'anTipo': { const t = el.dataset.t, c = S.ctxAn; location.hash = t === 'per' ? `#/analise/per/${c.ini}~${c.fim}` : `#/analise/${t}/${c.ini}`; break; }
    case 'anAplicar': { const i = document.getElementById('anIni').value, f = document.getElementById('anFim').value; if (i && f) location.hash = `#/analise/per/${i <= f ? i + '~' + f : f + '~' + i}`; break; }
    case 'toggleContador': S.contadorAberto = !S.contadorAberto; telaMes(S.ctxMes); break;
    case 'novaDesp': S.despEd = { novo: true, d: rascunhoDespesa(S.ctxDesp) }; telaDespesas(S.ctxDesp); break;
    case 'editarDesp': { const d = S.meses[S.ctxDesp].despesas[+el.dataset.i]; S.despEd = { novo: false, i: +el.dataset.i, d: JSON.parse(JSON.stringify({ itens: [], ...d })) }; telaDespesas(S.ctxDesp); window.scrollTo(0, 0); break; }
    case 'cancelarDesp': S.despEd = null; telaDespesas(S.ctxDesp); break;
    case 'addItem': { const d = S.despEd.d; if (!d.itens.length && d.valor) { d.itens.push({ mat: '', qtd: '', un: '', valor: d.valor }); d.valor = 0; } else d.itens.push({ mat: '', qtd: '', un: '', valor: '' }); telaDespesas(S.ctxDesp); const n = document.querySelectorAll('[data-k=mat]'); if (n.length) n[n.length - 1].focus(); break; }
    case 'delItem': S.despEd.d.itens.splice(+el.dataset.i, 1); telaDespesas(S.ctxDesp); break;
    case 'salvarDesp': {
      const mk = S.ctxDesp, M = S.meses[mk], ed = S.despEd, d = ed.d;
      d.itens = d.itens.filter((i) => i.mat || num(i.valor)).map((i) => ({ mat: (i.mat || '').trim(), ...(num(i.qtd) ? { qtd: num(i.qtd) } : {}), ...(i.un ? { un: i.un.trim() } : {}), valor: num(i.valor) }));
      if (d.itens.some((i) => !i.mat)) { toast('Há item sem nome do material', true); break; }
      d.forn = (d.forn || '').trim(); d.desc = (d.desc || '').trim();
      d.valor = C.valorDesp(d);
      if (!(d.valor > 0)) { toast('Informe o valor ou os itens', true); break; }
      if (!d.itens.length) delete d.itens;
      const destino = mkDe(d.data || `${mk}-01`);
      if (!ed.novo) M.despesas.splice(ed.i, 1);
      const Md = await mes(destino); Md.despesas = Md.despesas || []; Md.despesas.push(d);
      salvarMes(mk); if (destino !== mk) salvarMes(destino);
      if (aprenderCadastros(d)) await salvarCfg();
      S.despEd = null; toast(destino !== mk ? `Despesa salva em ${nomeMes(destino)}` : 'Despesa salva'); telaDespesas(mk); break;
    }
    case 'excluirDesp': { if (!confirm('Excluir esta despesa?')) break; S.meses[S.ctxDesp].despesas.splice(S.despEd.i, 1); salvarMes(S.ctxDesp); S.despEd = null; telaDespesas(S.ctxDesp); break; }
    case 'lancarFixas': {
      const mk = S.ctxDesp, M = S.meses[mk];
      M.despesas = M.despesas || [];
      for (const f of S.cfg.despesasFixas) M.despesas.push({ id: uid(), data: `${mk}-01`, cat: catFixa(f), forn: '', desc: f.desc, valor: Number(f.valor) || 0, fixa: true });
      salvarMes(mk); telaDespesas(mk); break;
    }
    case 'addCad': { const k = el.dataset.cad; const nome = prompt({ fornecedores: 'Nome do fornecedor:', categorias: 'Nome do tipo de despesa:', materiais: 'Nome do material:' }[k]); if (!nome || !nome.trim()) break; S.cfg[k].push({ id: k === 'categorias' ? (slug(nome) || uid()) + (S.cfg.categorias.some((c) => c.id === slug(nome)) ? uid().slice(-3) : '') : uid(), nome: nome.trim() }); S.cfg[k].sort((a, b) => a.nome.localeCompare(b.nome)); await salvarCfg(); telaDespesas(S.ctxDesp); break; }
    case 'delCad': { const k = el.dataset.cad, i = +el.dataset.i; if (!confirm(`Excluir "${S.cfg[k][i].nome}" do cadastro? Despesas já lançadas não mudam.`)) break; S.cfg[k].splice(i, 1); await salvarCfg(); telaDespesas(S.ctxDesp); break; }
    case 'delVeic': if (confirm('Remover veículo?')) { S.frota.splice(+el.dataset.i, 1); await salvarFrota(); rotear(); } break;
    case 'fecharSulgas': {
      const { ini, fim, itens } = await sulgasEmAberto();
      if (!itens.length) break;
      const total = C.r2(itens.reduce((a, b) => a + (Number(b.valor) || 0), 0));
      if (!confirm(`Fechar o período de ${dataBR(ini)} a ${dataBR(fim)}: ${itens.length} lavagens, ${brl(total)}?\n\nElas ficam marcadas como cobradas e o PDF abre em seguida.`)) break;
      const fechs = await fechamentosSulgas();
      const f = { id: 'f' + Date.now().toString(36), numero: (fechs.length ? fechs[fechs.length - 1].numero : 0) + 1, ini, fim, gerado: new Date().toISOString(), total, itens: itens.map(({ ref, ...x }) => x) };
      const mks = new Set();
      for (const x of itens) { const [mk, dd, i] = x.ref; S.meses[mk].dias[dd].lav[i].fat = f.id; mks.add(mk); }
      try {
        for (const mk of mks) await gravarMes(mk);
        fechs.push(f); await salvarFechamentosSulgas();
      } catch (e) { toast('Não consegui fechar: ' + e.message, true); break; }
      if (confirm(`Período fechado (nº ${f.numero}).\n\nQuer já solicitar a nota fiscal destas ${f.itens.length} lavagens (${brl(total)})?`)) { el.dataset.id = f.id; const cli = S.cfg.nfSulgas || {}; S.nfPrefill = { fechId: f.id, numero: f.numero, cliente: cli.cliente || 'Sulgás', endereco: cli.endereco || '', doc: cli.doc || '', valor: total, servico: `Referente a lavagem completa de ${f.itens.length} carro${f.itens.length === 1 ? '' : 's'} entre ${dataBR(ini)} e ${dataBR(fim)}` }; S.nfFiltro = 'abertas'; location.hash = '#/nfs'; break; }
      location.hash = '#/sulgaspdf/' + f.id; break;
    }
    case 'sulNF': {
      const f = (await fechamentosSulgas()).find((x) => x.id === el.dataset.id); if (!f) break;
      const cli = S.cfg.nfSulgas || {};
      const qtd = f.itens.length;
      S.nfPrefill = { fechId: f.id, numero: f.numero, cliente: cli.cliente || 'Sulgás', endereco: cli.endereco || '', doc: cli.doc || '', valor: f.total,
        servico: `Referente a lavagem completa de ${qtd} carro${qtd === 1 ? '' : 's'} entre ${dataBR(f.ini)} e ${dataBR(f.fim)}` };
      S.nfFiltro = 'abertas'; location.hash = '#/nfs'; break;
    }
    case 'desfazerSulgas': {
      const fechs = await fechamentosSulgas(); const f = fechs[fechs.length - 1];
      if (!f || f.id !== el.dataset.id || !confirm(`Desfazer o fechamento nº ${f.numero}? As ${f.itens.length} lavagens voltam a ficar em aberto.`)) break;
      for (const mk of A.mesesEntre(f.ini, f.fim)) { const M = await mes(mk); let mudou = false; for (const d of Object.values(M.dias)) for (const l of d.lav || []) if (l.fat === f.id) { delete l.fat; mudou = true; } if (mudou) await gravarMes(mk); }
      fechs.pop(); await salvarFechamentosSulgas(); telaSulgasAberto(); break;
    }
    case 'copiarSulgasAberto': {
      const { ini, fim, itens } = await sulgasEmAberto();
      const txt = `Lavagens Sulgás ${dataBR(ini)} a ${dataBR(fim)}\n` + itens.map((x, i) => `${i + 1}. ${dataBR(x.data)}${x.ticket ? ' · ticket ' + x.ticket : ''} · ${x.placa}${x.nome ? ' · ' + x.nome : ''}`).join('\n') + `\nTotal: ${itens.length} lavagens = ${brl(itens.reduce((a, b) => a + (Number(b.valor) || 0), 0))}`;
      try { await navigator.clipboard.writeText(txt); toast('Lista copiada'); } catch { prompt('Copie:', txt); }
      break;
    }
    case 'copiarSulgas': {
      const nomeDeSul = (pl) => motoristaDe(pl);
      const { itens, per } = S.ctxSul;
      const txt = `Lavagens Sulgás ${dataBR(per.ini)} a ${dataBR(per.fim)}\n` + itens.map((s, i) => `${i + 1}. ${dataBR(s.data)}${s.ticket ? ' · ticket ' + s.ticket : ''} · ${s.placa}${s.nome || nomeDeSul(s.placa) ? ' · ' + (s.nome || nomeDeSul(s.placa)) : ''}`).join('\n') + `\nTotal: ${itens.length} × ${brl(S.cfg.sulgasValor)} = ${brl(itens.reduce((a, b) => a + (Number(b.valor) || 0), 0))}`;
      try { await navigator.clipboard.writeText(txt); toast('Lista copiada'); } catch { prompt('Copie:', txt); }
      break;
    }
    case 'addPreco': S.cfg.precos.push({ nome: 'Nova', valor: 0 }); await salvarCfg(); telaAjustes(); break;
    case 'delPreco': S.cfg.precos.splice(+el.dataset.i, 1); await salvarCfg(); telaAjustes(); break;
    case 'addFixa': (S.cfg.despesasFixas = S.cfg.despesasFixas || []).push({ desc: 'Nova', valor: 0 }); await salvarCfg(); telaAjustes(); break;
    case 'delFixa': S.cfg.despesasFixas.splice(+el.dataset.i, 1); await salvarCfg(); telaAjustes(); break;
    case 'exportar': exportar(); break;
    case 'excelBaixar': try { baixarArquivo(await gerarExcel()); } catch (e) { toast('Erro ao gerar Excel: ' + e.message, true); } break;
    case 'excelEnviar': try { await excelEnviar(); } catch (e) { toast('Erro ao enviar: ' + e.message, true); } break;
    case 'conectar': {
      try { const cfg = interpretarConfig(document.getElementById('fbcfg').value); salvarConfigFirebase(cfg); toast('Configuração salva. Entrando…'); setTimeout(() => location.reload(), 600); }
      catch (e) { toast(e.message, true); }
      break;
    }
    case 'voltarFirebase': usarFirebasePadrao(); location.reload(); break;
    case 'sair': await S.store.sair(); location.reload(); break;
    case 'desconectar': if (confirm('Voltar ao modo local neste aparelho? (os dados no Firebase continuam lá)')) { salvarConfigFirebase(null); location.reload(); } break;
  }
});

// redesenha a tela mantendo o foco no campo para onde o usuário foi
async function redesenhar(fn) {
  await new Promise((r) => setTimeout(r, 0)); // espera o foco ir para o próximo campo
  const a = document.activeElement;
  const sel = a && a !== document.body && a.matches('input,textarea,select')
    ? (a.dataset.folhaProx ? `[data-folha-prox="${a.dataset.folhaProx}"]` : a.dataset.fitem ? `[data-fitem="${a.dataset.fitem}"][data-k="${a.dataset.k}"][data-i="${a.dataset.i}"][data-c="${a.dataset.c}"]`
      : ['data-pg', 'data-campo', 'data-folha', 'id'].map((k) => a.getAttribute(k) ? `[${k}="${a.getAttribute(k)}"]${k === 'data-folha' ? `[data-k="${a.dataset.k}"]` : ''}` : '').find(Boolean)) : null;
  await fn();
  if (sel) { const n = document.querySelector(sel); if (n) { n.focus(); if (n.select) n.select(); } }
}

// campos de valor aceitam conta: "=6378+1278,9" ou "6378+1278,9" vira 7656,90 ao sair do campo (ou Enter)
function calcExpr(txt) {
  let t = String(txt || '').trim().replace(/^=/, '').replace(/\s/g, '').replace(/R\$/gi, '');
  if (!t || !/[0-9]/.test(t)) return null;
  // número brasileiro: 1.278,90 → 1278.90 ; 1278,9 → 1278.9
  t = t.replace(/\d[\d.]*(,\d+)?/g, (m) => (m.includes(',') ? m.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(m) ? m.replace(/\./g, '') : m)));
  t = t.replace(/x/gi, '*');
  if (!/^[0-9.+\-*/()]+$/.test(t)) return null;
  try { const v = Function(`"use strict";return (${t})`)(); return Number.isFinite(v) ? Math.round(v * 100) / 100 : null; } catch (e) { return null; }
}
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (!(el instanceof HTMLInputElement) || el.getAttribute('inputmode') !== 'decimal') return;
  const v = el.value.trim();
  if (!(v.startsWith('=') || /\d\s*[+*/x]\s*[\d(]/i.test(v) || /\d\s*-\s*\d/.test(v))) return;
  const r = calcExpr(v); if (r == null) { toast('Não entendi a conta: use números e + − × ÷', true); return; }
  el.value = fmtN(r);
  el.dispatchEvent(new Event('input', { bubbles: true })); // atualiza quem acompanha a digitação
}, true);
$app.addEventListener('input', (ev) => {
  const el = ev.target;
  if (S.despEd && (el.dataset.ed || el.dataset.edi != null)) {
    const d = S.despEd.d;
    if (el.dataset.ed) d[el.dataset.ed] = el.dataset.ed === 'valor' ? num(el.value) : el.value;
    else {
      const it = d.itens[+el.dataset.edi]; it[el.dataset.k] = el.value;
      if (el.dataset.k === 'mat') { const m = S.cfg.materiais.find((x) => x.nome === el.value); const u = el.parentNode.querySelector('[data-k=un]'); if (m && m.un && u && !u.value) { u.value = m.un; it.un = m.un; } }
      const sm = document.getElementById('somaDesp'); if (sm) sm.textContent = brl(C.valorDesp({ itens: d.itens.map((i) => ({ valor: num(i.valor) })) }));
    }
    return;
  }
  if (ev.target.id === 'placaSul') { mostrarPlaca(); return; }
  if (ev.target.id === 'motSul') { ev.target.dataset.auto = ''; mostrarPlaca(true); return; }
  if (ev.target.id === 'cortNome') { S.cortNome = ev.target.value; return; }
  if (ev.target.id !== 'detNome') return;
  const m = ((S.cfg.nomes || {})[S.detAberto] || []).find((x) => x.nome === ev.target.value);
  const v = document.getElementById('detValor');
  if (m && v && !v.value) v.value = fmtN(m.valor);
});

$app.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (S.leitura && !el.closest('.livre')) { toast('Seu acesso é só de visualização', true); return; }
  if (['detNome', 'detValor', 'detObs', 'placaSul', 'motSul', 'modSul', 'ticketSul', 'motPadrao', 'cortNome'].includes(el.id)) return;
  if (el.dataset.act === 'irData' && el.value) { location.hash = '#/hoje/' + el.value; return; }
  if (el.dataset.act === 'feriado') { const d = diaAtual(); if (el.checked) d.feriado = true; else delete d.feriado; salvarMes(S.ctxDia.mk); telaDia(S.ctxDia.iso); return; }
  if (el.id === 'assinArq' && el.files[0]) { try { S.cfg.assinatura = await processarAssinatura(el.files[0]); await salvarCfg(); toast('Assinatura salva'); telaAjustes(); } catch (e) { toast(e.message, true); } return; }
  if (el.dataset.assinNome != null) { S.cfg.assinaturaNome = el.value.trim() || 'Alexandre Rosa'; await salvarCfg(); status('Salvo ✓'); return; }
  if (el.id === 'convArq' && el.files[0]) { const f = el.files[0]; try { await processarConvenio(await V.lerArquivo(f.name, await f.arrayBuffer()), f.name); } catch (e) { toast(e.message, true); } return; }
  if (el.dataset.conv) { const c = S.cfg.convSab = { ...(S.cfg.convSab || {}), ...cfgConv(), regraRevista: true }; const k = el.dataset.conv; c[k] = ['valorDia', 'vagas', 'valorExtra'].includes(k) ? num(el.value) : el.value; await salvarCfg(); status('Salvo ✓'); return; }
  if (el.dataset.pg && S.ctxDia) {
    const d = diaAtual(); d.pg = d.pg || {}; const v = num(el.value), k = el.dataset.pg;
    if (k === 'deb') { d.pgBruto = d.pgBruto || {}; if (v) d.pgBruto.deb = v; else delete d.pgBruto.deb; }
    else if (v) d.pg[k] = v; else delete d.pg[k];
    // débito líquido = total digitado − dinheiro do dia
    if (d.pgBruto && d.pgBruto.deb != null) { const liq = C.r2(Math.max(0, d.pgBruto.deb - (d.pg.din || 0))); if (liq) d.pg.deb = liq; else delete d.pg.deb; }
    else if (k === 'deb') delete d.pg.deb;
    salvarMes(S.ctxDia.mk); redesenhar(() => telaDia(S.ctxDia.iso)); return;
  }
  if (el.dataset.campo && S.ctxDia) {
    const d = diaAtual(); const k = el.dataset.campo;
    d[k] = k === 'obs' ? el.value : (k === 'valor' ? num(el.value) : Math.round(num(el.value)));
    if (k !== 'obs') { delete d.legado; delete d.premioLeg; S.abrirPlanilha = true; if (!d[k]) delete d[k]; }
    salvarMes(S.ctxDia.mk); if (k !== 'obs') redesenhar(() => telaDia(S.ctxDia.iso)); return;
  }
  if (el.dataset.escFn) {
    const ce = cfgEscala(), d = el.dataset.escFn, cur = [...(ce.funcionamento[d] || E.FUNC_PADRAO[d])];
    cur[+el.dataset.i] = el.value; ce.funcionamento[d] = cur; S.cfg.escala = ce; await salvarCfg(); agendarPortal(); status('Salvo ✓'); redesenhar(() => telaEscala(S.ctxEscala)); return;
  }
  if (el.dataset.escLei) { const ce = cfgEscala(); ce[el.dataset.escLei] = el.value; S.cfg.escala = ce; await salvarCfg(); agendarPortal(); status('Salvo ✓'); telaEscala(S.ctxEscala); return; }
  if (el.dataset.escDesde) { const ce = cfgEscala(); ce.desde = el.value || E.DESDE_PADRAO; S.cfg.escala = ce; await salvarCfg(); agendarPortal(); toast('Salvo'); telaEscala(S.ctxEscala); return; }
  if (el.dataset.socioEdita) { const id = el.dataset.socioEdita, x = await S.store.get('socios', id); await S.store.set('socios', id, { ...(x || {}), podeEditar: el.checked }); toast(el.checked ? 'Edição liberada' : 'Agora só visualização'); return; }
  if (el.dataset.fer) {
    const f = S.funcs.find((x) => x.id === el.dataset.fer), v = (f.ferias || []).find((x) => x.id === el.dataset.id);
    if (v) { v[el.dataset.k] = el.value; if (v.ini && v.fim && v.fim < v.ini) { toast('O fim é antes do início', true); return; } await salvarFunc(f); agendarPortal(); status('Salvo ✓'); redesenhar(() => telaFerias()); }
    return;
  }
  if (el.dataset.pontoCfg) {
    const k = el.dataset.pontoCfg, loc = await localTrabalho(), v = num(el.value);
    loc[k] = k === 'raio' ? Math.max(30, v || 150) : k === 'divisor' ? (v || 220) : Math.max(0, v); await S.store.set('config', 'local', loc); toast('Salvo'); return;
  }
  if (el.dataset.pm) {
    const fid = el.dataset.pm, dia = el.dataset.dia, id = el.dataset.id;
    try {
      if (!el.value) { if (id) await S.store.delPonto(fid, id); }
      else {
        const [hh, mi] = el.value.split(':').map(Number), [yy, mm, dd] = dia.split('-').map(Number), ts = new Date(yy, mm - 1, dd, hh, mi).getTime();
        const por = (S.store.usuario() || {}).email || '';
        if (id) await S.store.updPonto(fid, id, { manual: true, por }, ts);
        else await S.store.addPonto(fid, { tipo: el.dataset.tipo, dia, manual: true, por }, ts);
      }
      status('Salvo ✓'); redesenhar(() => telaPontoEquipe(S.ctxPonto));
    } catch (e) { toast('Não consegui salvar: ' + e.message, true); }
    return;
  }
  if (el.dataset.pextra) {
    const fid = el.dataset.pextra, dia = el.dataset.dia, mk = mkDe(dia), M = await mes(mk), f = S.funcs.find((x) => x.id === fid);
    await definirExtra(fid, dia, Math.min(lerDuracao(el.value), Number(el.dataset.max) || 0)); return;
  }
  if (el.dataset.cct || el.dataset.cctp) {
    const c = S.cfg.cct = S.cfg.cct || {};
    if (el.dataset.cct) {
      const k = el.dataset.cct;
      if (k === 'adocao') c.adocao = el.value || K.CCT_PADRAO.adocao;
      else if (/Manual$/.test(k)) c[k] = el.value.trim() === '' ? null : num(el.value);
      else if (el.value.trim() === '' || !num(el.value)) delete c[k]; // vazio volta ao valor da convenção
      else c[k] = num(el.value);
    } else {
      const pp = c.pessoas = c.pessoas || {}, e = pp[el.dataset.cctp] = pp[el.dataset.cctp] || {}, k = el.dataset.k;
      if (el.type === 'checkbox') e[k] = el.checked;
      else if (k === 'funcao') { e.funcao = el.value; delete e.insal; }
      else if (el.value.trim() === '') delete e[k];
      else e[k] = num(el.value);
    }
    await salvarCfg(); status('Salvo ✓'); redesenhar(() => telaCCT()); return;
  }
  if (el.id === 'verComoSel') { if (el.value) location.hash = `#/vercomo/${encodeURIComponent(el.value)}`; return; }
  if (el.dataset.gratif) {
    if (S.leitura) return;
    const mk = el.dataset.gratif, M = await mes(mk); M.gratifFora = !el.checked;
    M.folhaApp = true; salvarMes(mk); await gravarMes(mk).catch(() => {}); agendarPortal();
    toast(el.checked ? 'Gratificações incluídas no PIX' : 'Gratificações fora do PIX deste pagamento'); redesenhar(() => telaEquipe(S.ctxEquipe)); return;
  }
  if (el.dataset.vapix) {
    if (S.leitura) return;
    const mkP = el.dataset.vapix, Mp = await mes(mkP);
    if (el.checked) delete Mp.vaCartao; else Mp.vaCartao = true;
    Mp.folhaApp = true; salvarMes(mkP); await gravarMes(mkP).catch(() => {}); agendarPortal();
    toast(el.checked ? `VA de ${nomeMes(mkP).split(' ')[0]} somado no PIX` : `VA de ${nomeMes(mkP).split(' ')[0]} no cartão (fora do PIX)`); redesenhar(() => telaEquipe(S.ctxEquipe)); return;
  }
  if (el.dataset.premioate) {
    if (S.leitura) return;
    const mk = el.dataset.premioate, M = await mes(mk);
    if (el.value) M.premioAte = el.value; else delete M.premioAte;
    M.folhaApp = true; salvarMes(mk); await gravarMes(mk).catch(() => {}); agendarPortal();
    toast(el.value ? `Premiação de ${nomeMes(mk).split(' ')[0]} contada até ${dataBR(el.value).slice(0, 5)}; o resto entra no próximo pagamento` : 'Premiação do mês inteiro'); redesenhar(() => telaEquipe(S.ctxEquipe)); return;
  }
  if (el.dataset.vaferias || el.dataset.vaferiasf) {
    if (S.leitura) return;
    const mkP = el.dataset.vaferias || el.dataset.mk, Mp = await mes(mkP);
    if (el.dataset.vaferias) {
      if (el.checked) Mp.vaFerias = true; else delete Mp.vaFerias;
      delete Mp.vaNao; for (const fo of Object.values(Mp.folha || {})) { delete fo.vaFerias; delete fo.vaOff; } // a escolha geral vale para todos
    } else { Mp.folha = Mp.folha || {}; const fo = Mp.folha[el.dataset.vaferiasf] = Mp.folha[el.dataset.vaferiasf] || {}; fo.vaFerias = el.checked; }
    Mp.folhaApp = true; salvarMes(mkP); await gravarMes(mkP).catch(() => {}); agendarPortal();
    toast(el.checked ? 'VA dos dias de férias será pago' : 'Sem VA nos dias de férias'); redesenhar(() => telaEquipe(S.ctxEquipe)); return;
  }
  if (el.dataset.fixobase) {
    const f = S.funcs.find((x) => x.id === el.dataset.fixobase); if (!f || S.leitura) return;
    f.fixos[+el.dataset.i].base = el.value; S.fichaAberta = f.id; await salvarFunc(f); toast('Base atualizada'); telaEquipe(S.ctxEquipe); return;
  }
  if (el.dataset.folhaProx) {
    const mkP = somaMes(S.ctxEquipe, 1), Mp = await mes(mkP); Mp.folha = Mp.folha || {};
    (Mp.folha[el.dataset.folhaProx] = Mp.folha[el.dataset.folhaProx] || {}).vtDias = num(el.value);
    salvarMes(mkP); redesenhar(() => telaEquipe(S.ctxEquipe)); return;
  }
  if (el.dataset.fitem) {
    const mk = S.ctxEquipe, M = S.meses[mk]; M.folha = M.folha || {};
    const lst = (M.folha[el.dataset.fitem] = M.folha[el.dataset.fitem] || {})[el.dataset.k] || [];
    const it = lst[+el.dataset.i]; if (!it) return;
    it[el.dataset.c] = el.dataset.c === 'valor' ? num(el.value) : el.value;
    salvarMes(mk); if (el.dataset.c === 'valor') redesenhar(() => telaEquipe(mk)); return;
  }
  if (el.dataset.folha) {
    const mk = S.ctxEquipe, M = S.meses[mk], id = el.dataset.folha, k = el.dataset.k;
    M.folha = M.folha || {}; M.folha[id] = M.folha[id] || {};
    if (k === 'premioManual') delete M.folha[id].premioOrigem;
    if (k === 'premioManual' && el.value.trim() === '') delete M.folha[id][k];
    else M.folha[id][k] = k === 'obs' ? el.value : num(el.value);
    salvarMes(mk); if (k !== 'obs') redesenhar(() => telaEquipe(mk)); return;
  }
  if (el.dataset.ed || el.dataset.edi != null) return;
  if (el.dataset.cad) {
    const item = S.cfg[el.dataset.cad][+el.dataset.i];
    const v = el.value.trim(); if (el.dataset.k === 'nome' && !v) { el.value = item.nome; return; }
    item[el.dataset.k] = v; await salvarCfg(); status('Salvo ✓'); return;
  }
  if (el.dataset.campoCx) {
    const c = campos().find((x) => x.k === el.dataset.campoCx);
    if (el.dataset.k === 'nome') { if (el.value.trim()) c.nome = el.value.trim(); } else c.detalhar = el.checked;
    await salvarCfg(); status('Salvo ✓'); return;
  }
  if (el.dataset.preco != null) { const p = S.cfg.precos[+el.dataset.preco]; p[el.dataset.k] = el.dataset.k === 'valor' ? num(el.value) : el.value; await salvarCfg(); status('Salvo ✓'); return; }
  if (el.dataset.fixa != null) { const p = S.cfg.despesasFixas[+el.dataset.fixa]; p[el.dataset.k] = el.dataset.k === 'valor' ? num(el.value) : el.value; await salvarCfg(); status('Salvo ✓'); return; }
});

// Enter no campo de placa/valor adiciona direto
$app.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  if (ev.target.id === 'ticketSul') { ev.preventDefault(); document.getElementById('placaSul').focus(); }
  if (ev.target.id === 'cortNome') { ev.preventDefault(); ev.target.blur(); }
  if (['placaSul', 'motSul', 'modSul'].includes(ev.target.id)) { ev.preventDefault(); document.querySelector('[data-act=addSulgas]').click(); }
  if (ev.target.id === 'outroValor') { ev.preventDefault(); document.querySelector('[data-act=addOutro]').click(); }
  if (['detNome', 'detValor', 'detObs'].includes(ev.target.id)) { ev.preventDefault(); document.querySelector('[data-act=addDet]').click(); }
});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js');
iniciar();
