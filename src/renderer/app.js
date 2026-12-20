'use strict';
const api = window.estoque;
const estado = {
  categorias: [],
  categoria: null,
  itens: [],
  busca: '',
  soPendentes: false,
  ultimaEquivalencia: '',
  importando: false
};
function id(x) { return document.getElementById(x); }
function el(tag, cls, txt) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt !== undefined && txt !== null) n.textContent = txt;
  return n;
}
function num(v) {
  const s = String(v === undefined || v === null ? '' : v).trim().replace(',', '.');
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
function semAcento(v) {
  return String(v === undefined || v === null ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
function ehCategoriaFiltro(nome) {
  return semAcento(nome).toUpperCase().indexOf('FILTRO') !== -1;
}
function abaTemEquivalencia() {
  return ehCategoriaFiltro(estado.categoria);
}
function aplicarModoEquivalencia() {
  const tem = abaTemEquivalencia();
  const th = id('th-equiv');
  if (th) th.hidden = !tem;
  const caixa = id('caixa-pendentes');
  if (caixa) caixa.hidden = !tem;
  if (!tem && estado.soPendentes) {
    estado.soPendentes = false;
    const chk = id('so-pendentes');
    if (chk) chk.checked = false;
  }
}
async function pedir(promessa) {
  const r = await promessa;
  if (!r || r.ok !== true) {
    const e = (r && r.erro) || {};
    const erro = new Error(e.mensagem || 'Falha inesperada.');
    erro.codigo = e.codigo || 'ERRO';
    throw erro;
  }
  return r.dados;
}
let avisoEl = null;
let avisoTimer = null;
function avisar(msg, tipo) {
  if (!avisoEl) {
    avisoEl = el('div', 'aviso');
    document.body.appendChild(avisoEl);
  }
  avisoEl.textContent = msg;
  avisoEl.className = 'aviso aviso-' + (tipo || 'ok') + ' is-visivel';
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(function () { avisoEl.className = 'aviso'; }, 4000);
}
function localizarItem(idItem) {
  for (let i = 0; i < estado.itens.length; i++) {
    if (estado.itens[i].id === idItem) return estado.itens[i];
  }
  return null;
}
function abrirModal(op) {
  return new Promise(function (resolver) {
    const overlay = el('div', 'modal-overlay');
    const caixa = el('form', 'modal');
    caixa.appendChild(el('h3', 'modal-titulo', op.titulo));
    if (op.descricao) caixa.appendChild(el('p', 'modal-descricao', op.descricao));
    const corpo = el('div', 'modal-corpo');
    const entradas = new Map();
    (op.campos || []).forEach(function (campo) {
      const rotulo = el('label', 'campo');
      rotulo.appendChild(el('span', 'campo-rotulo', campo.rotulo));
      let entrada;
      if (campo.tipo === 'textarea') {
        entrada = el('textarea', 'campo-entrada');
        entrada.rows = campo.linhas || 3;
      } else if (campo.tipo === 'select') {
        entrada = el('select', 'campo-entrada');
        (campo.opcoes || []).forEach(function (o) {
          const item = el('option', null, o);
          item.value = o;
          entrada.appendChild(item);
        });
      } else {
        entrada = el('input', 'campo-entrada');
        entrada.type = campo.tipo || 'text';
        if (campo.tipo === 'number') {
          entrada.min = campo.min !== undefined ? campo.min : '0';
          entrada.step = campo.step || '1';
        }
      }
      if (campo.nome) entrada.name = campo.nome;
      if (campo.valor !== undefined) entrada.value = campo.valor;
      if (campo.placeholder) entrada.placeholder = campo.placeholder;
      rotulo.appendChild(entrada);
      if (campo.dica) rotulo.appendChild(el('span', 'campo-dica', campo.dica));
      entradas.set(campo.nome, entrada);
      corpo.appendChild(rotulo);
    });
    caixa.appendChild(corpo);
    const erroCaixa = el('p', 'modal-erro');
    caixa.appendChild(erroCaixa);
    const rodape = el('div', 'modal-rodape');
    const cancelar = el('button', 'btn', 'Cancelar');
    cancelar.type = 'button';
    const confirmar = el('button', 'btn btn-primary', op.textoConfirmar || 'Confirmar');
    confirmar.type = 'submit';
    rodape.appendChild(cancelar);
    rodape.appendChild(confirmar);
    caixa.appendChild(rodape);
    overlay.appendChild(caixa);
    document.body.appendChild(overlay);
    function fechar() {
      document.removeEventListener('keydown', aoTeclar);
      overlay.remove();
      resolver(null);
    }
    function aoTeclar(e) {
      if (e.key === 'Escape') fechar();
    }
    cancelar.addEventListener('click', fechar);
    overlay.addEventListener('mousedown', function (e) {
      if (e.target === overlay) fechar();
    });
    document.addEventListener('keydown', aoTeclar);
    caixa.addEventListener('submit', async function (e) {
      e.preventDefault();
      erroCaixa.textContent = '';
      const valores = {};
      entradas.forEach(function (controle, nome) { valores[nome] = controle.value; });
      confirmar.disabled = true;
      try {
        await op.aoConfirmar(valores);
        document.removeEventListener('keydown', aoTeclar);
        overlay.remove();
        resolver(valores);
      } catch (erro) {
        erroCaixa.textContent = erro.message || 'Não foi possível concluir.';
      } finally {
        confirmar.disabled = false;
      }
    });
    const primeiro = caixa.querySelector('.campo-entrada');
    if (primeiro) {
      primeiro.focus();
      if (primeiro.select) primeiro.select();
    }
  });
}

/* ---------- prévia da mesclagem ---------- */
function paragrafoResumo(texto, forte) {
  const p = el('p', 'modal-descricao', texto);
  p.style.margin = '0 0 4px 0';
  if (forte) p.style.fontWeight = '600';
  return p;
}
function blocoAmostra(titulo, itens, montarTexto) {
  if (!itens || !itens.length) return null;
  const bloco = el('div');
  bloco.style.margin = '12px 0 0 0';
  const t = el('p', 'modal-descricao', titulo);
  t.style.margin = '0 0 4px 0';
  t.style.fontWeight = '600';
  bloco.appendChild(t);
  const caixa = el('div');
  caixa.style.maxHeight = '140px';
  caixa.style.overflowY = 'auto';
  caixa.style.border = '1px solid #d5dbe3';
  caixa.style.borderRadius = '6px';
  caixa.style.padding = '6px 8px';
  caixa.style.fontSize = '12px';
  caixa.style.lineHeight = '1.6';
  caixa.style.background = '#fbfcfe';
  itens.forEach(function (item) {
    caixa.appendChild(el('div', null, montarTexto(item)));
  });
  bloco.appendChild(caixa);
  return bloco;
}
function abrirPreviaImportacao(resumo) {
  return new Promise(function (resolver) {
    const overlay = el('div', 'modal-overlay');
    const caixa = el('form', 'modal');
    caixa.appendChild(el('h3', 'modal-titulo', 'Adicionar itens da lista'));
    caixa.appendChild(el('p', 'modal-descricao',
      'Arquivo: ' + resumo.arquivo + ' — nada foi gravado ainda.'));

    const corpo = el('div', 'modal-corpo');
    corpo.appendChild(paragrafoResumo('Linhas lidas: ' + resumo.linhasLidas));
    corpo.appendChild(paragrafoResumo(
      'Itens novos a cadastrar: ' + resumo.itensNovos +
      ' (+' + resumo.unidadesNovas + ' un)', resumo.itensNovos > 0));
    corpo.appendChild(paragrafoResumo(
      'Itens já cadastrados que só somam quantidade: ' + resumo.itensExistentes +
      ' (+' + resumo.unidadesSomadas + ' un)', resumo.itensExistentes > 0));
    corpo.appendChild(paragrafoResumo('Linhas ignoradas: ' + resumo.linhasIgnoradas));
    corpo.appendChild(paragrafoResumo(
      'Base atual: ' + resumo.totalAntes + ' itens. Nenhum item será apagado.'));

    const b1 = blocoAmostra('Novos (amostra)', resumo.amostraNovos, function (i) {
      return '+ ' + i.codigo + ' — ' + i.quantidade + ' un — ' + (i.descricao || '') +
        ' [' + (i.categoria || '(padrão)') + ']';
    });
    if (b1) corpo.appendChild(b1);

    const b2 = blocoAmostra('Já existentes (amostra)', resumo.amostraExistentes, function (i) {
      return '= ' + i.codigo + ' — saldo ' + i.quantidadeAtual + ' → ' +
        (Number(i.quantidadeAtual || 0) + Number(i.incremento || 0)) +
        ' (+' + i.incremento + ')';
    });
    if (b2) corpo.appendChild(b2);

    const b3 = blocoAmostra('Linhas ignoradas (amostra)', resumo.amostraIgnoradas, function (i) {
      return '— ' + (i.codigo || '(sem código)') + ': ' + i.motivo;
    });
    if (b3) corpo.appendChild(b3);

    if (resumo.alertaVolume) {
      const alerta = paragrafoResumo(
        'Atenção: o arquivo tem muito mais itens novos que a base atual. Confira se escolheu o arquivo certo.');
      alerta.style.color = '#b3261e';
      alerta.style.marginTop = '12px';
      corpo.appendChild(alerta);
    }

    caixa.appendChild(corpo);

    const rodape = el('div', 'modal-rodape');
    const cancelar = el('button', 'btn', 'Cancelar');
    cancelar.type = 'button';
    const confirmar = el('button', 'btn btn-primary', 'Acrescentar à lista');
    confirmar.type = 'submit';
    rodape.appendChild(cancelar);
    rodape.appendChild(confirmar);
    caixa.appendChild(rodape);
    overlay.appendChild(caixa);
    document.body.appendChild(overlay);

    function fechar(valor) {
      document.removeEventListener('keydown', aoTeclar);
      overlay.remove();
      resolver(valor);
    }
    function aoTeclar(e) {
      if (e.key === 'Escape') fechar(false);
    }
    cancelar.addEventListener('click', function () { fechar(false); });
    overlay.addEventListener('mousedown', function (e) {
      if (e.target === overlay) fechar(false);
    });
    document.addEventListener('keydown', aoTeclar);
    caixa.addEventListener('submit', function (e) {
      e.preventDefault();
      fechar(true);
    });
    confirmar.focus();
  });
}

async function carregarCategorias() {
  estado.categorias = await pedir(api.listarCategorias());
  const nomes = estado.categorias.map(function (c) { return c.nome; });
  if (nomes.indexOf(estado.categoria) === -1) {
    estado.categoria = nomes.length ? nomes[0] : null;
  }
  renderAbas();
}
async function carregarItens() {
  if (!estado.categoria) {
    estado.itens = [];
  } else {
    estado.itens = await pedir(api.listarItens({ categoria: estado.categoria }));
  }
  id('titulo-categoria').textContent = estado.categoria || 'Sem abas';
  aplicarModoEquivalencia();
  renderKpis();
  renderTabela();
}
async function atualizarTudo() {
  await carregarCategorias();
  await carregarItens();
}
function renderAbas() {
  const nav = document.querySelector('.tabs');
  nav.textContent = '';
  if (!estado.categorias.length) {
    nav.appendChild(el('span', 'tab tab-vazia', 'Nenhuma aba — use "Nova Aba"'));
    return;
  }
  estado.categorias.forEach(function (c) {
    const b = el('button', 'tab');
    b.type = 'button';
    b.dataset.categoria = c.nome;
    b.appendChild(el('span', null, c.nome));
    b.appendChild(el('span', 'tab-count', String(c.itens_ativos || 0)));
    if (c.nome === estado.categoria) b.classList.add('is-active');
    nav.appendChild(b);
  });
}
function renderKpis() {
  const lista = estado.itens;
  const saldo = lista.reduce(function (s, i) { return s + Number(i.saldo || 0); }, 0);
  const zerados = lista.filter(function (i) { return Number(i.saldo || 0) <= 0; }).length;
  id('kpi-codigos').textContent = String(lista.length);
  id('kpi-saldo').textContent = String(saldo);
  id('kpi-zerados').textContent = String(zerados);
}
function itensVisiveis() {
  let lista = estado.itens;
  if (estado.soPendentes && abaTemEquivalencia()) {
    lista = lista.filter(function (i) {
      return !String(i.equivalencia || '').trim();
    });
  }
  const termo = estado.busca.trim().toLowerCase();
  if (!termo) return lista;
  return lista.filter(function (i) {
    return [i.id, i.descricao, i.uso, i.marca, i.equivalencia].some(function (v) {
      return v && String(v).toLowerCase().indexOf(termo) !== -1;
    });
  });
}
function celulaEquivalencia(item) {
  const td = el('td', 'equiv');
  const caixa = el('div', 'equiv-caixa');
  const campo = el('input', 'equiv-campo');
  campo.type = 'text';
  campo.value = item.equivalencia || '';
  campo.placeholder = 'Tecfil';
  campo.autocomplete = 'off';
  campo.dataset.equivCampo = item.id;
  if (!String(item.equivalencia || '').trim()) campo.classList.add('is-pendente');
  const botao = el('button', 'equiv-salvar', 'OK');
  botao.type = 'button';
  botao.dataset.equivSalvar = item.id;
  botao.title = 'Salvar equivalência';
  caixa.appendChild(campo);
  caixa.appendChild(botao);
  td.appendChild(caixa);
  return td;
}
function renderTabela() {
  const corpo = id('corpo-tabela');
  corpo.textContent = '';
  const lista = itensVisiveis();
  const colunas = abaTemEquivalencia() ? 6 : 5;
  if (!lista.length) {
    const tr = el('tr');
    let textoVazio = 'Nenhum item nesta aba ainda.';
    if (estado.soPendentes && abaTemEquivalencia()) {
      textoVazio = 'Nenhum filtro pendente de equivalência nesta aba.';
    } else if (estado.busca) {
      textoVazio = 'Nenhum item encontrado para essa busca.';
    } else if (!estado.categoria) {
      textoVazio = 'Crie uma aba para começar.';
    }
    const td = el('td', 'vazio', textoVazio);
    td.colSpan = colunas;
    tr.appendChild(td);
    corpo.appendChild(tr);
    return;
  }
  lista.forEach(function (item) {
    const tr = el('tr');
    tr.dataset.item = item.id;
    if (Number(item.saldo || 0) <= 0) tr.classList.add('sem-saldo');
    tr.appendChild(el('td', 'codigo', item.descricao || item.id));
    tr.appendChild(el('td', 'qtd', String(item.saldo === undefined ? 0 : item.saldo)));
    tr.appendChild(el('td', 'marca', item.marca || '-'));
    if (abaTemEquivalencia()) {
      tr.appendChild(celulaEquivalencia(item));
    }
    tr.appendChild(el('td', 'uso', item.uso || '-'));
    const acoes = el('td', 'acoes');
    [['entrada', '+ Entrada', 'act act-in'],
     ['saida', '- Saída', 'act act-out'],
     ['editar', 'Editar', 'act act-edit'],
     ['excluir', 'Excluir', 'act act-del']].forEach(function (d) {
      const b = el('button', d[2], d[1]);
      b.type = 'button';
      b.dataset.action = d[0];
      acoes.appendChild(b);
    });
    tr.appendChild(acoes);
    corpo.appendChild(tr);
  });
}
async function salvarEquivalencia(item, campo) {
  if (typeof api.definirEquivalencia !== 'function') {
    throw new Error('O preload não expõe definirEquivalencia. Atualize src/main/preload.js.');
  }
  const valor = String(campo.value || '').trim();
  const r = await pedir(api.definirEquivalencia(item.id, valor));
  item.equivalencia = String((r && r.equivalencia) || '').trim();
  campo.value = item.equivalencia;
  campo.classList.toggle('is-pendente', !item.equivalencia);
  avisar('Equivalência de ' + (item.descricao || item.id) + ': ' + (item.equivalencia || 'vazia') + '.');
  if (estado.soPendentes) renderTabela();
}
async function acaoEntrada(item) {
  const ok = await abrirModal({
    titulo: 'Entrada de estoque',
    descricao: (item.descricao || item.id) + ' — saldo atual: ' + Number(item.saldo || 0),
    textoConfirmar: 'Lançar entrada',
    campos: [
      { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'number', valor: '1', min: '1' },
      { nome: 'motivo', rotulo: 'Motivo', placeholder: 'Compra, devolução, nota...' },
      { nome: 'responsavel', rotulo: 'Responsável', placeholder: 'Opcional' }
    ],
    aoConfirmar: async function (v) {
      const q = num(v.quantidade);
      if (!(q > 0)) throw new Error('Informe uma quantidade maior que zero.');
      await pedir(api.registrarMovimento({
        idItem: item.id, tipo: 'ENTRADA', quantidade: q,
        motivo: v.motivo, responsavel: v.responsavel
      }));
    }
  });
  if (!ok) return;
  avisar('Entrada de ' + num(ok.quantidade) + ' em ' + (item.descricao || item.id) + '.');
  await atualizarTudo();
}
async function acaoSaida(item) {
  const disponivel = Number(item.saldo || 0);
  if (disponivel <= 0) {
    avisar('Sem saldo em ' + (item.descricao || item.id) + '. Lance uma entrada antes.', 'erro');
    return;
  }
  const ok = await abrirModal({
    titulo: 'Saída de estoque',
    descricao: (item.descricao || item.id) + ' — saldo atual: ' + disponivel,
    textoConfirmar: 'Lançar saída',
    campos: [
      { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'number', valor: '1', min: '1', dica: 'Máximo: ' + disponivel },
      { nome: 'motivo', rotulo: 'Motivo', placeholder: 'Uso na oficina, venda, perda...' },
      { nome: 'responsavel', rotulo: 'Responsável', placeholder: 'Opcional' }
    ],
    aoConfirmar: async function (v) {
      const q = num(v.quantidade);
      if (!(q > 0)) throw new Error('Informe uma quantidade maior que zero.');
      if (q > disponivel) throw new Error('Saldo insuficiente. Disponível: ' + disponivel + '.');
      await pedir(api.registrarMovimento({
        idItem: item.id, tipo: 'CONSUMO', quantidade: q,
        motivo: v.motivo, responsavel: v.responsavel
      }));
    }
  });
  if (!ok) return;
  avisar('Saída de ' + num(ok.quantidade) + ' em ' + (item.descricao || item.id) + '.');
  await atualizarTudo();
}
async function acaoEditar(item) {
  const ok = await abrirModal({
    titulo: 'Editar item',
    descricao: 'Código: ' + (item.descricao || item.id),
    textoConfirmar: 'Salvar',
    campos: [
      { nome: 'categoria', rotulo: 'Categoria (aba)', tipo: 'select', opcoes: estado.categorias.map(function (c) { return c.nome; }), valor: item.categoria },
      { nome: 'codigo', rotulo: 'Código do item', valor: item.descricao || '' },
      { nome: 'uso', rotulo: 'Uso / aplicação', tipo: 'textarea', valor: item.uso || '', placeholder: 'UNO, PALIO, SIENA...' },
      { nome: 'marca', rotulo: 'Marca', valor: item.marca || '', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'equivalencia', rotulo: 'Equivalência Tecfil', valor: item.equivalencia || '', placeholder: 'PSL158' },
      { nome: 'unidade', rotulo: 'Unidade', valor: item.unidade || 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque mínimo', tipo: 'number', valor: String(item.estoque_minimo === undefined ? 0 : item.estoque_minimo) }
    ],
    aoConfirmar: async function (v) {
      const codigo = String(v.codigo || '').trim();
      if (!codigo) throw new Error('Informe o código do item.');
      await pedir(api.editarItem(item.id, {
        categoria: v.categoria,
        descricao: codigo,
        uso: v.uso,
        marca: v.marca,
        equivalencia: v.equivalencia,
        unidade: v.unidade,
        estoqueMinimo: num(v.estoqueMinimo) || 0
      }));
    }
  });
  if (!ok) return;
  avisar('Item ' + String(ok.codigo) + ' atualizado.');
  await atualizarTudo();
}
async function acaoExcluir(item) {
  const ok = await abrirModal({
    titulo: 'Excluir item',
    descricao: (item.descricao || item.id) + ' — saldo de ' + Number(item.saldo || 0) + ' será baixado e o item sai da aba.',
    textoConfirmar: 'Excluir item',
    campos: [
      { nome: 'motivo', rotulo: 'Motivo da exclusão', tipo: 'textarea', placeholder: 'Item descontinuado, cadastro errado...' },
      { nome: 'responsavel', rotulo: 'Responsável', placeholder: 'Opcional' }
    ],
    aoConfirmar: async function (v) {
      const m = String(v.motivo || '').trim();
      if (!m) throw new Error('Informe o motivo da exclusão.');
      await pedir(api.excluirItem(item.id, { motivo: m, responsavel: v.responsavel }));
    }
  });
  if (!ok) return;
  avisar('Item ' + (item.descricao || item.id) + ' excluído.');
  await atualizarTudo();
}
async function acaoNovoItem() {
  if (!estado.categoria) {
    avisar('Crie uma aba antes de cadastrar itens.', 'erro');
    return acaoNovaAba();
  }
  const ok = await abrirModal({
    titulo: 'Novo item / entrada',
    descricao: 'Aba: ' + estado.categoria,
    textoConfirmar: 'Cadastrar',
    campos: [
      { nome: 'codigo', rotulo: 'Código do item', placeholder: 'PSL158' },
      { nome: 'uso', rotulo: 'Uso / aplicação', tipo: 'textarea', placeholder: 'UNO, PALIO, SIENA...' },
      { nome: 'marca', rotulo: 'Marca', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'equivalencia', rotulo: 'Equivalência Tecfil', placeholder: 'PSL158', dica: 'Em branco: a regra preenche sozinha se a marca for Tecfil.' },
      { nome: 'unidade', rotulo: 'Unidade', valor: 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque mínimo', tipo: 'number', valor: '0' },
      { nome: 'quantidade', rotulo: 'Quantidade inicial', tipo: 'number', valor: '0' }
    ],
    aoConfirmar: async function (v) {
      const codigo = String(v.codigo || '').trim();
      if (!codigo) throw new Error('Informe o código do item.');
      const q = num(v.quantidade);
      if (!(q >= 0)) throw new Error('Quantidade inicial inválida.');
      const criado = await pedir(api.criarItem({
        categoria: estado.categoria,
        descricao: codigo,
        uso: v.uso,
        marca: v.marca,
        equivalencia: v.equivalencia,
        unidade: v.unidade,
        estoqueMinimo: num(v.estoqueMinimo) || 0
      }));
      if (q > 0) {
        await pedir(api.registrarMovimento({
          idItem: criado.id, tipo: 'ENTRADA', quantidade: q, motivo: 'Carga inicial'
        }));
      }
      estado.ultimaEquivalencia = criado.equivalencia || '';
    }
  });
  if (!ok) return;
  const eq = estado.ultimaEquivalencia;
  estado.ultimaEquivalencia = '';
  avisar('Item ' + String(ok.codigo).trim() + ' cadastrado' + (eq ? '. Equivalência: ' + eq + '.' : '.'));
  await atualizarTudo();
}
async function acaoNovaAba() {
  const ok = await abrirModal({
    titulo: 'Nova aba',
    descricao: 'Cada aba é uma categoria de peças.',
    textoConfirmar: 'Criar aba',
    campos: [{ nome: 'nome', rotulo: 'Nome da aba', placeholder: 'Filtro de ar' }],
    aoConfirmar: async function (v) {
      const nome = String(v.nome || '').trim();
      if (!nome) throw new Error('Informe o nome da aba.');
      await pedir(api.criarCategoria(nome));
      estado.categoria = nome;
    }
  });
  if (!ok) return;
  avisar('Aba criada.');
  await atualizarTudo();
}
async function acaoRenomearAba() {
  if (!estado.categoria) {
    avisar('Nenhuma aba ativa.', 'erro');
    return;
  }
  const atual = estado.categoria;
  const ok = await abrirModal({
    titulo: 'Renomear aba',
    descricao: 'Aba atual: ' + atual,
    textoConfirmar: 'Renomear',
    campos: [{ nome: 'nome', rotulo: 'Novo nome', valor: atual }],
    aoConfirmar: async function (v) {
      const nome = String(v.nome || '').trim();
      if (!nome) throw new Error('Informe o nome da aba.');
      if (nome === atual) return;
      await pedir(api.renomearCategoria(atual, nome));
      estado.categoria = nome;
    }
  });
  if (!ok) return;
  avisar('Aba renomeada.');
  await atualizarTudo();
}
async function acaoExcluirAba() {
  if (!estado.categoria) {
    avisar('Nenhuma aba ativa.', 'erro');
    return;
  }
  const alvo = estado.categoria;
  const ok = await abrirModal({
    titulo: 'Excluir aba',
    descricao: 'A aba "' + alvo + '" será apagada. Itens já excluídos nesta aba serão removidos definitivamente.',
    textoConfirmar: 'Excluir aba',
    campos: [],
    aoConfirmar: async function () {
      await pedir(api.excluirCategoria(alvo));
      estado.categoria = null;
    }
  });
  if (!ok) return;
  avisar('Aba "' + alvo + '" excluída.');
  await atualizarTudo();
}
async function acaoExportar() {
  const r = await pedir(api.exportarCsv(estado.categoria));
  if (!r || !r.salvo) return;
  avisar('Planilha salva: ' + r.caminho);
}
async function acaoBackup() {
  const r = await pedir(api.backupJson());
  if (!r || !r.salvo) return;
  avisar('Backup salvo: ' + r.caminho);
}
async function acaoRestaurar() {
  const r = await pedir(api.restaurarJson());
  if (!r || !r.restaurado) return;
  avisar('Restaurado: ' + r.importados + ' item(ns), ' + r.criadas + ' aba(s), ' + r.ignorados + ' ignorado(s).');
  estado.categoria = null;
  await atualizarTudo();
}
async function acaoAdicionarItens() {
  if (estado.importando) return;
  estado.importando = true;
  try {
    if (typeof api.adicionarItensMesclar !== 'function') {
      throw new Error('O preload não expõe adicionarItensMesclar. Atualize src/main/preload.js.');
    }
    const escolha = await pedir(api.escolherArquivoItens());
    if (!escolha || !escolha.escolhido) return;

    const previa = await pedir(api.adicionarItensMesclar(escolha.caminho, false));
    const resumo = previa.resumo;

    if (!resumo.itensNovos && !resumo.itensExistentes) {
      avisar('Nenhum item válido no arquivo. Nada foi alterado.', 'erro');
      return;
    }

    const confirmado = await abrirPreviaImportacao(resumo);
    if (!confirmado) return;

    const aplicado = await pedir(api.adicionarItensMesclar(escolha.caminho, true));
    if (aplicado && aplicado.nadaAFazer) {
      avisar('Nada a fazer: nenhum item novo ou somável.', 'erro');
      return;
    }
    const r = (aplicado && aplicado.resultado) || {};
    avisar('Mesclagem: ' + (r.novos || 0) + ' item(ns) novo(s) (+' +
      (r.unidadesNovas || 0) + ' un), ' + (r.somados || 0) + ' já existente(s) somado(s) (+' +
      (r.unidadesSomadas || 0) + ' un).');
    estado.categoria = null;
    await atualizarTudo();
  } finally {
    estado.importando = false;
  }
}
function garantirBotaoAdicionarItens() {
  if (document.querySelector('[data-action="adicionar-itens"]')) return;
  const botao = el('button', 'btn', '+ Adicionar itens (mesclar)');
  botao.type = 'button';
  botao.dataset.action = 'adicionar-itens';
  botao.title = 'Soma a quantidade dos itens que já existem e cadastra os que faltam. Não apaga nada.';
  const referencia = document.querySelector('[data-action="exportar-csv"]');
  if (referencia && referencia.parentNode) {
    referencia.parentNode.insertBefore(botao, referencia);
    return;
  }
  const barra = document.querySelector('.toolbar') ||
                document.querySelector('.acoes-topo') ||
                document.querySelector('header');
  if (barra) barra.appendChild(botao);
}
const acoesLinha = { entrada: acaoEntrada, saida: acaoSaida, editar: acaoEditar, excluir: acaoExcluir };
const acoesGlobais = {
  'novo-item': acaoNovoItem,
  'adicionar-itens': acaoAdicionarItens,
  'nova-aba': acaoNovaAba,
  'renomear-aba': acaoRenomearAba,
  'excluir-aba': acaoExcluirAba,
  'exportar-csv': acaoExportar,
  'backup-json': acaoBackup,
  'restaurar-json': acaoRestaurar,
  'sair': function () { return api.sair(); }
};
function ligarEventos() {
  document.addEventListener('click', async function (e) {
    const salvar = e.target.closest('[data-equiv-salvar]');
    if (salvar) {
      const item = localizarItem(salvar.dataset.equivSalvar);
      if (!item) {
        avisar('Item não encontrado. Recarregue a aba.', 'erro');
        return;
      }
      const linha = salvar.closest('tr');
      const campo = linha ? linha.querySelector('.equiv-campo') : null;
      if (!campo) return;
      salvar.disabled = true;
      try {
        await salvarEquivalencia(item, campo);
      } catch (erro) {
        avisar(erro.message || 'Falha ao salvar equivalência.', 'erro');
      } finally {
        salvar.disabled = false;
      }
      return;
    }
    const alvo = e.target.closest('[data-action]');
    if (!alvo) return;
    const acao = alvo.dataset.action;
    const linha = alvo.closest('tr[data-item]');
    try {
      if (linha && acoesLinha[acao]) {
        const item = localizarItem(linha.dataset.item);
        if (!item) {
          avisar('Item não encontrado. Recarregue a aba.', 'erro');
          return;
        }
        await acoesLinha[acao](item);
        return;
      }
      if (acoesGlobais[acao]) await acoesGlobais[acao]();
    } catch (erro) {
      avisar(erro.message || 'Falha na operação.', 'erro');
    }
  });
  const corpo = id('corpo-tabela');
  if (corpo) {
    corpo.addEventListener('keydown', async function (e) {
      if (e.key !== 'Enter') return;
      const campo = e.target.closest('.equiv-campo');
      if (!campo) return;
      e.preventDefault();
      const item = localizarItem(campo.dataset.equivCampo);
      if (!item) return;
      try {
        await salvarEquivalencia(item, campo);
      } catch (erro) {
        avisar(erro.message || 'Falha ao salvar equivalência.', 'erro');
      }
    });
  }
  const abas = document.querySelector('.tabs');
  if (abas) {
    abas.addEventListener('click', async function (e) {
      const aba = e.target.closest('.tab[data-categoria]');
      if (!aba) return;
      estado.categoria = aba.dataset.categoria;
      estado.busca = '';
      id('busca').value = '';
      renderAbas();
      try {
        await carregarItens();
      } catch (erro) {
        avisar(erro.message || 'Falha ao carregar a aba.', 'erro');
      }
    });
  }
  id('busca').addEventListener('input', function (e) {
    estado.busca = e.target.value;
    renderTabela();
  });
  const pendentes = id('so-pendentes');
  if (pendentes) {
    pendentes.addEventListener('change', function (e) {
      estado.soPendentes = !!e.target.checked;
      renderTabela();
    });
  }
}
async function iniciar() {
  if (!api) {
    avisar('Preload não carregado: a tela não acessa o banco.', 'erro');
    return;
  }
  ligarEventos();
  garantirBotaoAdicionarItens();
  try {
    const caminho = await pedir(api.caminhoBanco());
    id('status-salvo').title = caminho;
  } catch (_) { /* opcional */ }
  try {
    await atualizarTudo();
  } catch (erro) {
    avisar('Não foi possível carregar: ' + erro.message, 'erro');
  }
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciar);
} else {
  iniciar();
}