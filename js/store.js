// Camada de dados com dois modos:
//  - "firebase": Firestore + login por e-mail/senha (dados na nuvem, sincronizados)
//  - "local": salvo só neste aparelho (para testar antes de configurar o Firebase)
// Coleções: config/app, funcionarios/{id}, frota/lista, meses/{AAAA-MM}

import { FIREBASE_PADRAO } from './firebase-config.js?v=2.71.0';
import { mesclar } from './mesclar.js?v=2.71.0';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const LS_CFG = 'anita.firebaseConfig';
const LS_PREFIX = 'anita.db.';
const LS_LOCAL = 'anita.modoLocal';



const limpa = (o) => JSON.parse(JSON.stringify(o)); // Firestore não aceita undefined

class LocalStore {
  constructor() { this.modo = 'local'; }
  async init() { return true; }
  async get(col, id) { const v = localStorage.getItem(`${LS_PREFIX}${col}/${id}`); return v ? JSON.parse(v) : null; }
  async set(col, id, data) { localStorage.setItem(`${LS_PREFIX}${col}/${id}`, JSON.stringify(limpa(data))); }
  async setMesclando(col, id, base, data) { const atual = await this.get(col, id); await this.set(col, id, atual ? mesclar(base, limpa(data), atual) : data); }
  async del(col, id) { localStorage.removeItem(`${LS_PREFIX}${col}/${id}`); }
  // consulta com filtros [[campo, op, valor]] (op: ==, >=, >, <=, <, in), ordem [campo, 'desc'|'asc'] e limite
  async consulta(col, conds = [], ordem = null, lim = null) {
    const val = (d, c) => c.split('.').reduce((o, k) => (o == null ? o : o[k]), d);
    const norm = (v) => (v instanceof Date ? v.getTime() : v && typeof v === 'object' && v.seconds != null ? v.seconds * 1000 : v);
    let l = (await this.list(col)).filter((d) => conds.every(([c, op, v]) => {
      const a = norm(val(d, c)), b = Array.isArray(v) ? v : norm(v);
      if (a === undefined || a === null) return false;
      return op === '==' ? a === b : op === '>=' ? a >= b : op === '>' ? a > b : op === '<=' ? a <= b : op === '<' ? a < b : op === 'in' ? b.includes(a) : false;
    }));
    if (ordem) l.sort((x, y) => { const a = norm(val(x, ordem[0])), b = norm(val(y, ordem[0])); return (a > b ? 1 : a < b ? -1 : 0) * (ordem[1] === 'desc' ? -1 : 1); });
    return lim ? l.slice(0, lim) : l;
  }
  async list(col) {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(`${LS_PREFIX}${col}/`)) out.push({ id: k.slice(LS_PREFIX.length + col.length + 1), ...JSON.parse(localStorage.getItem(k)) });
    }
    return out;
  }
  usuario() { return { email: 'neste aparelho' }; }
  async sair() {}
  // ponto: subcoleção ponto/{func}/marcas
  _pk(fid) { return `${LS_PREFIX}ponto/${fid}`; }
  _pl(fid) { try { return JSON.parse(localStorage.getItem(this._pk(fid)) || '[]'); } catch { return []; } }
  async addPonto(fid, data, ts) { const l = this._pl(fid); const m = { ...limpa(data), id: 'p' + Date.now() + Math.random().toString(36).slice(2, 6), ts: ts ? +ts : Date.now() }; l.push(m); localStorage.setItem(this._pk(fid), JSON.stringify(l)); return m; }
  // grava com hora do servidor nos campos indicados ('criado' ou 'nf.em'); junta=true atualiza o documento
  async setHora(col, id, data, campos = [], junta = false) {
    const o = limpa(data);
    for (const c of campos) { const [a, b] = c.split('.'); if (b) o[a] = { ...(o[a] || {}), [b]: Date.now() }; else o[a] = Date.now(); }
    await this.set(col, id, junta ? { ...((await this.get(col, id)) || {}), ...o } : o);
  }
  async comunicadosPublicados() { return (await this.list('comunicados')).filter((c) => c.publicado); }
  async perfilNF() { try { return JSON.parse(localStorage.getItem('anita.localNF') || 'null'); } catch { return null; } }
  async marcarLido(com, fid) { localStorage.setItem(`${LS_PREFIX}comunicadosLidos/${com}_${fid}`, JSON.stringify({ com, fid, em: Date.now() })); }
  async listPonto(fid, de, ate) { return this._pl(fid).filter((m) => m.dia >= de && m.dia <= ate).sort((a, b) => a.ts - b.ts); }
  async updPonto(fid, id, data, ts) { localStorage.setItem(this._pk(fid), JSON.stringify(this._pl(fid).map((m) => (m.id === id ? { ...m, ...limpa(data), ts: ts ? +ts : m.ts } : m)))); }
  async delPonto(fid, id) { localStorage.setItem(this._pk(fid), JSON.stringify(this._pl(fid).filter((m) => m.id !== id))); }
  async perfilSocio() { try { return JSON.parse(localStorage.getItem('anita.localSocio') || 'null'); } catch { return null; } }
  async perfil() { const f = localStorage.getItem('anita.localFunc'); return f ? { funcId: f, nome: localStorage.getItem('anita.localFuncNome') || '', nf: localStorage.getItem('anita.localFuncNF') === '1', compras: localStorage.getItem('anita.localFuncCP') === '1', caixa: localStorage.getItem('anita.localFuncCX') === '1' } : null; }
  async confirmarAdmin() { return true; }
  async registrarAcesso() {}
  async lerServidor(col, id) { return this.get(col, id); }
  async criarAcesso(email) { return 'local-' + email.split('@')[0]; }
  async trocarSenha() {}
}

class FirebaseStore {
  // dentro do Baquiano (embutido) nada fica guardado no aparelho: nem a sessão, nem os dados
  constructor(cfg, embutido = false) { this.cfg = cfg; this.modo = 'firebase'; this.embutido = embutido; }
  async init() {
    const [{ initializeApp }, fs, au] = await Promise.all([
      import(FB + 'firebase-app.js'), import(FB + 'firebase-firestore.js'), import(FB + 'firebase-auth.js'),
    ]);
    this.fs = fs; this.au = au;
    this.app = initializeApp(this.cfg);
    if (this.embutido) {
      this.db = fs.initializeFirestore(this.app, { localCache: fs.memoryLocalCache() });
      this.auth = au.initializeAuth(this.app, { persistence: au.inMemoryPersistence });
      this.user = null;
      return false;
    }
    try {
      this.db = fs.initializeFirestore(this.app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    } catch (e) { this.db = fs.getFirestore(this.app); }
    this.auth = au.getAuth(this.app);
    await au.setPersistence(this.auth, au.browserLocalPersistence);
    this.user = await new Promise((res) => { const off = au.onAuthStateChanged(this.auth, (u) => { off(); res(u); }); });
    // sessão guardada pode ter sido revogada (ex.: senha trocada): confere com o servidor
    if (this.user && navigator.onLine !== false) {
      try { await this.user.getIdToken(true); }
      catch (e) {
        if (/user-token-expired|user-disabled|user-not-found|invalid-user-token|requires-recent-login|invalid-credential/.test(e.code || e.message || '')) { await au.signOut(this.auth); this.user = null; this.sessaoExpirou = true; }
      }
    }
    return !!this.user;
  }
  async entrar(email, senha) { const c = await this.au.signInWithEmailAndPassword(this.auth, email, senha); this.user = c.user; }
  async entrarComToken(token) { const c = await this.au.signInWithCustomToken(this.auth, token); this.user = c.user; }
  usuario() { return this.user; }
  // ao sair, apaga também os dados guardados no aparelho, para o próximo usuário não ver nada do anterior
  async sair() {
    await this.au.signOut(this.auth); this.user = null;
    try { await this.fs.terminate(this.db); await this.fs.clearIndexedDbPersistence(this.db); } catch (e) { /* segue */ }
  }
  async _(op, caminho, fn) {
    try { return await fn(); }
    catch (e) { e.caminho = caminho; e.op = op; throw e; }
  }
  async get(col, id) { return this._('ler', `${col}/${id}`, async () => { const s = await this.fs.getDoc(this.fs.doc(this.db, col, id)); return s.exists() ? s.data() : null; }); }
  async set(col, id, data) { return this._('gravar', `${col}/${id}`, () => this.fs.setDoc(this.fs.doc(this.db, col, id), limpa(data))); }
  // grava só o que eu mudei desde que li (base), por cima do que está no servidor: duas pessoas podem mexer no mesmo mês.
  // Sem internet não dá para comparar: grava como sempre, e o Firebase envia quando a conexão voltar.
  async setMesclando(col, id, base, data) {
    const fs = this.fs, ref = fs.doc(this.db, col, id), meu = limpa(data);
    if (navigator.onLine === false) return this.set(col, id, meu);
    try {
      return await this._('gravar', `${col}/${id}`, () => fs.runTransaction(this.db, async (t) => {
        const s = await t.get(ref); t.set(ref, s.exists() ? limpa(mesclar(base, meu, s.data())) : meu);
      }));
    } catch (e) {
      if (/unavailable|offline|deadline/i.test(e.code || e.message || '')) return this.set(col, id, meu);
      throw e;
    }
  }
  async del(col, id) { return this._('apagar', `${col}/${id}`, () => this.fs.deleteDoc(this.fs.doc(this.db, col, id))); }
  async list(col) { return this._('ler', col, async () => { const q = await this.fs.getDocs(this.fs.collection(this.db, col)); return q.docs.map((d) => ({ id: d.id, ...d.data() })); }); }
  // consulta filtrada no servidor: lê só o que interessa (economiza leituras do plano gratuito)
  async consulta(col, conds = [], ordem = null, lim = null) {
    const fs = this.fs;
    return this._('ler', col, async () => {
      const partes = conds.map(([c, op, v]) => fs.where(c, op, v));
      if (ordem) partes.push(fs.orderBy(ordem[0], ordem[1] || 'asc'));
      if (lim) partes.push(fs.limit(lim));
      const q = await fs.getDocs(fs.query(fs.collection(this.db, col), ...partes));
      return q.docs.map((d) => ({ id: d.id, ...d.data() }));
    });
  }
  // ---- ponto: ponto/{func}/marcas/{id}; o horário vem do servidor (as regras conferem) ----
  async addPonto(fid, data, ts) {
    const fs = this.fs;
    return this._('gravar', `ponto/${fid}`, async () => {
      const r = await fs.addDoc(fs.collection(this.db, 'ponto', fid, 'marcas'), { ...limpa(data), ts: ts ? fs.Timestamp.fromDate(new Date(+ts)) : fs.serverTimestamp() });
      return { id: r.id, ...data, ts: ts ? +ts : Date.now() };
    });
  }
  async setHora(col, id, data, campos = [], junta = false) {
    const fs = this.fs, o = limpa(data);
    for (const c of campos) { const [a, b] = c.split('.'); if (b) o[a] = { ...(o[a] || {}), [b]: fs.serverTimestamp() }; else o[a] = fs.serverTimestamp(); }
    return this._('gravar', `${col}/${id}`, () => (junta ? fs.updateDoc(fs.doc(this.db, col, id), o) : fs.setDoc(fs.doc(this.db, col, id), o)));
  }
  async comunicadosPublicados() {
    const fs = this.fs;
    return this._('ler', 'comunicados', async () => { const q = await fs.getDocs(fs.query(fs.collection(this.db, 'comunicados'), fs.where('publicado', '==', true))); return q.docs.map((d) => ({ id: d.id, ...d.data() })); });
  }
  // o que o perfil "Nota fiscal" com Contas a pagar pode ler (o mesmo filtro que as regras exigem)
  async contasLiberadas() {
    const fs = this.fs;
    return this._('ler', 'contas', async () => { const q = await fs.getDocs(fs.query(fs.collection(this.db, 'contas'), fs.where('tipo', '==', 'pagar'), fs.where('sigilosa', '==', false))); return q.docs.map((d) => ({ id: d.id, ...d.data() })); });
  }
  async perfilNF() { return this.user && this.user.email ? this.lerPerfil('perfisNF', this.user.email.toLowerCase()) : null; }
  async marcarLido(com, fid) {
    const fs = this.fs;
    return this._('gravar', `comunicadosLidos/${com}_${fid}`, () => fs.setDoc(fs.doc(this.db, 'comunicadosLidos', `${com}_${fid}`), { com, fid, em: fs.serverTimestamp() }));
  }
  async listPonto(fid, de, ate) {
    const fs = this.fs;
    return this._('ler', `ponto/${fid}`, async () => {
      const q = await fs.getDocs(fs.query(fs.collection(this.db, 'ponto', fid, 'marcas'), fs.where('dia', '>=', de), fs.where('dia', '<=', ate)));
      return q.docs.map((d) => { const x = d.data(); return { id: d.id, ...x, ts: x.ts && x.ts.toMillis ? x.ts.toMillis() : Date.now() }; }).sort((a, b) => a.ts - b.ts);
    });
  }
  async updPonto(fid, id, data, ts) { const fs = this.fs; return this._('gravar', `ponto/${fid}`, () => fs.updateDoc(fs.doc(this.db, 'ponto', fid, 'marcas', id), { ...limpa(data), ...(ts ? { ts: fs.Timestamp.fromDate(new Date(+ts)) } : {}) })); }
  async delPonto(fid, id) { return this._('apagar', `ponto/${fid}`, () => this.fs.deleteDoc(this.fs.doc(this.db, 'ponto', fid, 'marcas', id))); }
  // documentos que definem quem a pessoa é: sempre do servidor (o cache do aparelho pode ser de outro usuário).
  // Sem conexão, usa o cache; se não houver, lança erro 'sem-conexao' (nunca "adivinha" o perfil).
  async lerPerfil(col, id) {
    const ref = this.fs.doc(this.db, col, id);
    try { const s = await this.fs.getDocFromServer(ref); return s.exists() ? s.data() : null; }
    catch (e) {
      if (/permission|insufficient/i.test(e.code || e.message || '')) return null;
      try { const s = await this.fs.getDocFromCache(ref); return s.exists() ? s.data() : null; }
      catch (e2) { const er = new Error('sem-conexao'); er.code = 'sem-conexao'; throw er; }
    }
  }
  async perfil() { return this.user ? this.lerPerfil('equipeAcesso', this.user.uid) : null; }
  async perfilSocio() { return this.user && this.user.email ? this.lerPerfil('socios', this.user.email.toLowerCase()) : null; }
  async lerServidor(col, id) { const s = await this.fs.getDocFromServer(this.fs.doc(this.db, col, id)); return s.exists() ? s.data() : null; }
  // registro de cada entrada no app (quem, como o app o reconheceu, aparelho, hora do servidor)
  async registrarAcesso(papel, extra = {}) {
    if (!this.user) return;
    const fs = this.fs, id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try { await fs.setDoc(fs.doc(this.db, 'logAcessos', id), { email: (this.user.email || '').toLowerCase(), uid: this.user.uid, papel, aparelho: navigator.userAgent.slice(0, 160), ...extra, em: fs.serverTimestamp() }); } catch (e) { /* sem registro */ }
  }
  // administrador = quem as regras do Firebase deixam ler a configuração. true / false / null (sem conexão para conferir)
  async confirmarAdmin() {
    try { await this.fs.getDocFromServer(this.fs.doc(this.db, 'config', 'app')); return true; }
    catch (e) { return /permission|insufficient/i.test(e.code || e.message || '') ? false : null; }
  }
  // cria a conta do funcionário num app secundário, para não derrubar o login de quem está usando
  async criarAcesso(email, senha) {
    const { initializeApp, deleteApp } = await import(FB + 'firebase-app.js');
    const sec = initializeApp(this.cfg, 'acesso' + Date.now());
    try {
      const a2 = this.au.getAuth(sec);
      const c = await this.au.createUserWithEmailAndPassword(a2, email, senha);
      await this.au.signOut(a2);
      return c.user.uid;
    } finally { await deleteApp(sec); }
  }
  async trocarSenha(nova) { await this.au.updatePassword(this.user, nova); }
}

export function lerConfigFirebase() {
  if (localStorage.getItem(LS_LOCAL) === '1') return null;
  try { return JSON.parse(localStorage.getItem(LS_CFG) || 'null') || FIREBASE_PADRAO; } catch { return FIREBASE_PADRAO; }
}
export function salvarConfigFirebase(cfg) {
  if (cfg) { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); localStorage.removeItem(LS_LOCAL); }
  else { localStorage.removeItem(LS_CFG); localStorage.setItem(LS_LOCAL, '1'); }
}
export function usarFirebasePadrao() { localStorage.removeItem(LS_CFG); localStorage.removeItem(LS_LOCAL); }

// Aceita o trecho copiado do console do Firebase (objeto JS) ou JSON puro
export function interpretarConfig(txt) {
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Não encontrei a configuração { ... }');
  const obj = {};
  for (const k of ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']) {
    const r = m[0].match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`));
    if (r) obj[k] = r[1];
  }
  if (!obj.apiKey || !obj.projectId) throw new Error('Faltam apiKey ou projectId');
  return obj;
}

export function criarStore(embutido = false) {
  if (embutido) return new FirebaseStore(FIREBASE_PADRAO, true);
  const cfg = lerConfigFirebase();
  return cfg ? new FirebaseStore(cfg) : new LocalStore();
}
