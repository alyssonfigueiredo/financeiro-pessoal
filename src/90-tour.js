/* ---------- tour guiado do primeiro acesso ---------- */
const TOUR_MARCA = 'fp:tour-concluido';
function tourJaViu() {
  try { if (localStorage.getItem(TOUR_MARCA)) return true; } catch {}
  return Boolean(dados?.automacoes?.tourConcluido);
}
function marcarTourVisto() {
  try { localStorage.setItem(TOUR_MARCA, new Date().toISOString()); } catch {}
  if (dados) { prefsAuto().tourConcluido = true; salvar(); }
}
function passosTour() {
  const generica = typeof verificarAtualizacao === 'function';
  const passos = [
    { view: 'ajustes', seletor: '#sync-conectar', titulo: 'Conecte seus bancos',
      texto: 'Em Você, Bancos e sincronização, Conectar Meu Pluggy traz as contas que você já autorizou no Meu Pluggy, em modo somente leitura. Repita para cada conta. Se preferir, dá para começar lançando na mão.' },
    { view: 'ajustes', seletor: '#sync-agora', titulo: 'Sincronizar',
      texto: 'Este botão busca movimentações novas nos bancos agora. O app também atualiza sozinho ao abrir, se a última sincronização tiver mais de 12 horas.' },
    { view: 'inicio', seletor: '.hero', titulo: 'Saldo e gráfico do mês',
      texto: 'Aqui fica quanto sobrou no mês e o gasto acumulado dia a dia, com a linha do orçamento. Use as setas do mês para navegar entre os meses.' },
    { view: 'inicio', seletor: '.hero-kpis', titulo: 'Receitas e despesas tocáveis',
      texto: 'Toque em Entrou para ver as entradas no Extrato, ou em Saiu para ver os gastos por categoria, com o orçamento de cada uma.' },
    { view: 'inicio', seletor: '#mais-inicio', titulo: 'Avisos, previsão e semana',
      texto: 'Avisos de duplicata, orçamento e contas a vencer aparecem num cartão da tela inicial, um por vez. Contas, previsão até o fim do mês e resumo da semana ficam aqui em Mais do mês.' },
    { view: 'movs', seletor: '#lista-movs', titulo: 'Corrigir classificação',
      texto: 'Toque numa movimentação para corrigir categoria e tipo. O app aprende a regra e oferece aplicar às parecidas, com desfazer em Você, Automações e alertas.' },
    { view: 'ajustes', seletor: '#cat-criar', titulo: 'Suas categorias',
      texto: 'Crie categorias com nome, cor e orçamento mensal, renomeie ou exclua. Categoria nova aparece na hora nos seletores e filtros.' },
    { view: 'cartoes', seletor: '#app .card', titulo: 'Cartões',
      texto: 'Aqui ficam compras do mês por cartão e parcelas futuras estimadas. Pagamento de fatura é neutro, não vira despesa de novo.' }
  ];
  if (typeof telaTerceiros === 'function') {
    passos.push({ view: 'terceiros', seletor: '#app .card', titulo: 'Terceiros',
      texto: 'Saldo devido só conta fatura fechada. Fatura aberta aparece separada, ainda não vencida, e o texto de cobrança fica pronto quando houver valor devido.' });
  }
  passos.push(
    { view: 'ajustes', seletor: '#backup-agora', titulo: 'Backup',
      texto: 'Uma vez por semana o app guarda uma cópia datada no seu servidor. Em Você, Automações e alertas, dá para guardar agora, listar e restaurar com confirmação.' },
    { view: 'ajustes', seletor: '#boleto-ler', titulo: 'Conta a pagar pelo boleto',
      texto: 'Cole o texto do e-mail ou boleto e o app tenta achar valor, vencimento e descrição. Você confere antes de salvar.' });
  if (generica) {
    passos.push(
      { view: 'ajustes', seletor: '#atualizacao-status', titulo: 'Atualização do app',
        texto: 'Quando houver versão nova, ela aparece aqui. Com o token ativado, atualizar é um toque; se quiser, ligue a atualização automática nas Automações.' },
      { view: 'ajustes', seletor: null, titulo: 'Modo Muse',
        texto: 'Se você usa o Muse, dá para ligar seu assistente ao Financeiro para ler resumos, sugerir categorias e criar regras com sua aprovação. O passo a passo está no README do projeto.' });
  }
  passos.push({ view: 'dividir', seletor: '#comp-card', titulo: 'Compartilhado',
    texto: 'Na aba Dividir, ou tocando num gasto do Extrato. Pareie uma vez por código; o app da outra pessoa recebe o aviso sozinho e os dois veem quem deve para quem.' });
  passos.push({ view: 'planejar', seletor: '#meta-criar', titulo: 'Planejamento',
    texto: 'Metas com aporte calculado, simulador de compra parcelada, calendário financeiro, relatório mensal, previsão de fatura, orçamento sugerido, fechamento do mês, exportação, modo viagem e divisão de despesa ficam na aba Planejar.' });
  passos.push({ view: 'inicio', seletor: '#atalho-lancar', titulo: 'Pronto',
    texto: 'Para gasto em dinheiro ou Pix fora do extrato, toque em Lançar, com foto do comprovante se quiser. No Extrato e em Cartões, o mesmo botão fica flutuando no canto. Bom uso.' });
  return passos;
}
let tourPasso = 0;
let tourSoltar = null;   // desliga os ouvintes do passo atual
function fecharTour(marcar) {
  tourSoltar?.();
  tourSoltar = null;
  document.getElementById('tour-camada')?.remove();
  if (marcar) marcarTourVisto();
}
// Alvo dentro de seção recolhida não tem tamanho: abre antes de medir.
function revelarAlvo(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.classList.contains('secao-corpo') && p.hidden) {
      p.hidden = false;
      p.parentElement.querySelector('.secao-cabecalho')?.setAttribute('aria-expanded', 'true');
    }
    if (p.tagName === 'DETAILS') p.open = true;
  }
}
// Põe o destaque sobre o alvo e o balão onde não cubra o que se mostra.
function posicionarTour(seletor, rolar) {
  const camada = document.getElementById('tour-camada');
  if (!camada) return;
  const marca = camada.querySelector('.tour-destaque');
  const balao = camada.querySelector('[role="dialog"]');
  let alvo = seletor ? document.querySelector(seletor) : null;
  if (alvo) revelarAlvo(alvo);
  if (alvo && !alvo.getClientRects().length) alvo = null;
  balao.style.top = 'auto';
  balao.style.bottom = 'calc(12px + env(safe-area-inset-bottom))';
  marca.style.display = alvo ? 'block' : 'none';
  camada.classList.toggle('sem-alvo', !alvo);
  if (!alvo) return;
  const fixo = Boolean(alvo.closest('nav'));
  const livre = window.innerHeight - balao.offsetHeight - 24;
  if (rolar && !fixo) {
    const r = alvo.getBoundingClientRect();
    const topo = r.height < livre - 16 ? (livre - r.height) / 2 : 12;
    window.scrollBy({ top: r.top - topo, behavior: 'instant' });
  }
  const r = alvo.getBoundingClientRect();
  if (fixo) {
    balao.style.bottom = (window.innerHeight - r.top + 16) + 'px';
  }
  // Fim da página: não há o que rolar, então o balão sobe.
  const emCima = !fixo && r.height < livre && r.bottom > balao.getBoundingClientRect().top - 8;
  if (emCima) {
    balao.style.bottom = 'auto';
    balao.style.top = 'calc(12px + env(safe-area-inset-top))';
  }
  const cima = Math.max(4, r.top - 6);
  const baixo = Math.min(fixo || emCima ? window.innerHeight - 4 : balao.getBoundingClientRect().top - 8, r.bottom + 6);
  const esq = Math.max(4, r.left - 6);
  marca.style.left = esq + 'px';
  marca.style.top = cima + 'px';
  marca.style.width = (Math.min(window.innerWidth - 4, r.right + 6) - esq) + 'px';
  marca.style.height = Math.max(0, baixo - cima) + 'px';
  marca.style.borderRadius = fixo ? '50%' : '16px';
}
function mostrarPassoTour() {
  const passos = passosTour();
  const passo = passos[tourPasso];
  if (!passo) { fecharTour(true); return; }
  if (dados && movs().length || passo.view === 'ajustes' || (dados && (passo.view === 'planejar' || passo.view === 'dividir'))) {
    if (view !== passo.view) { pilhaVoltar = []; view = passo.view; render(); }
  }
  // Sem lançamentos a tela do passo ainda não existe: o passo explica sem destacar nada, em vez
  // de marcar um elemento qualquer da tela que estiver aberta. A barra de baixo existe em todas.
  const fixoNaBarra = Boolean(passo.seletor && document.querySelector(passo.seletor)?.closest('nav'));
  const seletor = view === passo.view || fixoNaBarra ? passo.seletor : null;
  requestAnimationFrame(() => {
    tourSoltar?.();
    document.getElementById('tour-camada')?.remove();
    const camada = document.createElement('div');
    camada.id = 'tour-camada';
    camada.style.cssText = 'position:fixed;inset:0;z-index:60;pointer-events:none';
    const ultimo = tourPasso === passos.length - 1;
    camada.innerHTML = '<div class="tour-destaque"></div>' +
      '<div class="tour-balao" role="dialog" aria-label="Tour guiado">' +
      '<div class="small">Passo ' + (tourPasso + 1) + ' de ' + passos.length + '</div>' +
      '<h3>' + esc(passo.titulo) + '</h3>' +
      '<p class="small">' + esc(passo.texto) + '</p>' +
      '<div class="tour-botoes">' +
      (tourPasso > 0 ? '<button class="btn sec" id="tour-voltar">Voltar</button>' : '') +
      '<button class="btn sec" id="tour-pular">Pular tour</button>' +
      '<button class="btn" id="tour-avancar">' + (ultimo ? 'Concluir' : 'Avançar') + '</button>' +
      '</div></div>';
    document.body.appendChild(camada);
    posicionarTour(seletor, true);
    // A tela muda sozinha (sincronização, rolagem, teclado): o destaque acompanha.
    const seguir = () => posicionarTour(seletor, false);
    const observador = new ResizeObserver(() => posicionarTour(seletor, true));
    observador.observe(document.getElementById('app'));
    window.addEventListener('scroll', seguir, { passive: true });
    window.addEventListener('resize', seguir);
    tourSoltar = () => {
      observador.disconnect();
      window.removeEventListener('scroll', seguir);
      window.removeEventListener('resize', seguir);
    };
    document.getElementById('tour-avancar').onclick = () => {
      if (ultimo) { fecharTour(true); irPara('inicio'); }
      else { tourPasso++; mostrarPassoTour(); }
    };
    const voltar = document.getElementById('tour-voltar');
    if (voltar) voltar.onclick = () => { tourPasso--; mostrarPassoTour(); };
    document.getElementById('tour-pular').onclick = () => fecharTour(true);
  });
}
function iniciarTour(forcar) {
  if (!forcar && tourJaViu()) return;
  tourPasso = 0;
  mostrarPassoTour();
}


