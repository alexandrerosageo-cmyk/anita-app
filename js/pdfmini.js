// Gerador de PDF mínimo (sem bibliotecas): texto Helvetica, linhas, retângulos e imagens JPEG.
// Feito para gerar no próprio celular um arquivo PDF de verdade, que pode ser compartilhado (WhatsApp etc.).
// Coordenadas em pontos, a partir do canto superior esquerdo da página A4 (595 × 842).

const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const CP1252 = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };

// texto → bytes WinAnsi (caracteres fora do Latin-1 viram '?')
function codigos(t) {
  const out = [];
  for (const ch of String(t)) {
    const c = ch.codePointAt(0);
    if (CP1252[ch]) out.push(CP1252[ch]);
    else if (c < 256) out.push(c);
    else out.push(63);
  }
  return out;
}
function largura(t, tam, negrito) {
  const tab = negrito ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of String(t)) {
    let c = ch.codePointAt(0);
    if (c < 32 || c > 126) { const base = ch.normalize('NFD')[0]; c = base.codePointAt(0); }
    w += (c >= 32 && c <= 126) ? tab[c - 32] : 556;
  }
  return (w * tam) / 1000;
}
const cor = (c) => { const h = (c || '#000000').replace('#', ''); return [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); };
const num = (n) => (Math.round(n * 100) / 100).toString();

export class PdfMini {
  constructor(o = {}) { this.W = o.paisagem ? 842 : 595; this.H = o.paisagem ? 595 : 842; this.paginas = []; this.imagens = []; this.novaPagina(); }
  novaPagina() { this.cmd = []; this.paginas.push(this.cmd); }
  // texto: { tam, negrito, cor, alinha: 'esq'|'dir'|'centro' }
  texto(x, y, t, o = {}) {
    const tam = o.tam || 10, bold = !!o.negrito;
    let xx = x; const w = largura(t, tam, bold);
    if (o.alinha === 'dir') xx = x - w; else if (o.alinha === 'centro') xx = x - w / 2;
    const bytes = codigos(t).map((b) => (b === 40 || b === 41 || b === 92 ? '\\' + String.fromCharCode(b) : String.fromCharCode(b))).join('');
    this.cmd.push(`BT /${bold ? 'F2' : 'F1'} ${tam} Tf ${cor(o.cor)} rg ${num(xx)} ${num(this.H - y)} Td (${bytes}) Tj ET`);
    return w;
  }
  largura(t, tam, negrito) { return largura(t, tam, negrito); }
  // corta o texto para caber na largura
  caber(t, wmax, tam, negrito) { let s = String(t); if (largura(s, tam, negrito) <= wmax) return s; while (s.length > 1 && largura(s + '…', tam, negrito) > wmax) s = s.slice(0, -1); return s + '…'; }
  retangulo(x, y, w, h, o = {}) {
    const op = o.preenche && o.borda ? 'B' : o.preenche ? 'f' : 'S';
    this.cmd.push(`${o.preenche ? cor(o.preenche) + ' rg ' : ''}${o.borda ? cor(o.borda) + ' RG ' : ''}${num(o.espessura || 0.6)} w ${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re ${op}`);
  }
  linha(x1, y1, x2, y2, o = {}) { this.cmd.push(`${cor(o.cor || '#cccccc')} RG ${num(o.espessura || 0.5)} w ${num(x1)} ${num(this.H - y1)} m ${num(x2)} ${num(this.H - y2)} l S`); }
  // imagem JPEG: { bytes: Uint8Array, w, h } (pixels)
  imagem(img, x, y, w, h) {
    let i = this.imagens.indexOf(img); if (i < 0) { this.imagens.push(img); i = this.imagens.length - 1; }
    this.cmd.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.H - y - h)} cm /Im${i} Do Q`);
  }
  // monta o arquivo
  gerar() {
    const partes = []; let tam = 0; const offs = [];
    const add = (s) => { const b = typeof s === 'string' ? Uint8Array.from(s, (c) => c.charCodeAt(0) & 255) : s; partes.push(b); tam += b.length; };
    const obj = (n, corpo) => { offs[n] = tam; add(`${n} 0 obj\n`); for (const c of [].concat(corpo)) add(c); add('\nendobj\n'); };
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const nPag = this.paginas.length, nImg = this.imagens.length;
    // 1 catálogo, 2 páginas, 3 F1, 4 F2, imagens 5.., depois pares (página, conteúdo)
    const imgBase = 5, pagBase = imgBase + nImg;
    const kids = this.paginas.map((_, i) => `${pagBase + i * 2} 0 R`).join(' ');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${nPag} >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    this.imagens.forEach((im, i) => obj(imgBase + i, [`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`, im.bytes, '\nendstream']));
    const xobj = nImg ? `/XObject << ${this.imagens.map((_, i) => `/Im${i} ${imgBase + i} 0 R`).join(' ')} >>` : '';
    this.paginas.forEach((cmds, i) => {
      const conteudo = cmds.join('\n');
      obj(pagBase + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xobj} >> /Contents ${pagBase + i * 2 + 1} 0 R >>`);
      const bytes = Uint8Array.from(conteudo, (c) => c.charCodeAt(0) & 255);
      obj(pagBase + i * 2 + 1, [`<< /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream']);
    });
    const total = pagBase + nPag * 2;
    const xref = tam;
    add(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let n = 1; n < total; n++) add(`${String(offs[n]).padStart(10, '0')} 00000 n \n`);
    add(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    const out = new Uint8Array(tam); let p = 0; for (const b of partes) { out.set(b, p); p += b.length; }
    return out;
  }
}

// carrega uma imagem (url ou data:) e devolve JPEG com fundo branco
export async function jpegDe(src, maxLado = 600) {
  const img = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });
  const esc = Math.min(1, maxLado / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * esc)), h = Math.max(1, Math.round(img.naturalHeight * esc));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
  const b64 = c.toDataURL('image/jpeg', 0.9).split(',')[1], bin = atob(b64);
  return { bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)), w, h };
}

// compartilha (WhatsApp etc.) ou, se o aparelho não deixar, baixa o arquivo
export async function compartilharArquivo(file, texto) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: texto }); return 'compartilhado'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelado'; }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'baixado';
}
