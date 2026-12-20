'use strict';

/*************************************************************
 * TELA DE AUDITORIA COM PREVIA DE IMPRESSAO
 * Arquivo: src/renderer/auditoria.js
 *
 * Fluxo: Auditoria -> filtros -> "Pre-visualizar" abre uma
 * folha A4 paisagem real, paginada por medicao. Dali saem
 * "Salvar em PDF" (printToPDF) e "Imprimir" (dialogo do
 * sistema), ambos usando exatamente este layout.
 *************************************************************/

(function () {
  if (window.__auditoriaPronta) return;
  window.__auditoriaPronta = true;

  const api = window.estoque || {};
  const ANO_ATUAL = new Date().getFullYear();

  const estado = {
    ano: 'tudo',
    periodo: 'tudo',
    tipo: 'geral',
    registros: [],
    zoom: 1
  };

  let tela = null;
  let corpo = null;
  let resumo = null;
  let selAno = null;
  let selPeriodo = null;

  let previa = null;
  let areaFolhas = null;
  let statusPrevia = null;

  const ROTULO_PERIODO = {
    tudo: 'Todo o per\u00edodo',
    hoje: 'Hoje',
    semanal: 'Semanal',
    mensal: 'Mensal'
  };

  const ROTULO_TIPO = {
    ENTRADA: 'Entrada',
    CONSUMO: 'Sa\u00edda',
    EXCLUSAO: 'Exclus\u00e3o',
    AJUSTE: 'Ajuste',
    CADASTRO: 'Cadastro',
    EDICAO: 'Edi\u00e7\u00e3o'
  };

  const CLASSE_TIPO = {
    ENTRADA: 'entrada',
    CONSUMO: 'saida',
    AJUSTE: 'saida',
    EXCLUSAO: 'exclusao',
    CADASTRO: 'cadastro',
    EDICAO: 'edicao'
  };

  const TIPOS_DO_FILTRO = {
    geral: null,
    entrada: ['ENTRADA'],
    saida: ['CONSUMO', 'AJUSTE'],
    exclusao: ['EXCLUSAO']
  };

  const CHAVES_TIPO = ['geral', 'entrada', 'saida', 'exclusao'];
  const ROTULOS_TIPO = ['Todos', 'Entradas', 'Sa\u00eddas', 'Exclus\u00f5es'];

  const COLUNAS = [
    { rotulo: 'Data', largura: 11 },
    { rotulo: 'Tipo de item', largura: 12 },
    { rotulo: 'C\u00f3digo', largura: 15 },
    { rotulo: 'Quantidade', largura: 7 },
    { rotulo: 'Movimenta\u00e7\u00e3o', largura: 10 },
    { rotulo: 'Motivo', largura: 33 },
    { rotulo: 'Respons\u00e1vel', largura: 12 }
  ];

  function id(x) { return document.getElementById(x); }

  function el(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = txt;
    return n;
  }

  /* ---------- datas ---------- */

  function isoDia(data) {
    if (!data) return null;
    return data.getFullYear() + '-' +
      String(data.getMonth() + 1).padStart(2, '0') + '-' +
      String(data.getDate()).padStart(2, '0');
  }

  function formatarData(valor) {
    if (!valor) return '-';

    const d = new Date(valor);
    if (isNaN(d.getTime())) return String(valor).slice(0, 16).replace('T', ' ');

    return d.toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function inicioDoPeriodo(periodo) {
    const agora = new Date();
    const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());

    if (periodo === 'hoje') return hoje;

    if (periodo === 'semanal') {
      const d = new Date(hoje);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d;
    }

    if (periodo === 'mensal') return new Date(agora.getFullYear(), agora.getMonth(), 1);

    return null;
  }

  function calcularJanela() {
    const inicioPeriodo = inicioDoPeriodo(estado.periodo);
    const numerico = estado.ano === 'tudo' ? null : Number(estado.ano);

    const pisoAno = numerico === null ? null : new Date(numerico, 0, 1);
    const tetoAno = numerico === null ? null : new Date(numerico, 11, 31);

    let de = inicioPeriodo;

    if (pisoAno && (!de || de < pisoAno)) de = pisoAno;

    return {
      de: de ? isoDia(de) : null,
      ate: tetoAno ? isoDia(tetoAno) : null
    };
  }

  function descricaoFiltro() {
    const ano = estado.ano === 'tudo'
      ? 'Tudo (desde a cria\u00e7\u00e3o)'
      : 'Este ano (' + estado.ano + ')';

    return ano + ' | ' + ROTULO_PERIODO[estado.periodo] + ' | ' + ROTULOS_TIPO[CHAVES_TIPO.indexOf(estado.tipo)];
  }

  /* ---------- consulta ---------- */

  async function pedir(promessa) {
    const r = await promessa;

    if (Array.isArray(r)) return r;
    if (r && r.ok === true) return r.dados;

    if (r && r.ok === false) {
      throw new Error((r.erro && r.erro.mensagem) || 'Falha ao consultar a auditoria.');
    }

    return r;
  }

  async function carregar() {
    if (typeof api.listarAuditoria !== 'function') {
      throw new Error('O preload n\u00e3o exp\u00f5e listarAuditoria. Feche e reabra o app.');
    }

    const janela = calcularJanela();

    estado.registros = await pedir(api.listarAuditoria({
      de: janela.de,
      ate: janela.ate,
      tipos: TIPOS_DO_FILTRO[estado.tipo] || null
    }));

    render();
  }

  /* ---------- render da tela ---------- */

  function celulas(registro, comTag) {
    const tds = [];

    tds.push(el('td', null, formatarData(registro.data)));
    tds.push(el('td', null, registro.categoria || '-'));
    tds.push(el('td', null, registro.descricao || '-'));

    const qtd = registro.quantidade === null || registro.quantidade === undefined
      ? '' : String(registro.quantidade);
    tds.push(el('td', 'num', qtd));

    if (comTag) {
      const tdTipo = el('td');
      tdTipo.appendChild(el('span',
        'aud-tag aud-tag-' + (CLASSE_TIPO[registro.tipo] || 'edicao'),
        ROTULO_TIPO[registro.tipo] || registro.tipo
      ));
      tds.push(tdTipo);
    } else {
      tds.push(el('td', null, ROTULO_TIPO[registro.tipo] || registro.tipo));
    }

    tds.push(el('td', null, registro.motivo || registro.uso || '-'));
    tds.push(el('td', null, registro.responsavel || '-'));

    return tds;
  }

  function render() {
    corpo.textContent = '';

    const lista = estado.registros;
    const partes = [lista.length + ' registro(s)', descricaoFiltro()];

    resumo.textContent = partes.join(' | ');

    if (!lista.length) {
      const tr = el('tr');
      const td = el('td', 'aud-vazio', 'Nenhuma movimenta\u00e7\u00e3o para os filtros escolhidos.');
      td.colSpan = 7;
      tr.appendChild(td);
      corpo.appendChild(tr);
      return;
    }

    lista.forEach(function (r) {
      const tr = el('tr');
      celulas(r, true).forEach(function (td) { tr.appendChild(td); });
      corpo.appendChild(tr);
    });
  }

  /* ---------- filtros ---------- */

  function grupoAno() {
    const g = el('div', 'aud-grupo');

    const rotulo = el('label', 'aud-grupo-rotulo', 'Ano');
    rotulo.htmlFor = 'aud-ano';
    g.appendChild(rotulo);

    selAno = el('select', 'aud-select');
    selAno.id = 'aud-ano';

    const opTudo = el('option', null, 'Tudo (desde a cria\u00e7\u00e3o)');
    opTudo.value = 'tudo';

    const opAno = el('option', null, 'Este ano (' + ANO_ATUAL + ')');
    opAno.value = String(ANO_ATUAL);

    selAno.appendChild(opTudo);
    selAno.appendChild(opAno);
    selAno.value = estado.ano;

    selAno.addEventListener('change', async function () {
      estado.ano = selAno.value;
      await recarregar();
    });

    g.appendChild(selAno);
    return g;
  }

  function grupoPeriodo() {
    const g = el('div', 'aud-grupo');

    const rotulo = el('label', 'aud-grupo-rotulo', 'Per\u00edodo');
    rotulo.htmlFor = 'aud-periodo';
    g.appendChild(rotulo);

    selPeriodo = el('select', 'aud-select');
    selPeriodo.id = 'aud-periodo';

    ['tudo', 'hoje', 'semanal', 'mensal'].forEach(function (p) {
      const op = el('option', null, ROTULO_PERIODO[p]);
      op.value = p;
      selPeriodo.appendChild(op);
    });

    selPeriodo.value = estado.periodo;

    selPeriodo.addEventListener('change', async function () {
      estado.periodo = selPeriodo.value;
      await recarregar();
    });

    g.appendChild(selPeriodo);
    return g;
  }

  function grupoTipo() {
    const g = el('div', 'aud-grupo');
    g.appendChild(el('span', 'aud-grupo-rotulo', 'Tipo'));

    CHAVES_TIPO.forEach(function (chave, i) {
      const b = el('button', 'aud-chip' + (estado.tipo === chave ? ' is-ativo' : ''), ROTULOS_TIPO[i]);
      b.type = 'button';

      b.addEventListener('click', async function () {
        estado.tipo = chave;
        atualizarChips();
        await recarregar();
      });

      g.appendChild(b);
    });

    return g;
  }

  function atualizarChips() {
    if (!tela) return;

    tela.querySelectorAll('.aud-chip').forEach(function (b, i) {
      b.classList.toggle('is-ativo', CHAVES_TIPO[i] === estado.tipo);
    });
  }

  async function recarregar() {
    try {
      await carregar();
    } catch (erro) {
      resumo.textContent = 'Falha: ' + erro.message;
    }
  }

  /* ---------- previa de impressao ---------- */

  function novaFolha() {
    const wrap = el('div', 'aud-folha-wrap');
    const folha = el('div', 'aud-folha');

    const topo = el('div', 'aud-folha-topo');
    topo.appendChild(el('h3', null, 'Auditoria de movimenta\u00e7\u00f5es'));
    topo.appendChild(el('p', null, descricaoFiltro() + ' | ' + estado.registros.length + ' registro(s)'));

    const corpoFolha = el('div', 'aud-folha-corpo');

    const tabela = el('table', 'aud-folha-tabela');

    const colgroup = el('colgroup');
    COLUNAS.forEach(function (c) {
      const col = el('col');
      col.style.width = c.largura + '%';
      colgroup.appendChild(col);
    });

    const thead = el('thead');
    const linhaCab = el('tr');
    COLUNAS.forEach(function (c) { linhaCab.appendChild(el('th', null, c.rotulo)); });
    thead.appendChild(linhaCab);

    const tbody = el('tbody');

    tabela.appendChild(colgroup);
    tabela.appendChild(thead);
    tabela.appendChild(tbody);

    corpoFolha.appendChild(tabela);

    const pe = el('div', 'aud-folha-pe');
    const peEsq = el('span', null, 'Gerado em ' + formatarData(new Date().toISOString()));
    const peDir = el('span', 'aud-folha-numero', '');
    pe.appendChild(peEsq);
    pe.appendChild(peDir);

    folha.appendChild(topo);
    folha.appendChild(corpoFolha);
    folha.appendChild(pe);

    wrap.appendChild(folha);

    return {
      wrap: wrap,
      folha: folha,
      topo: topo,
      corpo: corpoFolha,
      tabela: tabela,
      tbody: tbody,
      pe: pe
    };
  }

  function paginar() {
    if (!areaFolhas) return;

    areaFolhas.textContent = '';

    const lista = estado.registros;

    if (!lista.length) {
      statusPrevia.textContent = 'Nada para imprimir';
      return;
    }

    const folhas = [];
    let atual = novaFolha();

    areaFolhas.appendChild(atual.wrap);
    folhas.push(atual);

    lista.forEach(function (r) {
      const tr = el('tr');
      celulas(r, false).forEach(function (td) { tr.appendChild(td); });

      atual.tbody.appendChild(tr);

      /* estourou a area util: desfaz e abre nova folha */
      if (atual.corpo.scrollHeight > atual.corpo.clientHeight + 1) {
        atual.tbody.removeChild(tr);

        if (!atual.tbody.children.length) {
          atual.tbody.appendChild(tr);
        } else {
          atual = novaFolha();
          areaFolhas.appendChild(atual.wrap);
          folhas.push(atual);

          const tr2 = el('tr');
          celulas(r, false).forEach(function (td) { tr2.appendChild(td); });
          atual.tbody.appendChild(tr2);
        }
      }
    });

    const total = folhas.length;

    folhas.forEach(function (f, i) {
      const numero = f.pe.querySelector('.aud-folha-numero');
      numero.textContent = 'P\u00e1gina ' + (i + 1) + ' de ' + total;
    });

    statusPrevia.textContent = lista.length + ' registro(s) em ' + total +
      ' p\u00e1gina(s) | A4 paisagem';
  }

  function aplicarZoom() {
    if (!areaFolhas) return;
    areaFolhas.style.setProperty('--aud-zoom', String(estado.zoom));
  }

  function definirZoom(valor) {
    estado.zoom = Math.min(1.6, Math.max(0.35, Number(valor.toFixed(2))));
    aplicarZoom();
  }

  async function salvarPdf() {
    if (typeof api.auditoriaPdf !== 'function') {
      statusPrevia.textContent = 'Salvar em PDF indispon\u00edvel: reinicie o app.';
      return;
    }

    statusPrevia.textContent = 'Gerando PDF...';

    try {
      const r = await api.auditoriaPdf();

      if (r && r.ok && r.dados && r.dados.salvo) {
        statusPrevia.textContent = 'PDF salvo em: ' + r.dados.caminho;
      } else if (r && r.ok) {
        statusPrevia.textContent = 'Salvamento cancelado.';
      } else {
        statusPrevia.textContent = 'Falha: ' +
          ((r && r.erro && r.erro.mensagem) || 'n\u00e3o foi poss\u00edvel gerar o PDF.');
      }
    } catch (erro) {
      statusPrevia.textContent = 'Falha: ' + erro.message;
    }
  }

  async function imprimir() {
    if (typeof api.auditoriaImprimir !== 'function') {
      statusPrevia.textContent = 'Impress\u00e3o indispon\u00edvel: reinicie o app.';
      return;
    }

    statusPrevia.textContent = 'Abrindo a janela de impress\u00e3o...';

    try {
      const r = await api.auditoriaImprimir();

      if (r && r.ok) {
        statusPrevia.textContent = 'Impress\u00e3o enviada.';
      } else {
        statusPrevia.textContent = 'Falha: ' +
          ((r && r.erro && r.erro.mensagem) || 'a impress\u00e3o foi cancelada.');
      }
    } catch (erro) {
      statusPrevia.textContent = 'Falha: ' + erro.message;
    }
  }

  function montarPrevia() {
    if (previa) return;

    previa = el('div', 'aud-previa');
    previa.id = 'aud-previa';
    previa.hidden = true;

    const topo = el('div', 'aud-previa-topo');
    topo.appendChild(el('h2', 'aud-previa-titulo', 'Pr\u00e9via de impress\u00e3o pr\u00e9via'));

    const acoes = el('div', 'aud-acoes');

    const bMenos = el('button', 'btn btn-sm', '\u2212');
    bMenos.type = 'button';
    bMenos.title = 'Diminuir zoom';
    bMenos.addEventListener('click', function () { definirZoom(estado.zoom - 0.1); });

    const bMais = el('button', 'btn btn-sm', '+');
    bMais.type = 'button';
    bMais.title = 'Aumentar zoom';
    bMais.addEventListener('click', function () { definirZoom(estado.zoom + 0.1); });

    const bPdf = el('button', 'btn', 'Salvar em PDF');
    bPdf.type = 'button';
    bPdf.addEventListener('click', salvarPdf);

    const bImprimir = el('button', 'btn btn-primary', 'Imprimir');
    bImprimir.type = 'button';
    bImprimir.addEventListener('click', imprimir);

    const bVoltar = el('button', 'btn', 'Voltar');
    bVoltar.type = 'button';
    bVoltar.addEventListener('click', fecharPrevia);

    acoes.appendChild(bMenos);
    acoes.appendChild(bMais);
    acoes.appendChild(bPdf);
    acoes.appendChild(bImprimir);
    acoes.appendChild(bVoltar);

    topo.appendChild(acoes);

    statusPrevia = el('div', 'aud-previa-status', '');
    topo.appendChild(statusPrevia);

    areaFolhas = el('div', 'aud-previa-area');

    previa.appendChild(topo);
    previa.appendChild(areaFolhas);

    document.body.appendChild(previa);
  }

  function abrirPrevia() {
    montarPrevia();

    previa.hidden = false;
    document.body.classList.add('aud-imprimindo');

    estado.zoom = Math.min(1, (window.innerWidth - 80) / (297 * (96 / 25.4)));
    if (!(estado.zoom > 0.3)) estado.zoom = 0.8;

    paginar();
    aplicarZoom();
  }

  function fecharPrevia() {
    if (!previa) return;
    previa.hidden = true;
    document.body.classList.remove('aud-imprimindo');
  }

  /* ---------- montagem da tela ---------- */

  function montar() {
    if (tela) return;

    tela = el('div', 'aud-tela');
    tela.id = 'auditoria';
    tela.hidden = true;

    const topo = el('div', 'aud-topo');
    topo.appendChild(el('h2', 'aud-titulo', 'Auditoria de movimenta\u00e7\u00f5es'));

    const acoes = el('div', 'aud-acoes');

    const btnPrevia = el('button', 'btn btn-primary', 'Pr\u00e9-visualizar impress\u00e3o');
    btnPrevia.type = 'button';
    btnPrevia.addEventListener('click', abrirPrevia);

    const btnFechar = el('button', 'btn', 'Fechar');
    btnFechar.type = 'button';
    btnFechar.addEventListener('click', function () { tela.hidden = true; });

    acoes.appendChild(btnPrevia);
    acoes.appendChild(btnFechar);
    topo.appendChild(acoes);

    const filtros = el('div', 'aud-filtros');
    filtros.appendChild(grupoAno());
    filtros.appendChild(grupoPeriodo());
    filtros.appendChild(grupoTipo());

    resumo = el('div', 'aud-resumo', 'Carregando...');

    const scroll = el('div', 'aud-scroll');
    const tabela = el('table', 'aud-tabela');

    const colgroup = el('colgroup');
    COLUNAS.forEach(function (c) {
      const col = el('col');
      col.style.width = c.largura + '%';
      colgroup.appendChild(col);
    });

    const thead = el('thead');
    const linhaCab = el('tr');
    COLUNAS.forEach(function (c) { linhaCab.appendChild(el('th', null, c.rotulo)); });
    thead.appendChild(linhaCab);

    corpo = el('tbody');

    tabela.appendChild(colgroup);
    tabela.appendChild(thead);
    tabela.appendChild(corpo);

    scroll.appendChild(tabela);

    tela.appendChild(topo);
    tela.appendChild(filtros);
    tela.appendChild(resumo);
    tela.appendChild(scroll);

    document.body.appendChild(tela);
  }

  async function abrir() {
    montar();
    tela.hidden = false;
    resumo.textContent = 'Carregando...';
    await recarregar();
  }

  function instalarBotao() {
    if (id('btn-auditoria')) return;

    const sair = document.querySelector('[data-action="sair"]');
    if (!sair) return;

    const btn = el('button', 'btn', 'Auditoria');
    btn.type = 'button';
    btn.id = 'btn-auditoria';

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      abrir();
    });

    sair.parentNode.insertBefore(btn, sair);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', instalarBotao);
  } else {
    instalarBotao();
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;

    if (previa && !previa.hidden) { fecharPrevia(); return; }
    if (tela && !tela.hidden) tela.hidden = true;
  });
})();
