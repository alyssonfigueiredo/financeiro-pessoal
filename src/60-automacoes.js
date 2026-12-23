/* ---------- automações (v1.8) ----------
   Avisos, previsão, resumo semanal, pessoas recorrentes, contas a pagar,
   boleto colado, backup no servidor e classificação que aprende.
   Nada aqui reclassifica em silêncio: sugestão sempre pede confirmação. */
function prefsAuto() {
  dados.automacoes = dados.automacoes || {};
  const p = dados.automacoes;
  if (p.atualizacaoAutomatica === undefined) p.atualizacaoAutomatica = true;
  p.avisosIgnorados = p.avisosIgnorados || [];
  p.contasPagar = p.contasPagar || [];
  return p;
}
const hojeISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
function diasEntre(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }
const dataBR = iso => String(iso || '').split('-').reverse().join('/');

// Dias de vencimento e de fechamento lidos do texto de uma fatura de cartão.
function diasDaFatura(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  const DATA = '[^0-9]{0,40}?(\\d{1,2})\\s*(?:[\\/.-]\\s*\\d{1,2}|(?:de\\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez))';
  const dia = re => { const a = t.match(re), d = a ? +a[1] : 0; return d >= 1 && d <= 31 ? d : 0; };
  const vencimentoDia = dia(new RegExp('venc(?:imento|e em|e)' + DATA));
  let fechamentoDia = dia(new RegExp('fecha(?:mento|da em| em)' + DATA));
  if (!fechamentoDia) {
    // Melhor dia de compra é o dia seguinte ao fechamento.
    const melhor = dia(/melhor (?:dia|data)(?: de| para| p\/)? ?compras?[^0-9]{0,20}?(\d{1,2})/);
    if (melhor) fechamentoDia = melhor === 1 ? 31 : melhor - 1;
  }
  return { vencimentoDia, fechamentoDia };
}
// Fatura em PDF: o texto é lido no próprio aparelho, o arquivo não sai dele.
// O leitor de PDF só é baixado no primeiro uso.
const PDF_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
function carregarPdf() {
  if (window.pdfjsLib) return Promise.resolve();
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = PDF_CDN + 'pdf.min.js';
    s.crossOrigin = 'anonymous';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_CDN + 'pdf.worker.min.js'; ok(); };
    s.onerror = () => { s.remove(); falha(new Error('sem leitor')); };
    document.head.appendChild(s);
  });
}
async function textoDoPdf(arquivo, senha) {
  await carregarPdf();
  const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), password: senha || undefined }).promise;
  let texto = '';
  for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
    const conteudo = await (await doc.getPage(p)).getTextContent();
    texto += conteudo.items.map(i => i.str).join(' ') + '\n';
  }
  return texto;
}
async function lerDiasDaFaturaArquivo(arquivo, contaId) {
  const c = contas().find(x => x.id === contaId);
  if (!c || !arquivo) return;
  let texto = '';
  mostrarToast('Lendo a fatura no aparelho...');
  try {
    if (/pdf/i.test(arquivo.type) || /\.pdf$/i.test(arquivo.name || '')) {
      try { texto = await textoDoPdf(arquivo); }
      catch (e) {
        if (e?.name !== 'PasswordException') throw e;
        esconderToast();
        const senha = await perguntar('Esta fatura tem senha (em geral, os primeiros dígitos do CPF). Digite para abrir; ela não sai do aparelho.');
        if (!senha) return;
        mostrarToast('Lendo a fatura no aparelho...');
        texto = await textoDoPdf(arquivo, senha);
      }
    } else texto = await textoDaFoto(arquivo, () => {});
  } catch (e) {
    esconderToast();
    avisar(e?.name === 'PasswordException' ? 'A senha não abriu a fatura.'
      : 'Não consegui ler esse arquivo' + (e?.message === 'sem leitor' ? ': o leitor não baixou, confira a internet' : '') + '. Você pode digitar os dias nos campos.');
    return;
  }
  esconderToast();
  const d = diasDaFatura(texto);
  if (!d.vencimentoDia) { avisar('Não achei o vencimento nessa fatura. Digite o dia no campo.'); return; }
  const ok = await confirmar('Achei na fatura de ' + c.name + ': vencimento dia ' + d.vencimentoDia +
    (d.fechamentoDia ? ' e fechamento dia ' + d.fechamentoDia : '. O fechamento não aparece; o app usa 7 dias antes do vencimento') + '. Salvar?', 'Salvar');
  if (!ok) return;
  c.vencimentoDia = d.vencimentoDia;
  if (d.fechamentoDia) c.fechamentoDia = d.fechamentoDia;
  await salvar(); render();
}
function parseValorBR(texto) {
  const m = String(texto || '').replace(/\s/g, '').match(/R?\$?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  return v > 0 ? v : null;
}
function extrairBoleto(texto) {
  const t = String(texto || '');
  let valor = null;
  const rotulado = t.match(/(?:valor(?:\s+(?:do|a pagar|total))?|total|pagar)[:\s]*R?\$?\s*([\d.]+,\d{2})/i);
  if (rotulado) valor = parseValorBR(rotulado[1]);
  if (!valor) {
    const valores = [...t.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map(x => parseValorBR(x[1])).filter(Boolean);
    if (valores.length) valor = Math.max(...valores);
  }
  let vencimento = null;
  const venc = t.match(/(?:vencimento|vence(?:\s+em)?|pagar\s+at[eé])[:\s]*(\d{2})[\/\-](\d{2})[\/\-](\d{4})/i)
    || t.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (venc) vencimento = venc[3] + '-' + venc[2] + '-' + venc[1];
  const linhas = t.split('\n').map(s => s.trim()).filter(s =>
    s.length >= 4 && !/valor|vencimento|vence|boleto|pagar|total|r\$/i.test(s));
  const descricao = (linhas[0] || 'Conta a pagar').slice(0, 80);
  return { valor, vencimento, descricao };
}


function horarioMov(m) {
  const bruto = [m.time, m.hora, m.horario, m.datetime, m.dateTime, m.date, m.desc]
    .filter(Boolean).join(' ');
  const achado = String(bruto).match(/(?:T|\b)([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/);
  return achado ? (+achado[1]) * 60 + (+achado[2]) : null;
}
function fonteMov(m) {
  const f = m.origem || m.source || m.fonte || m._origem || m._fonte;
  if (f) return normDesc(f);
  const id = String(m.id || '');
  if (/^pluggy[-_]/.test(id)) return 'banco';
  if (/import|claude/.test(id)) return 'importacao';
  if (m._manual) return 'manual';
  if (m._autoKind) return 'banco';
  return '';
}
function ehRepeticaoComum(m) {
  return /pedagio|c6tag|\btag\b|pix|recarga|uber|99app|estacionamento|transporte|onibus|metro/.test(
    normDesc(m.desc || '') + ' ' + normDesc(m.category || ''));
}
function descParecida(a, b) {
  const x = normDesc(a).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const y = normDesc(b).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const tx = new Set(x.split(' ').filter(t => t.length > 2));
  const ty = new Set(y.split(' ').filter(t => t.length > 2));
  if (!tx.size || !ty.size) return false;
  const comuns = [...tx].filter(t => ty.has(t)).length;
  return comuns / Math.max(tx.size, ty.size) >= 0.7;
}
function padraoDuplicata(a, b) {
  return [a.account || '', Math.abs(+a.amount || 0).toFixed(2),
    normDesc(a.desc).replace(/\d+/g, '').trim()].join('|');
}
function ehDuplicataProvavel(a, b) {
  if (String(a.id) === String(b.id)) return false;
  if ((a.account || '') !== (b.account || '')) return false;
  if (!+a.amount || Math.abs((+a.amount || 0) - (+b.amount || 0)) >= 0.01) return false;
  if (Math.abs(diasEntre(a.date, b.date)) > 2) return false;
  if (!descParecida(a.desc, b.desc)) return false;
  const ha = horarioMov(a), hb = horarioMov(b);
  if (ha !== null && hb !== null && a.date === b.date)
    return Math.abs(ha - hb) <= 10;
  const fa = fonteMov(a), fb = fonteMov(b);
  // Importação duplicada: a mesma cobrança vinda de duas fontes.
  if (fa && fb && fa !== fb) return true;
  // Sem horário e sem fonte diferente, não avisar: pode ser pedágio, Pix
  // ou compra repetida comum em outro horário do dia.
  return false;
}
function detectarAvisos() {
  const avisos = [];
  const lista = [...movs()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const ignorados = new Set(prefsAuto().avisosIgnorados);
  const add = (id, titulo, detalhe, envolvidos) => { if (!ignorados.has(id)) avisos.push({ id, titulo, detalhe, movs: (envolvidos || []).map(m => m.id) }); };
  // Duplicata provável só com evidência forte. Pedágio, Pix, recarga e
  // compra repetida comum no mesmo dia, em horários diferentes, são rotina
  // e não avisam. Sem horário do banco, valor e data iguais também não
  // bastam: precisa vir de fontes diferentes ou ter horário bem próximo.
  const padroesDupVistos = new Set();
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i], b = lista[j];
      if (diasEntre(a.date, b.date) > 2) break;
      if (!ehDuplicataProvavel(a, b)) continue;
      const padrao = padraoDuplicata(a, b);
      if (padroesDupVistos.has(padrao)) continue;
      padroesDupVistos.add(padrao);
      // Ignorar guarda o padrão, não só este par: o mesmo tipo de cobrança
      // repetida não volta a avisar.
      add('dup-padrao-' + padrao, 'Duplicata provável',
        (a.desc || '') + ' · ' + fmt(+a.amount || 0) + ' em ' + dataBR(a.date) +
        ' e ' + dataBR(b.date) + '. Parece a mesma cobrança importada duas vezes. ' +
        'Se foi cobrança repetida de verdade, toque em Dispensar que não aviso de novo neste padrão.', [a, b]);
    }
  }
  // Assinatura que aumentou: mesma descrição mensal, último valor maior.
  const grupos = {};
  for (const m of lista) {
    if (m.kind !== 'expense') continue;
    const k = normDesc(m.desc).replace(/\d+/g, '').trim();
    if (k.length < 4) continue;
    (grupos[k] = grupos[k] || []).push(m);
  }
  for (const [k, g] of Object.entries(grupos)) {
    // Só vale para o que é mensal de fato: uma cobrança por mês, com valor
    // estável até então. Corrida, delivery e mercado variam por natureza.
    const meses = {};
    for (const m of g) (meses[String(m.date).slice(0, 7)] = meses[String(m.date).slice(0, 7)] || []).push(m);
    const chaves = Object.keys(meses).sort().slice(-4);
    if (chaves.length >= 3 && chaves.every(c => meses[c].length === 1) && !ehRepeticaoComum(g[0])) {
      const valores = chaves.map(c => Math.abs(+meses[c][0].amount || 0));
      const ultimo = valores[valores.length - 1], anteriores = valores.slice(0, -1);
      const media = anteriores.reduce((s, v) => s + v, 0) / anteriores.length;
      if (media > 0 && anteriores.every(v => Math.abs(v - media) <= media * 0.05) &&
          ultimo > media * 1.1 && ultimo - media >= 5) {
        add('assin-' + k + '-' + chaves[chaves.length - 1], 'Cobrança recorrente aumentou',
          g[g.length - 1].desc + ': de cerca de ' + fmt(media) + ' para ' + fmt(ultimo) + ' em ' + rotuloMes(chaves[chaves.length - 1]) + '.',
          chaves.map(c => meses[c][0]));
      }
    }
    // Cobrança repetida: 3+ vezes no mesmo dia, mesmo valor. Em dias
    // diferentes é compra nova.
    for (let i = 0; i + 2 < g.length; i++) {
      if (!ehRepeticaoComum(g[i]) && g[i].date === g[i + 2].date
          && Math.abs((+g[i].amount || 0) - (+g[i + 2].amount || 0)) < 0.01) {
        add('rep-' + k + '-' + g[i].date, 'Cobrança repetida',
          g[i].desc + ' cobrou ' + fmt(Math.abs(+g[i].amount || 0)) + ' três vezes em ' + dataBR(g[i].date) + '.', g.slice(i, i + 3));
        break;
      }
    }
  }
  // Orçamento perto ou acima do limite no mês atual.
  const r = resumoMes(mesAtual || hojeISO().slice(0, 7));
  const porCat = {};
  for (const m of r.doMes) if (m.kind === 'expense') porCat[m.category] = (porCat[m.category] || 0) - valorMes(m);
  for (const c of categorias()) {
    if (!c.budget) continue;
    const gasto = porCat[c.id] || 0, pct = gasto / c.budget * 100;
    if (pct >= 100) add('orc-' + c.id + '-' + mesAtual, 'Orçamento estourado',
      nomeCat(c.id) + ': ' + fmt(gasto) + ' de ' + fmt(c.budget) + ' (' + Math.round(pct) + '%).');
    else if (pct >= 80) add('orc-' + c.id + '-' + mesAtual, 'Orçamento perto do limite',
      nomeCat(c.id) + ': ' + fmt(gasto) + ' de ' + fmt(c.budget) + ' (' + Math.round(pct) + '%).');
  }
  // Contas a pagar próximas ou vencidas.
  for (const c of prefsAuto().contasPagar) {
    if (c.paga) continue;
    const d = diasEntre(hojeISO(), c.vencimento);
    if (d < 0) add('pagar-' + c.id, 'Conta vencida', c.descricao + ' · ' + fmt(c.valor) + ' venceu em ' + dataBR(c.vencimento) + '.');
    else if (d <= 7) add('pagar-' + c.id, 'Conta a vencer', c.descricao + ' · ' + fmt(c.valor) + ' vence ' + (d === 0 ? 'hoje' : 'em ' + d + ' dia(s), ' + dataBR(c.vencimento)) + '.');
  }
  // Fatura: só avisa quando o cartão tem dia de fechamento/vencimento informado.
  const diaHoje = +hojeISO().slice(8, 10);
  for (const c of contas()) {
    const fecha = +c.fechamentoDia || 0, vence = +c.vencimentoDia || 0;
    if (fecha && Math.abs(diaHoje - fecha) <= 2)
      add('fat-fecha-' + c.id + '-' + hojeISO().slice(0, 7), 'Fatura fechando',
        c.name + ' fecha por volta do dia ' + fecha + '. Compras de agora podem cair na próxima fatura.');
    if (vence && vence - diaHoje >= 0 && vence - diaHoje <= 3)
      add('fat-vence-' + c.id + '-' + hojeISO().slice(0, 7), 'Fatura vencendo',
        c.name + ' vence dia ' + vence + '. Confira se já pagou.');
  }
  return avisos;
}

function previsaoMes(ym) {
  ym = ym || mesAtual || hojeISO().slice(0, 7);
  const r = resumoMes(ym);
  const [ano, mes] = ym.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const ehMesAtual = ym === hojeISO().slice(0, 7);
  const diaAtual = ehMesAtual ? +hojeISO().slice(8, 10) : ultimoDia;
  const restantes = Math.max(0, ultimoDia - diaAtual);
  const ritmo = diaAtual > 0 ? r.despesas / diaAtual : 0;
  let parcelas = 0;
  for (const m of movs()) {
    if (!m.parc || !String(m.date).startsWith(ym)) continue;
    const p = String(m.parc).match(/^(\d+)\/(\d+)$/);
    if (p && +p[1] < +p[2]) parcelas += Math.abs(+m.amount || 0);
  }
  // Recorrentes detectadas: descrição em 3+ meses, ainda não vista neste mês.
  const vistos = {};
  for (const m of movs()) {
    if (m.kind !== 'expense') continue;
    const k = normDesc(m.desc).replace(/\d+/g, '').trim();
    if (k.length < 4) continue;
    vistos[k] = vistos[k] || { meses: new Set(), valores: [] };
    vistos[k].meses.add(String(m.date).slice(0, 7));
    vistos[k].valores.push(Math.abs(+m.amount || 0));
  }
  let recorrentes = 0;
  for (const v of Object.values(vistos)) {
    if (v.meses.size >= 3 && !v.meses.has(ym) && [...v.meses].some(x => x >= somarMes(ym, -2) && x < ym)) {
      const ordenados = [...v.valores].sort((a, b) => a - b);
      recorrentes += ordenados[Math.floor(ordenados.length / 2)];
    }
  }
  const contasMes = prefsAuto().contasPagar
    .filter(c => !c.paga && String(c.vencimento).startsWith(ym) && c.vencimento >= hojeISO())
    .reduce((s, c) => s + (+c.valor || 0), 0);
  const gastoFuturo = ritmo * restantes;
  const previsto = r.saldo - gastoFuturo - recorrentes - contasMes;
  const margem = gastoFuturo * 0.15;
  return { saldoAtual: r.saldo, ritmo, restantes, parcelas, recorrentes, contasMes,
    previsto, faixaBaixa: previsto - margem, faixaAlta: previsto + margem };
}

function resumoSemanal() {
  const ate = hojeISO();
  const desde = new Date(Date.now() - 6 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const semana = movs().filter(m => m.date >= desde && m.date <= ate);
  const receitas = semana.filter(m => m.kind === 'income').reduce((s, m) => s + (+m.amount || 0), 0);
  const despesas = -semana.filter(m => m.kind === 'expense').reduce((s, m) => s + valorMes(m), 0);
  const maiores = semana.filter(m => m.kind === 'expense')
    .sort((a, b) => (+a.amount || 0) - (+b.amount || 0)).slice(0, 3);
  return { desde, ate, receitas, despesas, saldo: receitas - despesas,
    qtd: semana.length, maiores, avisos: detectarAvisos(), previsao: previsaoMes() };
}

function pessoasPix() {
  const pessoas = {};
  for (const m of movs()) {
    const d = String(m.desc || '');
    const achado = d.match(/pix\s+(?:enviado\s+)?(?:para|pra)\s+(.+)/i) || d.match(/pix\s+(?:recebido\s+)?(?:de)\s+(.+)/i);
    if (!achado) continue;
    const nome = achado[1].replace(/\s+/g, ' ').trim().slice(0, 60);
    if (nome.length < 3) continue;
    const k = normDesc(nome);
    pessoas[k] = pessoas[k] || { nome, qtd: 0, total: 0, categorias: {} };
    pessoas[k].qtd++; pessoas[k].total += Math.abs(+m.amount || 0);
    pessoas[k].categorias[m.category] = (pessoas[k].categorias[m.category] || 0) + 1;
  }
  return Object.values(pessoas).filter(p => p.qtd >= 3)
    .sort((a, b) => b.qtd - a.qtd).slice(0, 5)
    .map(p => ({ ...p,
      categoriaSugerida: Object.entries(p.categorias).sort((a, b) => b[1] - a[1])[0]?.[0] || 'outros' }));
}

function parecidasCom(m) {
  const alvo = normDesc(m.desc);
  return movs().filter(x => String(x.id) !== String(m.id)
    && normDesc(x.desc) === alvo && Math.sign(+x.amount || 0) === Math.sign(+m.amount || 0));
}
async function aplicarRetroativo(m, categoria, kind) {
  const alvos = parecidasCom(m).filter(x => x.category !== categoria || x.kind !== kind);
  if (!alvos.length) return 0;
  prefsAuto().ultimaAplicacao = {
    quando: new Date().toISOString(), descricao: m.desc,
    antes: alvos.map(x => ({ id: x.id, category: x.category, kind: x.kind,
      _manual: x._manual, _autoKind: x._autoKind })) };
  for (const x of alvos) { x.category = categoria; x.kind = kind; x._manual = true; x._autoKind = false; }
  await salvar();
  return alvos.length;
}
async function desfazerRetroativo() {
  const u = prefsAuto().ultimaAplicacao;
  if (!u) return 0;
  let n = 0;
  for (const a of u.antes) {
    const m = movs().find(x => String(x.id) === String(a.id));
    if (m) { Object.assign(m, a, { id: m.id }); n++; }
  }
  prefsAuto().ultimaAplicacao = null;
  await salvar();
  return n;
}

function htmlAutomacoesInicio() {
  if (!dados || !movs().length) return '';
  const p = previsaoMes();
  const s = resumoSemanal();
  const pessoas = pessoasPix();
  let html = '';
  html += '<div class="card"><h2>Previsão até o fim do mês</h2>' +
    '<div class="linha"><span class="rot">Saldo previsto</span><strong class="' + (p.previsto >= 0 ? 'pos' : 'neg') + '">' + fmt(p.previsto) + '</strong></div>' +
    '<p class="small">Faixa provável entre ' + fmt(p.faixaBaixa) + ' e ' + fmt(p.faixaAlta) +
    '. Conta: saldo atual ' + fmt(p.saldoAtual) + ', menos ritmo de gasto de ' + fmt(p.ritmo) +
    '/dia por ' + p.restantes + ' dia(s)' +
    (p.recorrentes ? ', recorrentes ainda não vistas ' + fmt(p.recorrentes) : '') +
    (p.contasMes ? ', contas a pagar ' + fmt(p.contasMes) : '') +
    '. Não inventa receita nova.' +
    (p.parcelas ? ' Parcelas futuras já contratadas somam ' + fmt(p.parcelas) + ' nos próximos meses.' : '') + '</p></div>';
  html += '<div class="card"><h2>Resumo da semana</h2>' +
    '<div class="linha"><span class="rot">' + dataBR(s.desde) + ' a ' + dataBR(s.ate) + '</span><span>' + s.qtd + ' movimentações</span></div>' +
    '<div class="linha"><span class="rot">Receitas</span><span class="pos">' + fmt(s.receitas) + '</span></div>' +
    '<div class="linha"><span class="rot">Despesas</span><span class="neg">' + fmt(s.despesas) + '</span></div>' +
    (s.maiores.length ? '<p class="small">Maiores gastos: ' +
      s.maiores.map(m => esc(m.desc) + ' ' + fmt(Math.abs(+m.amount || 0))).join('; ') + '.</p>' : '') +
    '</div>';
  if (pessoas.length) {
    html += '<div class="card"><h2>Pessoas recorrentes no Pix</h2>' + pessoas.map(pessoa =>
      '<div class="linha"><div style="flex:1"><strong>' + esc(pessoa.nome) + '</strong>' +
      '<div class="small">' + pessoa.qtd + ' Pix, ' + fmt(pessoa.total) + ' no total. Categoria mais usada: ' +
      esc(nomeCat(pessoa.categoriaSugerida)) + '.</div></div></div>').join('') +
      '<p class="small">Sugestão apenas: nada é reclassificado sem você corrigir uma movimentação e confirmar.</p></div>';
  }
  return html;
}


