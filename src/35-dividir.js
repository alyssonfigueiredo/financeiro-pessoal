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
  // Só conta quem continua pareado, como o servidor faz.
  const ativosIds = new Set(compAtivos().map(p => p.id));
  const n = grupo ? grupo.parceiroIds.filter(id => ativosIds.has(id)).length : esc_.pessoas.size;
  if (!n) return { n: 0, cada: 0 };
  if (n === 1 && !grupo && esc_.modo === 'tudo') return { n, cada: total };
  if (n === 1 && !grupo && esc_.modo === 'valor') return { n, cada: centavos(lerValor(esc_.valor)) };
  if (n === 1 && !grupo && esc_.modo === 'itens') {
    const r = repartirCupom(esc_.cupom?.itens, total);
    return { n, cada: esc_.pagou === 'outro' ? r.minha : r.outro };
  }
  return { n, cada: centavos(total / (n + 1)) };
}

const textoGrupoIncompleto = g => 'O grupo ' + g.nome + ' tem ' + g.pessoas + ' pessoas e falta você parear com ' +
  (g.faltamNomes?.length === g.faltam ? g.faltamNomes.join(', ') : g.faltam + ' delas') +
  '. Pareie em Pessoas e grupos e inclua no grupo para dividir aqui.';

function htmlEscolha(esc_, total, comCupom) {
  const ativos = compAtivos();
  const chip = (attr, id, nome, on, antes) => '<button type="button" class="chip' + (on ? ' on' : '') +
    '" ' + attr + '="' + esc(id) + '" aria-pressed="' + on + '">' + (antes || '') + esc(nome) + '</button>';
  const p = partesDivisao(total, esc_);
  const uma = p.n === 1 && !esc_.grupo;
  const nomes = ativos.filter(x => esc_.pessoas.has(x.id)).map(x => x.nome);
  if (!uma) esc_.pagou = 'eu';
  const outro = uma && esc_.pagou === 'outro';
  const rotulo = t => '<div class="rotulo">' + t + '</div>';
  const grupoSel = compGrupos().find(g => g.id === esc_.grupo);
  return '<div class="chips">' +
    ativos.map(x => chip('data-pessoa', x.id, x.nome, esc_.pessoas.has(x.id), avatar(x.nome, 'mini'))).join('') +
    compGrupos().map(g => chip('data-grupo', g.id, 'Grupo ' + g.nome, esc_.grupo === g.id, ic('pessoas'))).join('') +
    '<button type="button" class="chip" data-convidar>' + ic('convidar') + 'Convidar</button></div>' +
    (uma ? rotulo('Quem pagou') + '<div class="chips">' + chip('data-pagou', 'eu', 'Eu paguei', !outro) +
      chip('data-pagou', 'outro', (nomes[0] || 'A outra pessoa') + ' pagou', outro) + '</div>' : '') +
    (uma ? rotulo('Como dividir') + '<div class="chips">' + chip('data-modo', 'igual', 'Partes iguais', esc_.modo === 'igual') +
      chip('data-modo', 'tudo', outro ? 'Devo tudo' : 'Devolve tudo', esc_.modo === 'tudo') +
      chip('data-modo', 'valor', 'Outro valor', esc_.modo === 'valor') +
      (comCupom ? chip('data-modo', 'itens', 'Por item', esc_.modo === 'itens') : '') + '</div>' : '') +
    (uma && comCupom && esc_.modo === 'itens' ? '<div class="chips"><button type="button" class="chip" data-cupom>' + ic('cupom') +
      (esc_.cupom?.itens?.length ? esc_.cupom.itens.length + (esc_.cupom.itens.length === 1 ? ' item' : ' itens') +
        ' do cupom · conferir' : 'Ler o cupom') + '</button></div>' : '') +
    (uma && esc_.modo === 'valor' ? '<input class="valor-parte" inputmode="decimal" aria-label="Parte da outra pessoa" ' +
      'placeholder="' + (outro ? 'Sua parte' : 'Parte de ' + esc(nomes[0] || '')) + ' (R$)" value="' + esc(esc_.valor) + '">' : '') +
    (grupoSel?.faltam ? '<p class="small" data-grupo-incompleto>' + esc(textoGrupoIncompleto(grupoSel)) + '</p>' : '') +
    (p.n && !grupoSel?.faltam ? '<div class="resultado"><span>' + esc(outro ? 'Você deve a ' + (nomes[0] || '')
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
      fecharDlg(); abrirPagina('convidar');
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

// Quanto do gasto continua meu depois desta divisão, para os totais do mês.
// Só quando eu paguei: se a outra pessoa pagou, o gasto do banco não é este.
function parteDividida(m, esc_, total) {
  if (!m || esc_.pagou === 'outro') return null;
  const p = partesDivisao(total, esc_);
  const base = m._parteMinha != null ? +m._parteMinha : Math.abs(+m.amount || 0);
  return { chave: esc_.chave, parte: centavos(Math.max(0, base - p.cada * p.n)) };
}
function marcarDividida(m, nomes, marca) {
  m._dividido = nomes;
  if (marca) { m._parteMinha = marca.parte; m._divChaves = [...(m._divChaves || []), marca.chave]; }
}
// Ajuste, recusa ou cancelamento mudam a parte dos outros: refaz a minha a partir dos gastos do Dividir.
function sincronizarPartesDivididas(resumo) {
  const porChave = {};
  for (const ev of resumo?.eventos || []) if (ev.chave && ev.tipo === 'gasto') (porChave[ev.chave] = porChave[ev.chave] || []).push(ev);
  let mudou = false;
  for (const m of movs()) {
    if (!m._divChaves?.length || !m._divChaves.every(c => porChave[c])) continue;
    const outros = m._divChaves.flatMap(c => porChave[c])
      .filter(ev => ev.pagador === 'eu' && ev.status !== 'recusado' && ev.status !== 'cancelado')
      .reduce((s, ev) => s + (+ev.parteOutro || 0), 0);
    const parte = centavos(Math.max(0, Math.abs(+m.amount || 0) - outros));
    if (parte !== m._parteMinha) { m._parteMinha = parte; mudou = true; }
  }
  return mudou;
}
// Envia a divisão. Várias pessoas soltas viram um grupo (reaproveitado depois).
async function enviarDivisao({ desc, data, total }, esc_) {
  const p = partesDivisao(total, esc_);
  if (!(total > 0)) throw new Error('Digite o valor do gasto.');
  if (!p.n) throw new Error('Escolha com quem dividir.');
  const gInc = compGrupos().find(g => g.id === esc_.grupo);
  if (gInc?.faltam) throw new Error(textoGrupoIncompleto(gInc));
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
let gastoEscolhido = '';
// Movimentação do cartão ou da conta ligada a um valor digitado à mão (dividir só uma parte da compra).
let vinculoId = '';
let escolhaTela = escolhaNova();
// O que a pessoa já digitou sobrevive a um redesenho da página (resposta a um
// pedido de ajuste, estado novo vindo do servidor ou da nuvem).
let rascunhoDividir = { desc: '', valor: '' };
// Perfil aberto, lista escolhida na aba e se a página de dividir já abre no leitor de cupom.
let pessoaSel = '', divAba = 'aberto', cupomAoAbrir = false;
const gastosRecentes = () => movs().filter(m => m.kind === 'expense' && (+m.amount || 0) < 0)
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);
const parceiroPorId = id => (dados?.compartilhadoResumo?.parceiros || []).find(p => p.id === id);
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);

// Abre a página de dividir. Sem ninguém pareado, o cupom vira um lançamento comum.
function abrirDividirNovo(op) {
  if (!compAtivos().length) {
    if (op?.cupom) return abrirLeitorCupom(cupomNovo(), { nomeOutro: '', totalFixo: 0 },
      r => novoLancamento({ desc: r.loja || 'Cupom', valor: r.total }));
    irPara('dividir');
    mostrarToast('Pareie com alguém para começar a dividir.'); setTimeout(esconderToast, 5000);
    return;
  }
  if (op?.pessoa) { escolhaTela = escolhaNova(); escolhaTela.pessoas.add(op.pessoa); gastoEscolhido = ''; vinculoId = ''; }
  // Sem nada começado, a página abre limpa: a pessoa marcada numa visita anterior (vinda de um
  // perfil, por exemplo) não fica valendo para o próximo gasto.
  else if (!rascunhoDividir.valor && !rascunhoDividir.desc && !gastoEscolhido && !vinculoId) escolhaTela = escolhaNova();
  cupomAoAbrir = Boolean(op?.cupom);
  abrirPagina('dividir-novo');
}

// Topo da aba: o líquido de todas as pessoas e as três ações.
function htmlSaldos() {
  const ativos = compAtivos();
  const receber = centavos(ativos.reduce((s, p) => s + Math.max(0, p.saldo), 0));
  const devo = centavos(ativos.reduce((s, p) => s + Math.max(0, -p.saldo), 0));
  const liquido = centavos(receber - devo);
  const comSaldo = ativos.filter(p => p.saldo !== 0);
  // Gasto com pedido de ajuste aberto continua no saldo com o valor de hoje; a tela avisa.
  const discussao = compEventos().filter(ev => pedidoAberto(ev)).length;
  const sub = !comSaldo.length ? 'Ninguém deve nada.'
    : receber && devo ? 'A receber ' + fmt(receber) + ' · a pagar ' + fmt(devo)
    : comSaldo.length === 1 ? (liquido > 0 ? 'de ' : 'para ') + comSaldo[0].nome
    : (liquido > 0 ? 'de ' : 'para ') + comSaldo.length + ' pessoas';
  return '<div class="hero viva"><div class="rotulo">' +
    (liquido > 0 ? 'Você tem a receber' : liquido < 0 ? 'Você deve' : 'Tudo acertado') + '</div>' +
    '<div class="saldo-grande">' + dinheiro(Math.abs(liquido)) + '</div>' +
    '<div class="hero-sub">' + esc(sub) + (discussao ? ' · ' + plural(discussao, 'gasto', 'gastos') + ' em discussão' : '') + '</div></div>' +
    '<div class="acoes3"><button type="button" id="div-novo">' + ic('dividir') + 'Dividir</button>' +
    '<button type="button" id="div-cobrar"' + (receber ? '' : ' disabled') + '>' + ic('enviar') + 'Cobrar</button>' +
    '<button type="button" id="div-acertar"' + (comSaldo.length ? '' : ' disabled') + '>' + ic('check') + 'Acertar</button></div>';
}
// Topo do perfil: o saldo só com essa pessoa.
function htmlSaldoPessoa(p) {
  const curto = primeiroNome(p.nome), par = ' data-par="' + esc(p.id) + '"';
  const parado = p.ativo && p.saldo !== 0 ? '' : ' disabled';
  return '<div class="hero viva"><div class="rotulo">' +
    esc(p.saldo > 0 ? curto + ' te deve' : p.saldo < 0 ? 'Você deve a ' + curto : 'Tudo acertado com ' + curto) + '</div>' +
    '<div class="saldo-grande">' + dinheiro(Math.abs(p.saldo)) + '</div>' +
    '<div class="hero-sub">' + (p.pendentes ? plural(p.pendentes, 'gasto em aberto', 'gastos em aberto') : 'Nenhum gasto em aberto') + '</div></div>' +
    '<div class="acoes3"><button type="button" id="div-novo"' + par + (p.ativo ? '' : ' disabled') + '>' + ic('dividir') + 'Dividir</button>' +
    '<button type="button" class="saldo-texto"' + par + parado + '>' + ic(p.saldo < 0 ? 'copiar' : 'enviar') + (p.saldo < 0 ? 'Copiar resumo' : 'Cobrar') + '</button>' +
    '<button type="button" class="saldo-quitar"' + par + parado + '>' + ic('check') + (p.saldo < 0 ? 'Já paguei' : 'Recebi') + '</button></div>' +
    // Acertar só um grupo (a viagem), deixando as outras contas com a pessoa como estão.
    (p.ativo ? compGrupos().map(g => {
      const sg = (g.saldos || []).find(x => x.parceiroId === p.id)?.saldo || 0;
      if (!sg || sg === p.saldo) return '';
      return '<div class="linha grupo-acerto"><span class="rot">Só ' + esc(g.nome) + ': ' + (sg > 0 ? esc(curto) + ' te deve ' : 'você deve ') +
        '<span class="dinheiro">' + fmt(Math.abs(sg)) + '</span></span><button type="button" class="chip saldo-quitar-grupo"' + par +
        ' data-grupo-acerto="' + esc(g.id) + '">' + (sg < 0 ? 'Paguei só isso' : 'Recebi só isso') + '</button></div>';
    }).join('') : '');
}
function htmlPessoas() {
  return compAtivos().map(p => '<button type="button" class="pessoa" data-perfil="' + esc(p.id) + '">' + avatar(p.nome, 'm') +
      '<b>' + esc(primeiroNome(p.nome)) + '</b><small class="' + (p.saldo > 0 ? 'pos' : p.saldo < 0 ? 'neg' : '') + '">' +
      (p.saldo ? comSinal(p.saldo, p.saldo > 0) : 'em dia') + '</small></button>').join('') +
    '<button type="button" class="pessoa" data-ir="convidar"><span class="av m tracejado">' + ic('mais') + '</span><b>Convidar</b></button>';
}

function telaDividir() {
  // Sem ninguém pareado não há o que dividir ainda: parear é a tela.
  if (!compAtivos().length) return '<section class="card hero-cx" id="comp-card"><div class="hero viva">' +
      '<div class="rotulo">Divida contas sem planilha</div><div class="saldo-grande dois">Pareie uma vez.<br>Depois é um toque.</div>' +
      '<div class="hero-sub">Cada pessoa usa o próprio app. Só o gasto dividido atravessa.</div></div></section>' +
    htmlCompartilhadoAjustes();
  const atencao = htmlGastosAtencao();
  return '<section class="card hero-cx" id="comp-card"><div id="div-saldos">' + htmlSaldos() + '</div></section>' +
    '<button type="button" class="card item" id="comp-pendencia" data-ir="convidar" hidden>' + ladrilho('alerta', '', 'amb') +
    '<span class="item-meio"><strong>Falta um passo para os avisos chegarem</strong>' +
    '<span class="small">Toque para ver o que fazer.</span></span>' + ic('seta-d') + '</button>' +
    '<div class="topo"><h2>Pessoas</h2><button type="button" class="lk" data-ir="convidar">Pessoas e grupos</button></div>' +
    '<div class="pessoas" id="div-pessoas">' + htmlPessoas() + '</div>' +
    '<section class="card alerta" id="div-atencao"' + (atencao ? '' : ' hidden') + '>' + atencao + '</section>' +
    '<div id="div-gastos">' + htmlGastos() + '</div>';
}

// Perfil de uma pessoa pareada: saldo, o que está em aberto e o histórico com ela.
function telaPessoa() {
  const p = parceiroPorId(pessoaSel);
  if (!p) return '<div class="card"><p class="small vazio">Essa pessoa não aparece mais no seu compartilhado.</p></div>';
  const evs = compEventos().filter(ev => ev.parceiroId === p.id);
  const validos = evs.filter(ev => ev.tipo === 'gasto' && ev.status !== 'recusado' && ev.status !== 'cancelado');
  const primeiro = evs.map(ev => String(ev.data || '')).filter(Boolean).sort()[0];
  return '<div class="perfil-topo">' + avatar(p.nome, 'g') + '<h2>' + esc(p.nome) + '</h2>' +
    '<span class="estado' + (p.ativo ? '' : ' amb') + '">' + (p.ativo ? 'Pareado com você' : 'Pareamento desfeito') + '</span></div>' +
    '<section class="card hero-cx"><div id="div-saldos">' + htmlSaldoPessoa(p) + '</div></section>' +
    '<div class="duo perfil-dados"><div><span class="small">Total já dividido</span><strong>' + fmt(validos.reduce((s, ev) => s + ev.total, 0)) + '</strong></div>' +
    '<div><span class="small">Primeiro gasto</span><strong>' + (primeiro ? dataCurta(primeiro) + ' ' + primeiro.slice(0, 4) : 'nenhum ainda') + '</strong></div></div>' +
    '<div id="div-gastos">' + htmlGastosPessoa(p) + '</div>' +
    (p.ativo ? '<button type="button" class="card item" data-ir="convidar">' + ic('atualizar') +
      '<span class="item-meio"><strong>Conferir pareamento</strong><span class="small">Se um lado não vê o outro, o app repara sem código novo</span></span>' + ic('seta-d') + '</button>' +
      '<button type="button" class="btn danger" id="perfil-desparear" data-par="' + esc(p.id) + '">Desparear de ' + esc(primeiroNome(p.nome)) + '</button>' : '');
}

// Página de dividir um gasto: valor, o que é, com quem e como.
function telaDividirNovo() {
  const recentes = gastosRecentes();
  return '<div class="card"><label class="valorzao"><span>R$</span><input id="div-valor" inputmode="decimal" aria-label="Valor" placeholder="0,00"></label>' +
    '<input id="div-desc" placeholder="O que foi? (ex.: jantar)" aria-label="Descrição">' +
    '<div class="rotulo">Ou escolha do extrato</div><div class="chips rolar">' +
    recentes.map(m => '<button type="button" class="chip gasto' + (gastoEscolhido === String(m.id) ? ' on' : '') +
      '" data-id="' + esc(m.id) + '" aria-pressed="' + (gastoEscolhido === String(m.id)) + '">' + esc(descBonita(m.desc || 'Sem descrição').slice(0, 22)) + '</button>').join('') + '</div>' +
    '<div id="div-vinculo"></div>' +
    '<button type="button" class="btn sec" id="div-cupom">' + ic('ler') + 'Ler cupom ou nota</button></div>' +
    '<div class="card"><h2>Com quem?</h2><div id="div-escolha"></div></div>' +
    '<button class="btn" id="div-enviar">Dividir</button>';
}
// Página de pessoas: parear, conferir, desparear e grupos.
function telaConvidar() {
  return htmlCompartilhadoAjustes();
}

async function cobrarPessoa(p) {
  const texto = textoAcertoCompartilhado(p);
  try { await navigator.clipboard.writeText(texto); mostrarToast('Texto copiado. Cole na conversa com ' + primeiroNome(p.nome) + '.'); setTimeout(esconderToast, 4000); }
  catch { copiarNaMao(texto); }
}
async function acertarPessoa(p, botao) {
  const recebi = p.saldo > 0;
  if (!await confirmar((recebi ? 'Registrar que ' + p.nome + ' te pagou ' : 'Registrar que você pagou ') +
      fmt(Math.abs(p.saldo)) + (recebi ? '?' : ' para ' + p.nome + '?'))) return;
  if (botao) botao.disabled = true;
  try {
    const r = await apiSync(recebi ? '/api/compartilhado/acerto-pix' : '/api/compartilhado/acerto',
      { method: 'POST', body: JSON.stringify({ parceiroId: p.id, valor: Math.abs(p.saldo), data: hojeISO() }) });
    dados.compartilhadoResumo = r.resumo; await salvar(); fecharDlg(); render();
  } catch (e) { if (botao) botao.disabled = false; avisar('Não consegui registrar: ' + e.message); }
}
async function acertarGrupo(p, grupoId, botao) {
  const g = compGrupos().find(x => x.id === grupoId);
  const sg = (g?.saldos || []).find(x => x.parceiroId === p?.id)?.saldo || 0;
  if (!p || !g || !sg) return;
  const recebi = sg > 0;
  if (!await confirmar((recebi ? 'Registrar que ' + p.nome + ' te pagou ' : 'Registrar que você pagou ') + fmt(Math.abs(sg)) +
      (recebi ? '' : ' para ' + p.nome) + ', só do grupo ' + g.nome + '? As outras contas entre vocês continuam em aberto.')) return;
  if (botao) botao.disabled = true;
  try {
    const r = await apiSync(recebi ? '/api/compartilhado/acerto-pix' : '/api/compartilhado/acerto',
      { method: 'POST', body: JSON.stringify({ parceiroId: p.id, grupoId: g.id, data: hojeISO() }) });
    dados.compartilhadoResumo = r.resumo; await salvar(); render();
  } catch (e) { if (botao) botao.disabled = false; avisar('Não consegui registrar: ' + e.message); }
}
// Com mais de uma pessoa na conta, pergunta de quem se trata.
function escolherPessoa(titulo, lista, aoEscolher) {
  if (lista.length === 1) return aoEscolher(lista[0]);
  const dlg = abrirDlg('<h3>' + esc(titulo) + '</h3><div class="lista">' + lista.map(p =>
    '<button type="button" class="item" data-par="' + esc(p.id) + '">' + avatar(p.nome) +
    '<span class="item-meio"><strong>' + esc(p.nome) + '</strong><span class="small">' +
    (p.saldo > 0 ? 'te deve ' + fmt(p.saldo) : 'você deve ' + fmt(-p.saldo)) + '</span></span>' + ic('seta-d') + '</button>').join('') +
    '</div><button class="btn sec" data-fechar>Fechar</button>');
  dlg.querySelector('[data-fechar]').onclick = fecharDlg;
  dlg.querySelectorAll('[data-par]').forEach(b => { b.onclick = () => aoEscolher(lista.find(p => p.id === b.dataset.par), b); });
}

// Escolhe a movimentação (cartão ou conta) a que o valor digitado pertence. Busca por nome, conta ou valor.
function escolherMovimentacao(aoEscolher) {
  const desde = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const todas = movs().filter(m => m.kind === 'expense' && (+m.amount || 0) < 0 && String(m.date) >= desde)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const dlg = abrirDlg('<h3>Vincular a uma movimentação</h3><p class="small">A compra fica marcada como dividida e só a sua parte conta no mês.</p>' +
    '<input id="vinc-busca" placeholder="Buscar por nome, conta ou valor" aria-label="Buscar movimentação">' +
    '<div class="lista" id="vinc-lista"></div><button class="btn sec" data-fechar>Fechar</button>');
  const lista = dlg.querySelector('#vinc-lista'), busca = dlg.querySelector('#vinc-busca');
  const desenhar = () => {
    const t = normDesc(busca.value || ''), num = busca.value.trim();
    const achadas = todas.filter(m => !t || normDesc((m.desc || '') + ' ' + nomeConta(m.account)).includes(t) ||
      (/\d/.test(num) && Math.abs(+m.amount).toFixed(2).replace('.', ',').includes(num))).slice(0, 40);
    lista.innerHTML = achadas.length ? achadas.map(m => '<button type="button" class="item" data-mov="' + esc(m.id) + '">' +
      '<span class="item-meio"><strong>' + esc(descBonita(m.desc || 'Sem descrição')) + '</strong><span class="small">' + esc(dataBR(m.date).slice(0, 5)) + ' · ' +
      esc(nomeConta(m.account)) + (m._dividido ? ' · já dividido' : '') + '</span></span><span class="dinheiro">' + fmt(Math.abs(+m.amount)) + '</span></button>').join('')
      : '<p class="small">Nenhuma despesa encontrada nos últimos 4 meses.</p>';
    lista.querySelectorAll('[data-mov]').forEach(b => { b.onclick = () => { fecharDlg(); aoEscolher(todas.find(m => String(m.id) === b.dataset.mov)); }; });
  };
  busca.addEventListener('input', desenhar);
  dlg.querySelector('[data-fechar]').onclick = fecharDlg;
  desenhar();
}
function ligarDividirNovo() {
  const desc = $('#div-desc'), valor = $('#div-valor'), botao = $('#div-enviar');
  if (!botao) return;
  const gasto = () => movs().find(m => String(m.id) === gastoEscolhido);
  const vinculado = () => gasto() ? null : movs().find(m => String(m.id) === vinculoId) || null;
  const rotular = () => { const t = lerValor(valor.value); botao.textContent = t ? 'Dividir ' + fmt(t) : 'Dividir'; };
  // Valor digitado à mão pode ser ligado a uma compra do cartão ou da conta.
  const desenharVinculo = () => {
    const cx = $('#div-vinculo'), v = vinculado();
    if (!cx) return;
    cx.innerHTML = gasto() ? '' : v
      ? '<div class="linha vinculo"><span class="rot">Vinculado a <b>' + esc(descBonita(v.desc || 'Sem descrição')) + '</b> · ' + esc(dataBR(v.date).slice(0, 5)) +
        ' · ' + esc(nomeConta(v.account)) + ' · <span class="dinheiro">' + fmt(Math.abs(+v.amount)) + '</span></span>' +
        '<button type="button" class="chip" id="div-desvincular">Tirar</button></div>'
      : '<button type="button" class="btn sec" id="div-vincular">' + ic('link') + 'Vincular a uma movimentação</button>';
    $('#div-desvincular')?.addEventListener('click', () => { vinculoId = ''; desenharVinculo(); });
    $('#div-vincular')?.addEventListener('click', () => escolherMovimentacao(m => {
      if (!m) return;
      vinculoId = String(m.id);
      // Sem valor ou descrição digitados, começa pelos da movimentação; o valor continua editável.
      if (!lerValor(valor.value)) { valor.value = Math.abs(+m.amount).toFixed(2).replace('.', ','); rascunhoDividir.valor = valor.value; }
      if (!desc.value.trim()) { desc.value = descBonita(m.desc || ''); rascunhoDividir.desc = desc.value; }
      ajustarValorzao(valor); rotular(); redesenhar(); desenharVinculo();
    }));
  };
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
        valor.value = cupomCampo(r.total); ajustarValorzao(valor);
        if (!desc.value.trim()) desc.value = r.loja || 'Cupom';
        rascunhoDividir = { desc: desc.value, valor: valor.value };
      }
      if (r.porItem) escolhaTela.modo = 'itens';
      rotular(); redesenhar();
    }, () => {
      // Cupom apagado: a divisão por item não tem mais de onde tirar as partes.
      if (escolhaTela.modo === 'itens') escolhaTela.modo = 'igual';
      rotular(); redesenhar();
    });
    redesenhar();
  };
  const redesenhar = ligarEscolha($('#div-escolha'), escolhaTela, () => lerValor(valor.value), null, abrirCupom);
  $('#div-cupom').addEventListener('click', abrirCupom);
  $('#div-cupom-topo')?.addEventListener('click', abrirCupom);
  const preencher = () => {
    const m = gasto();
    desc.value = m ? descBonita(m.desc) : rascunhoDividir.desc;
    valor.value = m ? Math.abs(+m.amount).toFixed(2).replace('.', ',') : rascunhoDividir.valor;
    desc.readOnly = Boolean(m);
    document.querySelectorAll('.chip.gasto').forEach(b => {
      b.classList.toggle('on', b.dataset.id === gastoEscolhido);
      b.setAttribute('aria-pressed', b.dataset.id === gastoEscolhido);
    });
    ajustarValorzao(valor); rotular(); redesenhar(); desenharVinculo();
  };
  preencher();
  // Tocar de novo no gasto escolhido volta para o valor digitado.
  document.querySelectorAll('.chip.gasto').forEach(b => b.addEventListener('click', () => {
    gastoEscolhido = gastoEscolhido === b.dataset.id ? '' : b.dataset.id; preencher();
  }));
  desc.addEventListener('input', () => { if (!gasto()) rascunhoDividir.desc = desc.value; });
  valor.addEventListener('input', () => { if (!gasto()) rascunhoDividir.valor = valor.value; ajustarValorzao(valor); rotular(); redesenhar(); });
  botao.addEventListener('click', async () => {
    const v = vinculado(), m = gasto() || v;
    if (v && lerValor(valor.value) > Math.abs(+v.amount) + 0.005)
      return avisar('O valor digitado (' + fmt(lerValor(valor.value)) + ') é maior que a movimentação vinculada (' + fmt(Math.abs(+v.amount)) + '). Corrija o valor ou tire o vínculo.');
    if (m?._dividido && !await confirmar('Este gasto já foi dividido com ' + m._dividido + '. Dividir de novo?')) return;
    botao.disabled = true;
    try {
      const nomes = nomesDaEscolha(escolhaTela), marca = parteDividida(m, escolhaTela, lerValor(valor.value));
      const aviso = await enviarDivisao({ desc: m && !v ? m.desc : desc.value.trim() || (v ? descBonita(v.desc || '') : ''), data: m?.date || hojeISO(),
        total: lerValor(valor.value) }, escolhaTela);
      if (m) { marcarDividida(m, nomes, marca); await salvar(); }
      gastoEscolhido = ''; vinculoId = ''; escolhaTela = escolhaNova(); rascunhoDividir = { desc: '', valor: '' };
      irPara('dividir');
      mostrarToast(aviso); setTimeout(esconderToast, 6000);
    } catch (e) { botao.disabled = false; avisar(e.message); }
  });
  if (cupomAoAbrir) { cupomAoAbrir = false; abrirCupom(); }
}

function ligarTelaDividir() {
  ligarDividirNovo();
  ligarGastos();
  // Um ouvinte só na caixa dos saldos: ela é redesenhada quando chega estado novo do servidor.
  $('#div-saldos')?.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    const daPagina = parceiroPorId(b.dataset.par);
    if (b.id === 'div-novo') return abrirDividirNovo(daPagina ? { pessoa: daPagina.id } : null);
    if (b.classList.contains('saldo-texto')) return cobrarPessoa(daPagina);
    if (b.classList.contains('saldo-quitar')) return acertarPessoa(daPagina, b);
    if (b.classList.contains('saldo-quitar-grupo')) return acertarGrupo(daPagina, b.dataset.grupoAcerto, b);
    if (b.id === 'div-cobrar') return escolherPessoa('Cobrar quem?', compAtivos().filter(p => p.saldo > 0),
      p => { fecharDlg(); cobrarPessoa(p); });
    if (b.id === 'div-acertar') return escolherPessoa('Acertar com quem?', compAtivos().filter(p => p.saldo !== 0),
      (p, linha) => acertarPessoa(p, linha || b));
  });
  $('#perfil-desparear')?.addEventListener('click', async ev => {
    const b = ev.currentTarget, p = parceiroPorId(b.dataset.par);
    if (!p || !await confirmar('Desparear de ' + p.nome + '? O histórico continua aqui, ' +
      'mas nenhum aviso novo atravessa entre os apps.')) return;
    b.disabled = true;
    try {
      await apiSync('/api/compartilhado/desparear', { method: 'POST', body: JSON.stringify({ parceiroId: p.id }) });
      await atualizarCompartilhado(false); irPara('dividir');
    } catch (e) { b.disabled = false; avisar('Não consegui desparear: ' + e.message); }
  });
}
