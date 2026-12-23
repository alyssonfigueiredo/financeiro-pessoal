/* ---------- dividir: seletor, ficha da movimentação e tela própria ---------- */
const compAtivos = () => (dados?.compartilhadoResumo?.parceiros || []).filter(p => p.ativo);
const compGrupos = () => dados?.compartilhadoResumo?.grupos || [];
const centavos = v => Math.round(v * 100) / 100;
const lerValor = t => {
  const s = String(t || '').trim();
  // "1.500" e "1.500,00" são mil e quinhentos; "12.50" continua doze e cinquenta.
  const milhar = s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s);
  return parseFloat(milhar ? s.replace(/\./g, '').replace(',', '.') : s) || 0;
};
// A chave acompanha a tentativa: se o envio cair no meio e a pessoa tocar de
// novo, o servidor reconhece e não lança o gasto duas vezes.
const escolhaNova = () => ({ pessoas: new Set(), grupo: '', modo: 'igual', valor: '', pagou: 'eu', cupom: null,
  chave: 'div-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) });

// Quanto cada pessoa escolhida paga. "tudo", "valor" e "itens" só com uma pessoa.
function partesDivisao(total, esc_) {
  const grupo = compGrupos().find(g => g.id === esc_.grupo);
  const n = grupo ? grupo.parceiroIds.length : esc_.pessoas.size;
  if (!n) return { n: 0, cada: 0 };
  if (n === 1 && !grupo && esc_.modo === 'tudo') return { n, cada: total };
  if (n === 1 && !grupo && esc_.modo === 'valor') return { n, cada: centavos(lerValor(esc_.valor)) };
  if (n === 1 && !grupo && esc_.modo === 'itens') {
    const r = repartirCupom(esc_.cupom?.itens, total);
    return { n, cada: esc_.pagou === 'outro' ? r.minha : r.outro };
  }
  return { n, cada: centavos(total / (n + 1)) };
}

function htmlEscolha(esc_, total, comCupom) {
  const ativos = compAtivos();
  const chip = (attr, id, nome, on) => '<button type="button" class="chip' + (on ? ' on' : '') +
    '" ' + attr + '="' + esc(id) + '" aria-pressed="' + on + '">' + esc(nome) + '</button>';
  const p = partesDivisao(total, esc_);
  const uma = p.n === 1 && !esc_.grupo;
  const nomes = ativos.filter(x => esc_.pessoas.has(x.id)).map(x => x.nome);
  if (!uma) esc_.pagou = 'eu';
  const outro = uma && esc_.pagou === 'outro';
  return '<div class="chips">' +
    ativos.map(x => chip('data-pessoa', x.id, x.nome, esc_.pessoas.has(x.id))).join('') +
    compGrupos().map(g => chip('data-grupo', g.id, 'Grupo ' + g.nome, esc_.grupo === g.id)).join('') +
    '<button type="button" class="chip" data-convidar>+ Convidar</button></div>' +
    (uma ? '<div class="chips">' + chip('data-pagou', 'eu', 'Eu paguei', !outro) +
      chip('data-pagou', 'outro', (nomes[0] || 'A outra pessoa') + ' pagou', outro) + '</div>' : '') +
    (uma ? '<div class="chips">' + chip('data-modo', 'igual', 'Partes iguais', esc_.modo === 'igual') +
      chip('data-modo', 'tudo', outro ? 'Devo tudo' : 'Devolve tudo', esc_.modo === 'tudo') +
      chip('data-modo', 'valor', 'Outro valor', esc_.modo === 'valor') +
      (comCupom ? chip('data-modo', 'itens', 'Por item', esc_.modo === 'itens') : '') + '</div>' : '') +
    (uma && comCupom && esc_.modo === 'itens' ? '<div class="chips"><button type="button" class="chip" data-cupom>' +
      (esc_.cupom?.itens?.length ? esc_.cupom.itens.length + (esc_.cupom.itens.length === 1 ? ' item' : ' itens') +
        ' do cupom · conferir' : 'Ler o cupom') + '</button></div>' : '') +
    (uma && esc_.modo === 'valor' ? '<input class="valor-parte" inputmode="decimal" aria-label="Parte da outra pessoa" ' +
      'placeholder="' + (outro ? 'Sua parte' : 'Parte de ' + esc(nomes[0] || '')) + ' (R$)" value="' + esc(esc_.valor) + '">' : '') +
    (p.n ? '<div class="linha"><span class="rot">' + esc(outro ? 'Você deve a ' + (nomes[0] || '')
      : uma ? (nomes[0] || '') + ' te paga' : 'Cada pessoa te paga') +
      '</span><strong class="parte">' + fmt(p.cada) + '</strong></div>' : '');
}

// Desenha o seletor dentro da caixa e redesenha a cada toque.
// abrirCupom, quando existe, liga a divisão por item (só na aba Dividir).
function ligarEscolha(caixa, esc_, total, mudou, abrirCupom) {
  const desenhar = () => {
    caixa.innerHTML = htmlEscolha(esc_, total(), Boolean(abrirCupom));
    const toque = (sel, fn) => caixa.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => { fn(b); desenhar(); }));
    toque('[data-pessoa]', b => {
      const id = b.dataset.pessoa;
      esc_.grupo = '';
      esc_.pessoas.has(id) ? esc_.pessoas.delete(id) : esc_.pessoas.add(id);
    });
    toque('[data-grupo]', b => {
      esc_.pessoas.clear();
      esc_.grupo = esc_.grupo === b.dataset.grupo ? '' : b.dataset.grupo;
    });
    toque('[data-modo]', b => {
      esc_.modo = b.dataset.modo;
      // "Por item" abre a lista para marcar de quem é cada item (ou o leitor, se ainda não há itens).
      if (esc_.modo === 'itens') abrirCupom();
    });
    toque('[data-cupom]', () => abrirCupom());
    toque('[data-pagou]', b => { esc_.pagou = b.dataset.pagou; });
    caixa.querySelector('[data-convidar]')?.addEventListener('click', () => {
      fecharDlg(); view = 'dividir'; convidarAberto = true; render();
      $('#pessoas')?.scrollIntoView();
    });
    caixa.querySelector('.valor-parte')?.addEventListener('input', ev => {
      esc_.valor = ev.target.value;
      const alvo = caixa.querySelector('.parte');
      if (alvo) alvo.textContent = fmt(partesDivisao(total(), esc_).cada);
      mudou?.();
    });
    mudou?.();
  };
  desenhar();
  return desenhar;
}

// Envia a divisão. Várias pessoas soltas viram um grupo (reaproveitado depois).
async function enviarDivisao({ desc, data, total }, esc_) {
  const p = partesDivisao(total, esc_);
  if (!(total > 0)) throw new Error('Digite o valor do gasto.');
  if (!p.n) throw new Error('Escolha com quem dividir.');
  const porItem = p.n === 1 && !esc_.grupo && esc_.modo === 'itens';
  if (porItem && !esc_.cupom?.itens?.length) throw new Error('Leia o cupom ou marque os itens antes de dividir.');
  const corpo = { descricao: desc || 'Gasto dividido', data, total, chave: esc_.chave };
  let grupoId = esc_.grupo;
  if (!grupoId && p.n > 1) {
    const ids = [...esc_.pessoas].sort();
    const igual = compGrupos().find(g => [...g.parceiroIds].sort().join() === ids.join());
    if (igual) grupoId = igual.id;
    else {
      const nome = compAtivos().filter(x => esc_.pessoas.has(x.id)).map(x => x.nome).join(' e ');
      const r = await apiSync('/api/compartilhado/grupo', { method: 'POST',
        body: JSON.stringify({ nome, teto: 0, parceiroIds: ids }) });
      grupoId = r.grupo.id;
    }
  }
  if (grupoId) corpo.grupoId = grupoId;
  else {
    if (!(p.cada > 0) || p.cada > total) throw new Error('A parte da outra pessoa precisa ser maior que zero e não passar do total.');
    corpo.parceiroId = [...esc_.pessoas][0];
    if (esc_.pagou === 'outro') {
      await conferirOutroPagou(corpo.parceiroId);
      corpo.pagou = 'outro';
      corpo.parteMinha = p.cada;
    } else corpo.parteMinha = centavos(total - p.cada);
    if (porItem) corpo.itens = cupomParaEnvio(esc_.cupom.itens);
  }
  const r2 = await apiSync('/api/compartilhado/dividir', { method: 'POST', body: JSON.stringify(corpo) });
  dados.compartilhadoResumo = r2.resumo;
  await salvar();
  return (r2.resumo.fila || []).length
    ? 'Dividido. O aviso ficou na fila e reenvia sozinho.'
    : 'Dividido e avisado.';
}
// O app da outra pessoa precisa entender "quem pagou" (v2.0.17 ou mais nova).
async function conferirOutroPagou(parceiroId) {
  const r = await apiSync('/api/compartilhado/recursos', { method: 'POST', body: JSON.stringify({ parceiroId }) });
  if (r.pagouOutro) return true;
  throw new Error(r.alcancou
    ? 'O app de ' + r.nome + ' ainda não sabe receber gasto que ele(a) pagou. Peça para abrir o app, ' +
      'ir em Ajustes e tocar em Atualizar agora (versão 2.0.17 ou mais nova). Nada foi enviado.'
    : 'Não consegui falar com o app de ' + r.nome + ': ' + (r.erro || 'sem resposta') + '. Nada foi enviado.');
}
function nomesDaEscolha(esc_) {
  const g = compGrupos().find(x => x.id === esc_.grupo);
  return g ? 'grupo ' + g.nome
    : compAtivos().filter(x => esc_.pessoas.has(x.id)).map(x => x.nome).join(' e ');
}

/* ---------- tela Dividir ---------- */
let convidarAberto = false;
let gastoEscolhido = '';
let escolhaTela = escolhaNova();
// O que a pessoa já digitou sobrevive a um redesenho da aba (resposta a um
// pedido de ajuste, estado novo vindo do servidor ou da nuvem).
let rascunhoDividir = { desc: '', valor: '' };
const gastosRecentes = () => movs().filter(m => m.kind === 'expense' && (+m.amount || 0) < 0)
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);

function htmlSaldos() {
  const pend = compAtivos().filter(p => p.saldo !== 0);
  if (!pend.length) return compAtivos().length ? '<p class="pos">Ninguém deve nada.</p>' : '';
  // Gasto com pedido de ajuste aberto continua no saldo com o valor de hoje; a tela avisa.
  const discussao = p => compEventos().filter(ev => ev.parceiroId === p.id && pedidoAberto(ev)).length;
  return pend.map(p => '<div class="saldo-par"><div><div class="small">' +
    (p.saldo > 0 ? esc(p.nome) + ' deve para você' : 'Você deve para ' + esc(p.nome)) +
    '</div><div class="val ' + (p.saldo > 0 ? 'pos' : 'neg') + '">' + fmt(Math.abs(p.saldo)) + '</div>' +
    (discussao(p) ? '<div class="small amb">' + discussao(p) + (discussao(p) === 1 ? ' gasto' : ' gastos') + ' em discussão</div>' : '') +
    '</div>' +
    '<div class="chips"><button type="button" class="chip saldo-texto" data-par="' + esc(p.id) + '">' +
    (p.saldo > 0 ? 'Cobrar' : 'Copiar resumo') + '</button>' +
    '<button type="button" class="chip saldo-quitar" data-par="' + esc(p.id) + '">' +
    (p.saldo > 0 ? 'Recebi' : 'Já paguei') + '</button></div></div>').join('');
}

function telaDividir() {
  const recentes = gastosRecentes();
  const pareado = compAtivos().length > 0;
  const pessoas = '<details class="card" id="pessoas" ' + (convidarAberto || !pareado ? 'open' : '') +
    '><summary>' + (pareado ? 'Pessoas, convites e histórico' : 'Parear com alguém (uma vez só)') +
    '</summary>' + htmlCompartilhadoAjustes() + '</details>';
  // Sem ninguém pareado não há o que dividir ainda: parear é a tela.
  if (!pareado) return pessoas;
  const atencao = htmlGastosAtencao();
  return '<div class="card" id="div-saldos">' + htmlSaldos() + '</div>' +
    '<div class="card" id="div-atencao"' + (atencao ? '' : ' hidden') + '>' + atencao + '</div>' +
    '<div class="card"><h2>O que dividir?</h2><div class="chips">' +
    recentes.map(m => '<button type="button" class="chip gasto' + (gastoEscolhido === String(m.id) ? ' on' : '') +
      '" data-id="' + esc(m.id) + '">' + esc((m.desc || 'Sem descrição').slice(0, 22)) + '</button>').join('') +
    '<button type="button" class="chip gasto' + (gastoEscolhido ? '' : ' on') + '" data-id="">Outro</button></div>' +
    '<input id="div-desc" placeholder="Descrição (ex.: jantar)">' +
    '<label class="valorzao"><span>R$</span><input id="div-valor" inputmode="decimal" aria-label="Valor" placeholder="0,00"></label>' +
    '<div class="chips cupom-atalho"><button type="button" class="chip" id="div-cupom">Ler cupom</button></div>' +
    '<h2>Com quem?</h2><div id="div-escolha"></div>' +
    '<button class="btn" id="div-enviar">Dividir</button></div>' +
    '<div class="card" id="div-gastos">' + htmlGastos() + '</div>' +
    pessoas;
}

function ligarTelaDividir() {
  $('#pessoas')?.addEventListener('toggle', ev => { convidarAberto = ev.target.open; });
  const desc = $('#div-desc'), valor = $('#div-valor'), botao = $('#div-enviar');
  if (!botao) return;
  const gasto = () => movs().find(m => String(m.id) === gastoEscolhido);
  const rotular = () => { const t = lerValor(valor.value); botao.textContent = t ? 'Dividir ' + fmt(t) : 'Dividir'; };
  // Leitor de cupom: com uma pessoa escolhida (ou só uma pareada), reparte por
  // item; com grupo ou várias pessoas, entrega só o total e a descrição.
  const abrirCupom = () => {
    const ativos = compAtivos();
    if (!escolhaTela.grupo && !escolhaTela.pessoas.size && ativos.length === 1) escolhaTela.pessoas.add(ativos[0].id);
    const uma = !escolhaTela.grupo && escolhaTela.pessoas.size === 1;
    const m = gasto();
    escolhaTela.cupom = escolhaTela.cupom || cupomNovo();
    abrirLeitorCupom(escolhaTela.cupom, { nomeOutro: uma ? ativos.find(x => escolhaTela.pessoas.has(x.id))?.nome || '' : '',
      totalFixo: m ? Math.abs(+m.amount) : 0 }, r => {
      if (!m) {
        valor.value = cupomCampo(r.total);
        if (!desc.value.trim()) desc.value = r.loja || 'Cupom';
        rascunhoDividir = { desc: desc.value, valor: valor.value };
      }
      if (r.porItem) escolhaTela.modo = 'itens';
      rotular(); redesenhar();
    });
    redesenhar();
  };
  const redesenhar = ligarEscolha($('#div-escolha'), escolhaTela, () => lerValor(valor.value), null, abrirCupom);
  $('#div-cupom').addEventListener('click', abrirCupom);
  const preencher = () => {
    const m = gasto();
    desc.value = m?.desc || rascunhoDividir.desc;
    valor.value = m ? Math.abs(+m.amount).toFixed(2).replace('.', ',') : rascunhoDividir.valor;
    desc.hidden = Boolean(m);
    document.querySelectorAll('.chip.gasto').forEach(b => b.classList.toggle('on', b.dataset.id === gastoEscolhido));
    rotular(); redesenhar();
  };
  preencher();
  document.querySelectorAll('.chip.gasto').forEach(b => b.addEventListener('click', () => {
    gastoEscolhido = b.dataset.id; preencher();
  }));
  desc.addEventListener('input', () => { if (!gasto()) rascunhoDividir.desc = desc.value; });
  valor.addEventListener('input', () => { if (!gasto()) rascunhoDividir.valor = valor.value; rotular(); redesenhar(); });
  botao.addEventListener('click', async () => {
    const m = gasto();
    if (m?._dividido && !confirm('Este gasto já foi dividido com ' + m._dividido + '. Dividir de novo?')) return;
    botao.disabled = true;
    try {
      const nomes = nomesDaEscolha(escolhaTela);
      const aviso = await enviarDivisao({ desc: desc.value.trim(), data: m?.date || hojeISO(),
        total: lerValor(valor.value) }, escolhaTela);
      if (m) { m._dividido = nomes; await salvar(); }
      gastoEscolhido = ''; escolhaTela = escolhaNova(); rascunhoDividir = { desc: '', valor: '' }; render();
      mostrarToast(aviso); setTimeout(esconderToast, 6000);
    } catch (e) { botao.disabled = false; alert(e.message); }
  });
  ligarGastos();
  // Um ouvinte só na caixa dos saldos: ela é redesenhada quando chega estado novo do servidor.
  $('#div-saldos').addEventListener('click', async ev => {
    const b = ev.target.closest('.saldo-texto, .saldo-quitar');
    if (!b) return;
    if (b.classList.contains('saldo-texto')) {
      const texto = textoAcertoCompartilhado(compAtivos().find(p => p.id === b.dataset.par));
      try { await navigator.clipboard.writeText(texto); mostrarToast('Texto copiado.'); setTimeout(esconderToast, 4000); }
      catch { prompt('Copie o texto:', texto); }
      return;
    }
    const p = compAtivos().find(x => x.id === b.dataset.par);
    const recebi = p.saldo > 0;
    if (!confirm((recebi ? 'Registrar que ' + p.nome + ' te pagou ' : 'Registrar que você pagou ') +
        fmt(Math.abs(p.saldo)) + (recebi ? '?' : ' para ' + p.nome + '?'))) return;
    b.disabled = true;
    try {
      const r = await apiSync(recebi ? '/api/compartilhado/acerto-pix' : '/api/compartilhado/acerto',
        { method: 'POST', body: JSON.stringify({ parceiroId: p.id, valor: Math.abs(p.saldo), data: hojeISO() }) });
      dados.compartilhadoResumo = r.resumo; await salvar(); render();
    } catch (e) { b.disabled = false; alert('Não consegui registrar: ' + e.message); }
  });
}
