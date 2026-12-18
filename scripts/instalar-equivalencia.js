'use strict';

/*************************************************************
 * INSTALA A COLUNA DE EQUIVALENCIA (somente em abas de filtro)
 * Arquivo: scripts/instalar-equivalencia.js
 *
 * Faz as quatro partes de uma vez:
 *   1. reescreve src/renderer/app.js
 *   2. insere o <th> EQUIVALENCIA no index.html
 *   3. insere o filtro "Somente sem equivalencia"
 *   4. acrescenta os estilos no styles.css
 *
 * Nao depende de ancoras no app.js: o arquivo e substituido.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const APP = path.join(RAIZ, 'src', 'renderer', 'app.js');
const HTML = path.join(RAIZ, 'src', 'renderer', 'index.html');
const CSS = path.join(RAIZ, 'src', 'renderer', 'styles.css');

const relatorio = [];

/* ==================== 1. app.js ==================== */

const appJs = String.raw`'use strict';

const api = window.estoque;

const estado = {
  categorias: [],
  categoria: null,
  itens: [],
  busca: '',
  soPendentes: false,
  ultimaEquivalencia: ''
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
    nav.appendChild(el('span', 'tab tab-vazia', 'Nenhuma aba - use "Nova Aba"'));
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
  botao.title = 'Salvar equivalencia';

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
      textoVazio = 'Nenhum filtro pendente de equivalencia nesta aba.';
    } else if (estado.busca) {
      textoVazio = 'Nenhum item encontrado para essa busca.';
    } else if (!estado.categoria) {
      textoVazio = 'Crie uma aba para comecar.';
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
     ['saida', '- Saida', 'act act-out'],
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
    throw new Error('O preload nao expoe definirEquivalencia. Atualize src/main/preload.js.');
  }

  const valor = String(campo.value || '').trim();
  const r = await pedir(api.definirEquivalencia(item.id, valor));

  item.equivalencia = String((r && r.equivalencia) || '').trim();
  campo.value = item.equivalencia;
  campo.classList.toggle('is-pendente', !item.equivalencia);

  avisar('Equivalencia de ' + (item.descricao || item.id) + ': ' + (item.equivalencia || 'vazia') + '.');

  if (estado.soPendentes) renderTabela();
}

async function acaoEntrada(item) {
  const ok = await abrirModal({
    titulo: 'Entrada de estoque',
    descricao: (item.descricao || item.id) + ' - saldo atual: ' + Number(item.saldo || 0),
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
    titulo: 'Saida de estoque',
    descricao: (item.descricao || item.id) + ' - saldo atual: ' + disponivel,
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
  avisar('Saida de ' + num(ok.quantidade) + ' em ' + (item.descricao || item.id) + '.');
  await atualizarTudo();
}

async function acaoEditar(item) {
  const ok = await abrirModal({
    titulo: 'Editar item',
    descricao: 'Codigo: ' + (item.descricao || item.id),
    textoConfirmar: 'Salvar',
    campos: [
      { nome: 'categoria', rotulo: 'Categoria (aba)', tipo: 'select', opcoes: estado.categorias.map(function (c) { return c.nome; }), valor: item.categoria },
      { nome: 'codigo', rotulo: 'Codigo do item', valor: item.descricao || '' },
      { nome: 'uso', rotulo: 'Uso / aplicacao', tipo: 'textarea', valor: item.uso || '', placeholder: 'UNO, PALIO, SIENA...' },
      { nome: 'marca', rotulo: 'Marca', valor: item.marca || '', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'equivalencia', rotulo: 'Equivalencia Tecfil', valor: item.equivalencia || '', placeholder: 'PSL158' },
      { nome: 'unidade', rotulo: 'Unidade', valor: item.unidade || 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque minimo', tipo: 'number', valor: String(item.estoque_minimo === undefined ? 0 : item.estoque_minimo) }
    ],
    aoConfirmar: async function (v) {
      const codigo = String(v.codigo || '').trim();
      if (!codigo) throw new Error('Informe o codigo do item.');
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
    descricao: (item.descricao || item.id) + ' - saldo de ' + Number(item.saldo || 0) + ' sera baixado e o item sai da aba.',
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
  avisar('Item ' + (item.descricao || item.id) + ' excluido.');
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
      { nome: 'codigo', rotulo: 'Codigo do item', placeholder: 'PSL158' },
      { nome: 'uso', rotulo: 'Uso / aplicacao', tipo: 'textarea', placeholder: 'UNO, PALIO, SIENA...' },
      { nome: 'marca', rotulo: 'Marca', placeholder: 'Tecfil, Wega, Mahle...' },
      { nome: 'equivalencia', rotulo: 'Equivalencia Tecfil', placeholder: 'PSL158', dica: 'Em branco: a regra preenche sozinha se a marca for Tecfil.' },
      { nome: 'unidade', rotulo: 'Unidade', valor: 'UN' },
      { nome: 'estoqueMinimo', rotulo: 'Estoque minimo', tipo: 'number', valor: '0' },
      { nome: 'quantidade', rotulo: 'Quantidade inicial', tipo: 'number', valor: '0' }
    ],
    aoConfirmar: async function (v) {
      const codigo = String(v.codigo || '').trim();
      if (!codigo) throw new Error('Informe o codigo do item.');

      const q = num(v.quantidade);
      if (!(q >= 0)) throw new Error('Quantidade inicial invalida.');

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

  avisar('Item ' + String(ok.codigo).trim() + ' cadastrado' + (eq ? '. Equivalencia: ' + eq + '.' : '.'));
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
    const salvar = e.target.closest('[data-equiv-salvar]');

    if (salvar) {
      const item = localizarItem(salvar.dataset.equivSalvar);

      if (!item) {
        avisar('Item nao encontrado. Recarregue a aba.', 'erro');
        return;
      }

      const linha = salvar.closest('tr');
      const campo = linha ? linha.querySelector('.equiv-campo') : null;
      if (!campo) return;

      salvar.disabled = true;

      try {
        await salvarEquivalencia(item, campo);
      } catch (erro) {
        avisar(erro.message || 'Falha ao salvar equivalencia.', 'erro');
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
        avisar(erro.message || 'Falha ao salvar equivalencia.', 'erro');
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
`;

fs.writeFileSync(APP, appJs, 'utf8');
relatorio.push('app.js reescrito');

/* ==================== 2. index.html ==================== */

let html = fs.readFileSync(HTML, 'utf8').replace(/\r\n/g, '\n');
const tinhaBom = html.charCodeAt(0) === 0xFEFF;
if (tinhaBom) html = html.slice(1);

/* 2a. <th> da equivalencia depois do <th> de MARCA */
if (html.indexOf('col-equiv') === -1) {
  const m = html.match(/<th[^>]*class="[^"]*col-marca[^"]*"[^>]*>[\s\S]*?<\/th>/);

  if (m) {
    html = html.split(m[0]).join(
      m[0] + '\n              <th class="col-equiv" id="th-equiv">EQUIVAL&Ecirc;NCIA</th>'
    );
    relatorio.push('html: <th> EQUIVALENCIA inserido');
  } else {
    relatorio.push('html: ATENCAO - nao achei o <th> de MARCA');
  }
} else {
  relatorio.push('html: <th> EQUIVALENCIA ja existia');
}

/* 2b. id do th */
if (html.indexOf('col-equiv') !== -1 && html.indexOf('id="th-equiv"') === -1) {
  html = html.replace(/<th class="col-equiv">/, '<th class="col-equiv" id="th-equiv">');
  relatorio.push('html: id="th-equiv" adicionado');
}

/* 2c. filtro de pendentes */
if (html.indexOf('id="so-pendentes"') === -1) {
  const i = html.indexOf('data-action="excluir-aba"');

  if (i !== -1) {
    const fim = html.indexOf('</button>', i);

    if (fim !== -1) {
      const pos = fim + '</button>'.length;
      const label = '\n        <label class="chk-pendentes" id="caixa-pendentes">' +
        '<input type="checkbox" id="so-pendentes" />' +
        '<span>Somente sem equival&ecirc;ncia</span></label>';

      html = html.slice(0, pos) + label + html.slice(pos);
      relatorio.push('html: filtro de pendentes inserido');
    }
  } else {
    relatorio.push('html: ATENCAO - nao achei o botao excluir-aba');
  }
} else {
  relatorio.push('html: filtro de pendentes ja existia');
}

/* 2d. id na label */
if (html.indexOf('id="so-pendentes"') !== -1 && html.indexOf('id="caixa-pendentes"') === -1) {
  html = html.replace(/<label class="chk-pendentes">/, '<label class="chk-pendentes" id="caixa-pendentes">');
  relatorio.push('html: id="caixa-pendentes" adicionado');
}

/* 2e. colspan generico */
if (html.indexOf('colspan="5"') !== -1) {
  html = html.split('colspan="5"').join('colspan="6"');
  relatorio.push('html: colspan 5 -> 6');
}

fs.writeFileSync(HTML, (tinhaBom ? '\uFEFF' : '') + html, 'utf8');

/* ==================== 3. styles.css ==================== */

let css = fs.readFileSync(CSS, 'utf8').replace(/\r\n/g, '\n');

if (css.indexOf('equiv-campo') === -1) {
  css += [
    '',
    '/* ---------- coluna de equivalencia ---------- */',
    'th[hidden], label[hidden] { display: none !important; }',
    '.grid .col-equiv { width: 150px; }',
    '.grid td.equiv { padding-top: 4px; padding-bottom: 4px; }',
    '.equiv-caixa { display: flex; gap: 4px; align-items: center; }',
    '.equiv-campo {',
    '  flex: 1 1 auto; min-width: 0; padding: 4px 6px;',
    '  font: inherit; font-size: 12px; color: inherit;',
    '  border: 1px solid #cbd5e1; border-radius: 4px; background: #fff;',
    '}',
    '.equiv-campo:focus { outline: 2px solid rgba(37, 99, 235, 0.35); outline-offset: -1px; }',
    '.equiv-campo.is-pendente { border-color: #c2410c; background: #fff7ed; }',
    '.equiv-salvar {',
    '  flex: 0 0 auto; padding: 4px 7px; font-size: 11px; line-height: 1;',
    '  color: inherit; background: #fff; cursor: pointer;',
    '  border: 1px solid #cbd5e1; border-radius: 4px;',
    '}',
    '.equiv-salvar:hover { background: #f1f5f9; }',
    '.equiv-salvar:disabled { opacity: 0.5; cursor: default; }',
    '.chk-pendentes {',
    '  display: inline-flex; align-items: center; gap: 6px;',
    '  font-size: 12px; color: #64748b; cursor: pointer; user-select: none;',
    '}',
    '.chk-pendentes input { margin: 0; }',
    ''
  ].join('\n');

  fs.writeFileSync(CSS, css, 'utf8');
  relatorio.push('styles.css: estilos adicionados');
} else {
  relatorio.push('styles.css: estilos ja existiam');
}

/* ==================== 4. verificacao ==================== */

const htmlOk = fs.readFileSync(HTML, 'utf8');
const appOk = fs.readFileSync(APP, 'utf8');

const checagens = [
  ['index.html tem <th> EQUIVALENCIA', htmlOk.indexOf('col-equiv') !== -1],
  ['index.html tem id="th-equiv"', htmlOk.indexOf('id="th-equiv"') !== -1],
  ['index.html tem o checkbox so-pendentes', htmlOk.indexOf('id="so-pendentes"') !== -1],
  ['index.html tem id="caixa-pendentes"', htmlOk.indexOf('id="caixa-pendentes"') !== -1],
  ['app.js define abaTemEquivalencia', appOk.indexOf('function abaTemEquivalencia') !== -1],
  ['app.js define celulaEquivalencia', appOk.indexOf('function celulaEquivalencia') !== -1],
  ['app.js chama aplicarModoEquivalencia', appOk.indexOf('aplicarModoEquivalencia()') !== -1]
];

console.log('--- RELATORIO ---');
for (const r of relatorio) console.log('  ' + r);

console.log('');
console.log('--- VERIFICACAO ---');

let falhou = 0;

for (const c of checagens) {
  console.log((c[1] ? 'OK   ' : 'FALHA') + '  ' + c[0]);
  if (!c[1]) falhou++;
}

console.log('');
if (falhou) {
  console.log('Ainda faltam ' + falhou + ' item(ns). Nao rode o app ainda.');
  process.exit(1);
}

console.log('Tudo pronto. Rode: npm start');
