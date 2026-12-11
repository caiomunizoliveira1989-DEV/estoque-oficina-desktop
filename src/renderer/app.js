'use strict';

const api = window.estoque;

const estado = {
  categorias: [],
  categoria: null,
  itens: [],
  busca: ''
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
        erroCaixa.textContent = erro.message || 'Nao foi possivel concluir.';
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
  const termo = estado.busca.trim().toLowerCase();
  if (!termo) return estado.itens;

  return estado.itens.filter(function (i) {
    return [i.id, i.descricao, i.marca].some(function (v) {
      return v && String(v).toLowerCase().indexOf(termo) !== -1;
    });
  });
}

function renderTabela() {
  const corpo = id('corpo-tabela');
  corpo.textContent = '';

  const lista = itensVisiveis();

  if (!lista.length) {
    const tr = el('tr');
    const td = el('td', 'vazio', estado.busca
      ? 'Nenhum item encontrado para essa busca.'
      : (estado.categoria ? 'Nenhum item nesta aba ainda.' : 'Crie uma aba para comecar.'));
    td.colSpan = 5;
    tr.appendChild(td);
    corpo.appendChild(tr);
    return;
  }

  lista.forEach(function (item) {
    const tr = el('tr');
    tr.dataset.item = item.id;
    if (Number(item.saldo || 0) <= 0) tr.classList.add('sem-saldo');

    tr.appendChild(el('td', 'codigo', item.id));
    tr.appendChild(el('td', 'qtd', String(item.saldo === undefined ? 0 : item.saldo)));
    tr.appendChild(el('td', 'marca', item.marca || '—'));
    tr.appendChild(el('td', 'uso', item.descricao || '—'));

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

async function acaoEntrada(item) {
  const ok = await abrirModal({
    titulo: 'Entrada de estoque',
    descricao: item.id + ' — ' + (item.descricao || ''),
    textoConfirmar: 'Lancar entrada',
    campos: [
      { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'number', valor: '1', min: '1' },
      { nome: 'motivo', rotulo: 'Motivo', placeholder: 'Compra, devolucao, nota...' },
      { nome: 'responsavel', rotulo: 'Responsavel', placeholder: 'Opcional' }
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
  avisar('Entrada de ' + num(ok.quantidade) + ' em ' + item.id + '.');
  await atualizarTudo();
}

async function acaoSaida(item) {
  const disponivel = Number(item.saldo || 0);

  if (disponivel <= 0) {
    avisar('Sem saldo em ' + item.id + '. Lance uma entrada antes.', 'erro');
    return;
  }

  const ok = await abrirModal({
    titulo: 'Saída de estoque',
    descricao: item.id + ' — saldo atual: ' + disponivel,
    textoConfirmar: 'Lancar saida',
    campos: [
      { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'number', valor: '1', min: '1', dica: 'Maximo: ' + disponivel },
      { nome: 'motivo', rotulo: 'Motivo', placeholder: 'Uso na oficina, venda, perda...' },
      { nome: 'responsavel', rotulo: 'Responsavel', placeholder: 'Opcional' }
    ],
    aoConfirmar: async function (v) {
      const q = num(v.quantidade);
      if (!(q > 0)) throw new Error('Informe uma quantidade maior que zero.');
      if (q > disponivel) throw new Error('Saldo insuficiente. Disponivel: ' + disponivel + '.');

      await pedir(api.registrarMovimento({
        idItem: item.id, tipo: 'CONSUMO', quantidade: q,
        motivo: v.motivo, responsavel: v.responsavel
      }));
    }
  });

  if (!ok) return;
  avisar('Saida de ' + num(ok.quantidade) + ' em ' + item.id + '.');
  await atualizarTudo();
}

async function acaoEditar(item) {
  const ok = await abrirModal({
    titulo: 'Editar item',
    descricao: item.id,
    textoConfirmar: 'Salvar',
    campos: [
      { nome: 'categoria', rotulo: 'Categoria (aba)', tipo: 'select', opcoes: estado.categorias.map(function (c) { return c.nome; }), valor: item.categoria },
      { nome: 'descricao', rotulo: 'Uso / aplicacao', tipo: 'textarea', valor: item.descricao || '' },
      { nome: 'marca', rotulo: 'Marca', valor: item.marca || '', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'unidade', rotulo: 'Unidade', valor: item.unidade || 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque minimo', tipo: 'number', valor: String(item.estoque_minimo === undefined ? 0 : item.estoque_minimo) }
    ],
    aoConfirmar: async function (v) {
      const d = String(v.descricao || '').trim();
      if (!d) throw new Error('Informe o uso / aplicacao.');

      await pedir(api.editarItem(item.id, {
        categoria: v.categoria,
        descricao: d,
        marca: v.marca,
        unidade: v.unidade,
        estoqueMinimo: num(v.estoqueMinimo) || 0
      }));
    }
  });

  if (!ok) return;
  avisar('Item ' + item.id + ' atualizado.');
  await atualizarTudo();
}

async function acaoExcluir(item) {
  const ok = await abrirModal({
    titulo: 'Excluir item',
    descricao: item.id + ' — saldo de ' + Number(item.saldo || 0) + ' sera baixado e o item sai da aba.',
    textoConfirmar: 'Excluir item',
    campos: [
      { nome: 'motivo', rotulo: 'Motivo da exclusao', tipo: 'textarea', placeholder: 'Item descontinuado, cadastro errado...' },
      { nome: 'responsavel', rotulo: 'Responsavel', placeholder: 'Opcional' }
    ],
    aoConfirmar: async function (v) {
      const m = String(v.motivo || '').trim();
      if (!m) throw new Error('Informe o motivo da exclusao.');

      await pedir(api.excluirItem(item.id, { motivo: m, responsavel: v.responsavel }));
    }
  });

  if (!ok) return;
  avisar('Item ' + item.id + ' excluido.');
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
      { nome: 'id', rotulo: 'Codigo do item', placeholder: 'PSL158' },
      { nome: 'descricao', rotulo: 'Uso / aplicacao', tipo: 'textarea', placeholder: 'UNO, PALIO, SIENA...' },
      { nome: 'marca', rotulo: 'Marca', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'unidade', rotulo: 'Unidade', valor: 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque minimo', tipo: 'number', valor: '0' },
      { nome: 'quantidade', rotulo: 'Quantidade inicial', tipo: 'number', valor: '0' }
    ],
    aoConfirmar: async function (v) {
      const codigo = String(v.id || '').trim().toUpperCase();
      const desc = String(v.descricao || '').trim();

      if (!codigo) throw new Error('Informe o codigo do item.');
      if (!desc) throw new Error('Informe o uso / aplicacao.');

      const q = num(v.quantidade);
      if (!(q >= 0)) throw new Error('Quantidade inicial invalida.');

      await pedir(api.criarItem({
        id: codigo,
        categoria: estado.categoria,
        descricao: desc,
        marca: v.marca,
        unidade: v.unidade,
        estoqueMinimo: num(v.estoqueMinimo) || 0
      }));

      if (q > 0) {
        await pedir(api.registrarMovimento({
          idItem: codigo, tipo: 'ENTRADA', quantidade: q, motivo: 'Carga inicial'
        }));
      }
    }
  });

  if (!ok) return;
  avisar('Item ' + String(ok.id).toUpperCase() + ' cadastrado.');
  await atualizarTudo();
}

async function acaoNovaAba() {
  const ok = await abrirModal({
    titulo: 'Nova aba',
    descricao: 'Cada aba e uma categoria de pecas.',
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
    descricao: 'A aba "' + alvo + '" sera apagada. So e permitido quando nao tem nenhum item.',
    textoConfirmar: 'Excluir aba',
    campos: [],
    aoConfirmar: async function () {
      await pedir(api.excluirCategoria(alvo));
      estado.categoria = null;
    }
  });

  if (!ok) return;
  avisar('Aba "' + alvo + '" excluida.');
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

const acoesLinha = { entrada: acaoEntrada, saida: acaoSaida, editar: acaoEditar, excluir: acaoExcluir };

const acoesGlobais = {
  'novo-item': acaoNovoItem,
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
    const alvo = e.target.closest('[data-action]');
    if (!alvo) return;

    const acao = alvo.dataset.action;
    const linha = alvo.closest('tr[data-item]');

    try {
      if (linha && acoesLinha[acao]) {
        const item = estado.itens.filter(function (i) { return i.id === linha.dataset.item; })[0];
        if (!item) {
          avisar('Item nao encontrado. Recarregue a aba.', 'erro');
          return;
        }
        await acoesLinha[acao](item);
        return;
      }

      if (acoesGlobais[acao]) await acoesGlobais[acao]();
    } catch (erro) {
      avisar(erro.message || 'Falha na operacao.', 'erro');
    }
  });

  document.querySelector('.tabs').addEventListener('click', async function (e) {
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

  id('busca').addEventListener('input', function (e) {
    estado.busca = e.target.value;
    renderTabela();
  });
}

async function iniciar() {
  if (!api) {
    avisar('Preload nao carregado: a tela nao acessa o banco.', 'erro');
    return;
  }

  ligarEventos();

  try {
    const caminho = await pedir(api.caminhoBanco());
    id('status-salvo').title = caminho;
  } catch (_) { /* opcional */ }

  try {
    await atualizarTudo();
  } catch (erro) {
    avisar('Nao foi possivel carregar: ' + erro.message, 'erro');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciar);
} else {
  iniciar();
}