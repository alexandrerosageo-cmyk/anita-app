// Entrada direta pelo Baquiano: o app aberto dentro da aba Anita Parking recebe a entrada da pessoa já logada lá.
// Só vale dentro do quadro do Baquiano (?baquiano=1) e só aceita mensagem dos endereços dele. Fora disso, nada muda.
export const ORIGENS = ['https://sistema-anglo-poa.web.app', 'https://sistema-anglo-poa.firebaseapp.com'];

export const noBaquiano = (janela = window) => janela.parent !== janela && new URLSearchParams(janela.location.search).get('baquiano') === '1';

export function avisar(tipo, janela = window, extra = {}) { for (const o of ORIGENS) janela.parent.postMessage({ ...extra, tipo }, o); }

// avisa que abriu e espera a entrada (token de uso imediato); null se não vier a tempo
export function esperarEntrada(janela = window, limite = 40000) {
  return new Promise((ok) => {
    const fim = (v) => { janela.removeEventListener('message', ouvir); clearTimeout(t); ok(v); };
    const ouvir = (e) => {
      if (!ORIGENS.includes(e.origin) || e.source !== janela.parent) return;
      if (e.data && e.data.tipo === 'baquiano:entrada' && typeof e.data.token === 'string') fim(e.data.token);
    };
    const t = setTimeout(() => fim(null), limite);
    janela.addEventListener('message', ouvir);
    avisar('anita:pronto', janela);
  });
}

// Botão "Voltar ao Baquiano": o quadro vai fechar. Grava antes o que ainda não foi salvo e responde se deu certo.
export function antesDeSair(gravar, janela = window) {
  janela.addEventListener('message', async (e) => {
    if (!ORIGENS.includes(e.origin) || e.source !== janela.parent || !e.data || e.data.tipo !== 'baquiano:sair') return;
    let salvo = true;
    try { await gravar(); } catch { salvo = false; }
    avisar('anita:pode-sair', janela, { salvo });
  });
}
