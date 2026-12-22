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
  const add = (id, titulo, detalhe) => { if (!ignorados.has(id)) avisos.push({ id, titulo, detalhe }); };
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
        'Se foi cobrança repetida de verdade, toque em Ignorar que não aviso de novo neste padrão.');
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
    const meses = {};
    for (const m of g) meses[String(m.date).slice(0, 7)] = Math.max(meses[String(m.date).slice(0, 7)] || 0, Math.abs(+m.amount || 0));
    const chaves = Object.keys(meses).sort();
    if (chaves.length >= 3) {
      const ultimo = meses[chaves[chaves.length - 1]];
      const anteriores = chaves.slice(0, -1).map(c => meses[c]);
      const media = anteriores.reduce((s, v) => s + v, 0) / anteriores.length;
      if (media > 0 && ultimo > media * 1.1 && ultimo - media >= 5) {
        add('assin-' + k + '-' + chaves[chaves.length - 1], 'Cobrança recorrente aumentou',
          g[g.length - 1].desc + ': de cerca de ' + fmt(media) + ' para ' + fmt(ultimo) + ' em ' + rotuloMes(chaves[chaves.length - 1]) + '.');
      }
    }
    // Cobrança repetida: 3+ vezes em 7 dias, mesmo valor.
    for (let i = 0; i + 2 < g.length; i++) {
      if (!ehRepeticaoComum(g[i]) && diasEntre(g[i].date, g[i + 2].date) <= 7
          && Math.abs((+g[i].amount || 0) - (+g[i + 2].amount || 0)) < 0.01) {
        add('rep-' + k + '-' + g[i].date, 'Cobrança repetida',
          g[i].desc + ' cobrou ' + fmt(Math.abs(+g[i].amount || 0)) + ' três vezes entre ' + dataBR(g[i].date) + ' e ' + dataBR(g[i + 2].date) + '.');
        break;
      }
    }
  }
  // Orçamento perto ou acima do limite no mês atual.
  const r = resumoMes(mesAtual || hojeISO().slice(0, 7));
  const porCat = {};
  for (const m of r.doMes) if (m.kind === 'expense') porCat[m.category] = (porCat[m.category] || 0) - (+m.amount || 0);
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
  return avisos.slice(0, 8);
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
  const despesas = -semana.filter(m => m.kind === 'expense').reduce((s, m) => s + (+m.amount || 0), 0);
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
  const avisos = detectarAvisos();
  const p = previsaoMes();
  const s = resumoSemanal();
  const pessoas = pessoasPix();
  let html = '';
  if (avisos.length) {
    html += '<div class="card"><h2>Avisos</h2>' + avisos.map(a =>
      '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(a.titulo) +
      '</strong><div class="small">' + esc(a.detalhe) + '</div></div>' +
      '<button class="btn sec auto-ignorar" data-aviso="' + esc(a.id) + '" style="width:auto;padding:6px 10px">Ignorar</button></div>'
    ).join('') + '</div>';
  }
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


