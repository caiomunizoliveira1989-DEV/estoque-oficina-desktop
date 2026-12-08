/*************************************************************
 * CONTROLE DE ESTOQUE — OFICINA
 * Arquivo: Code.gs
 *
 * INSTALAÇÃO
 *   1. clasp push           (envia este arquivo ao Apps Script)
 *   2. No editor, execute instalar() uma única vez
 *   3. Recarregue a planilha: o menu "Estoque" aparece na barra
 *
 * MODELO DE DADOS
 *   Itens      -> cadastro do que existe na oficina
 *   Movimentos -> histórico imutável (entrada, consumo, exclusão, ajuste)
 *   Categorias -> lista que alimenta as abas do painel
 *
 * O saldo NUNCA é digitado: ele é sempre a soma dos movimentos.
 * Isso evita divergência entre o que a tela mostra e o histórico.
 *************************************************************/

const ABA_ITENS        = 'Itens';
const ABA_MOVIMENTOS   = 'Movimentos';
const ABA_CATEGORIAS   = 'Categorias';
const PASTA_RELATORIOS = 'Relatórios de Estoque';

const ENTRADA  = 'ENTRADA';
const CONSUMO  = 'CONSUMO';
const EXCLUSAO = 'EXCLUSAO';
const AJUSTE   = 'AJUSTE';

const CAB_ITENS = [
  'ID', 'Categoria', 'Descrição', 'Unidade', 'Estoque Mínimo',
  'Localização', 'Observação', 'Ativo', 'Criado em', 'Atualizado em'
];

const CAB_MOVIMENTOS = [
  'Data/Hora', 'ID Item', 'Categoria', 'Descrição', 'Tipo',
  'Quantidade', 'Motivo', 'Responsável'
];

const CAB_CATEGORIAS = ['Categoria', 'Ordem', 'Ativa'];

/* ============================================================
 * MENU
 * ============================================================ */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Estoque')
    .addItem('Abrir painel', 'abrirPainel')
    .addItem('Gerar relatório em PDF', 'gerarRelatorioPDF')
    .addSeparator()
    .addItem('Instalar / reparar abas', 'instalar')
    .addItem('Informações do sistema', 'informacoesSistema')
    .addToUi();
}

function abrirPainel() {
  const html = HtmlService.createHtmlOutputFromFile('Index')
    .setWidth(1250)
    .setHeight(820);
  SpreadsheetApp.getUi().showModalDialog(html, 'Controle de Estoque');
}

function informacoesSistema() {
  const resumo = resumoEstoque_();
  SpreadsheetApp.getUi().alert(
    'Controle de Estoque\n\n' +
    'Itens cadastrados: ' + resumo.totalItens + '\n' +
    'Itens críticos: ' + resumo.criticos + '\n' +
    'Itens zerados: ' + resumo.zerados + '\n' +
    'Movimentos registrados: ' + resumo.totalMovimentos
  );
}

/* ============================================================
 * INSTALAÇÃO DAS ABAS
 * ============================================================ */

function instalar() {
  const ss  = getPlanilha_();
  const def = [
    { nome: ABA_ITENS,       cab: CAB_ITENS,       larg: [90, 150, 280, 90, 120, 150, 220, 80, 140, 140] },
    { nome: ABA_MOVIMENTOS,  cab: CAB_MOVIMENTOS,  larg: [140, 90, 150, 280, 110, 100, 260, 150] },
    { nome: ABA_CATEGORIAS,  cab: CAB_CATEGORIAS,  larg: [180, 80, 80] }
  ];

  def.forEach(function (d) {
    let aba = ss.getSheetByName(d.nome);
    if (!aba) aba = ss.insertSheet(d.nome);

    const cab = aba.getRange(1, 1, 1, d.cab.length);
    cab.setValues([d.cab]);
    cab.setFontWeight('bold')
       .setBackground('#1f3864')
       .setFontColor('#ffffff')
       .setVerticalAlignment('middle');

    aba.setFrozenRows(1);
    d.larg.forEach(function (w, i) { aba.setColumnWidth(i + 1, w); });
  });

  const cat = ss.getSheetByName(ABA_CATEGORIAS);
  if (cat.getLastRow() <= 1) {
    const padrao = [
      'Ferramentas', 'Fixação', 'Elétrica', 'Hidráulica',
      'Lubrificantes', 'EPI', 'Peças', 'Consumíveis'
    ];
    cat.getRange(2, 1, padrao.length, 3).setValues(
      padrao.map(function (c, i) { return [c, i + 1, 'SIM']; })
    );
  }

  const msg = 'Abas prontas: ' + def.map(function (d) { return d.nome; }).join(', ');
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
  return msg;
}

/* ============================================================
 * CATEGORIAS
 * ============================================================ */

function listarCategorias() {
  const aba  = getAba_(ABA_CATEGORIAS);
  const ult  = aba.getLastRow();
  if (ult < 2) return [];

  return aba.getRange(2, 1, ult - 1, 3).getValues()
    .filter(function (l) {
      return String(l[0]).trim() !== '' &&
             String(l[2]).trim().toUpperCase() !== 'NÃO';
    })
    .sort(function (a, b) { return (Number(a[1]) || 0) - (Number(b[1]) || 0); })
    .map(function (l) { return String(l[0]).trim(); });
}

function salvarCategoria(nome) {
  const limpo = String(nome || '').trim();
  if (!limpo) return { ok: false, mensagem: 'Informe o nome da categoria.' };

  const aba = getAba_(ABA_CATEGORIAS);
  const ult = aba.getLastRow();

  const atual = ult > 1 ? aba.getRange(2, 1, ult - 1, 1).getValues().map(function (l) {
    return normalizar_(l[0]);
  }) : [];

  if (atual.indexOf(normalizar_(limpo)) > -1) {
    return { ok: false, mensagem: 'A categoria "' + limpo + '" já existe.' };
  }

  aba.appendRow([limpo, ult, 'SIM']);

  return { ok: true, mensagem: 'Categoria "' + limpo + '" criada.', categorias: listarCategorias() };
}

/* ============================================================
 * ITENS — CADASTRO
 * ============================================================ */

function cadastrarItem(dados) {
  dados = dados || {};

  const categoria  = String(dados.categoria  || '').trim();
  const descricao  = String(dados.descricao  || '').trim();
  const unidade    = String(dados.unidade    || '').trim() || 'UN';
  const minimo     = Number(dados.estoqueMinimo) || 0;

  if (!categoria) return { ok: false, mensagem: 'Selecione a categoria.' };
  if (!descricao) return { ok: false, mensagem: 'Informe a descrição do item.' };
  if (minimo < 0)  return { ok: false, mensagem: 'O estoque mínimo não pode ser negativo.' };

  const aba = getAba_(ABA_ITENS);
  const ult = aba.getLastRow();

  if (ult > 1) {
    const existentes = aba.getRange(2, 1, ult - 1, CAB_ITENS.length).getValues();
    const duplicado = existentes.some(function (l) {
      return normalizar_(l[1]) === normalizar_(categoria) &&
             normalizar_(l[2]) === normalizar_(descricao);
    });
    if (duplicado) {
      return { ok: false, mensagem: 'Já existe "' + descricao + '" nesta categoria.' };
    }
  }

  const id  = proximoId_();
  const agr = new Date();

  aba.appendRow([
    id, categoria, descricao, unidade, minimo,
    String(dados.localizacao || '').trim(),
    String(dados.observacao  || '').trim(),
    'SIM', agr, agr
  ]);

  return {
    ok: true,
    mensagem: 'Item ' + id + ' cadastrado.',
    item: {
      id: id, categoria: categoria, descricao: descricao,
      unidade: unidade, minimo: minimo, saldo: 0, situacao: 'ZERADO'
    }
  };
}

function editarItem(id, dados) {
  dados = dados || {};

  const aba = getAba_(ABA_ITENS);
  const linha = localizarLinhaItem_(aba, id);
  if (linha < 0) return { ok: false, mensagem: 'Item não encontrado: ' + id };

  const atual = aba.getRange(linha, 1, 1, CAB_ITENS.length).getValues()[0];

  const categoria = dados.categoria !== undefined ? String(dados.categoria).trim() : String(atual[1]).trim();
  const descricao = dados.descricao !== undefined ? String(dados.descricao).trim() : String(atual[2]).trim();
  const unidade   = dados.unidade   !== undefined ? String(dados.unidade).trim()   : String(atual[3]).trim();
  const minimo    = dados.estoqueMinimo !== undefined ? Number(dados.estoqueMinimo) || 0 : Number(atual[4]) || 0;

  if (!categoria || !descricao) {
    return { ok: false, mensagem: 'Categoria e descrição são obrigatórias.' };
  }
  if (minimo < 0) {
    return { ok: false, mensagem: 'O estoque mínimo não pode ser negativo.' };
  }

  // Impede que a edição crie a duplicata que o cadastro já bloqueia.
  const ult = aba.getLastRow();
  if (ult > 1) {
    const alvoId = normalizar_(id);
    const duplicado = aba.getRange(2, 1, ult - 1, CAB_ITENS.length).getValues().some(function (l) {
      if (normalizar_(l[0]) === alvoId) return false;
      return normalizar_(l[1]) === normalizar_(categoria) &&
             normalizar_(l[2]) === normalizar_(descricao);
    });
    if (duplicado) {
      return { ok: false, mensagem: 'Já existe "' + descricao + '" nesta categoria.' };
    }
  }

  aba.getRange(linha, 1, 1, CAB_ITENS.length).setValues([[
    atual[0], categoria, descricao, unidade || 'UN', minimo,
    dados.localizacao !== undefined ? String(dados.localizacao).trim() : atual[5],
    dados.observacao  !== undefined ? String(dados.observacao).trim()  : atual[6],
    atual[7], atual[8], new Date()
  ]]);

  return { ok: true, mensagem: 'Item ' + id + ' atualizado.' };
}

/**
 * Exclusão nunca apaga linha: marca Ativo = NAO e lança um movimento
 * de EXCLUSAO com o saldo restante. O histórico continua auditável.
 */
function excluirItem(id, motivo, responsavel) {
  const item = obterItem_(id);
  if (!item) return { ok: false, mensagem: 'Item não encontrado: ' + id };

  if (!String(motivo || '').trim()) {
    return { ok: false, mensagem: 'O motivo da exclusão é obrigatório.' };
  }

  const saldo = mapaSaldos_()[item.id] || 0;
  if (saldo > 0) {
    registrarMovimento_(item, EXCLUSAO, saldo, motivo, responsavel);
  }

  const aba   = getAba_(ABA_ITENS);
  const linha = localizarLinhaItem_(aba, item.id);
  aba.getRange(linha, 8).setValue('NAO');
  aba.getRange(linha, 10).setValue(new Date());

  return { ok: true, mensagem: 'Item ' + item.id + ' excluído. Motivo registrado no histórico.' };
}

/* ============================================================
 * MOVIMENTOS
 * ============================================================ */

function registrarEntrada(id, quantidade, motivo, responsavel) {
  const item = obterItem_(id);
  if (!item) return { ok: false, mensagem: 'Item não encontrado: ' + id };

  const qtd = Number(quantidade);
  if (!(qtd > 0)) return { ok: false, mensagem: 'A quantidade deve ser maior que zero.' };

  registrarMovimento_(item, ENTRADA, qtd, motivo, responsavel || '');

  return {
    ok: true,
    mensagem: 'Entrada de ' + qtd + ' ' + item.unidade + ' registrada em ' + item.descricao + '.',
    saldo: (mapaSaldos_()[item.id] || 0)
  };
}

function registrarConsumo(id, quantidade, motivo, responsavel) {
  const item = obterItem_(id);
  if (!item) return { ok: false, mensagem: 'Item não encontrado: ' + id };

  const qtd = Number(quantidade);
  if (!(qtd > 0)) return { ok: false, mensagem: 'A quantidade deve ser maior que zero.' };

  const saldo = mapaSaldos_()[item.id] || 0;
  if (qtd > saldo) {
    return {
      ok: false,
      mensagem: 'Saldo insuficiente em ' + item.descricao +
                '. Disponível: ' + saldo + ' ' + item.unidade + '.'
    };
  }

  registrarMovimento_(item, CONSUMO, qtd, motivo, responsavel || '');

  return {
    ok: true,
    mensagem: 'Consumo de ' + qtd + ' ' + item.unidade + ' registrado em ' + item.descricao + '.',
    saldo: saldo - qtd
  };
}

/**
 * Ajuste de inventário: registra a DIFERENÇA entre o saldo contado
 * e o saldo do sistema. Serve para a conferência física.
 */
function registrarAjuste(id, saldoContado, motivo, responsavel) {
  const item = obterItem_(id);
  if (!item) return { ok: false, mensagem: 'Item não encontrado: ' + id };

  const contado = Number(saldoContado);
  if (isNaN(contado) || contado < 0) {
    return { ok: false, mensagem: 'O saldo contado deve ser zero ou maior.' };
  }

  const saldoAtual = mapaSaldos_()[item.id] || 0;
  const diferenca  = contado - saldoAtual;

  if (diferenca === 0) {
    return { ok: true, mensagem: 'Saldo já confere com o sistema.', saldo: saldoAtual };
  }

  registrarMovimento_(item, AJUSTE, diferenca, motivo || 'Ajuste de inventário', responsavel || '');

  return {
    ok: true,
    mensagem: 'Ajuste registrado: ' + (diferenca > 0 ? '+' : '') + diferenca + ' ' +
              item.unidade + ' em ' + item.descricao + '.',
    saldo: contado
  };
}

/* ============================================================
 * LEITURA — usada pelo painel e pelo relatório
 * ============================================================ */

function obterPainel(filtroCategoria) {
  return {
    ok: true,
    categorias: listarCategorias(),
    itens: listarItens(filtroCategoria),
    resumo: resumoEstoque_()
  };
}

function listarItens(filtroCategoria, incluirInativos) {
  const aba = getAba_(ABA_ITENS);
  const ult = aba.getLastRow();
  if (ult < 2) return [];

  const linhas = aba.getRange(2, 1, ult - 1, CAB_ITENS.length).getValues();
  const saldos = mapaSaldos_();
  const filtro = filtroCategoria ? normalizar_(filtroCategoria) : null;

  const out = [];

  linhas.forEach(function (l) {
    const id = String(l[0]).trim();
    if (!id) return;

    const ativo = String(l[7]).trim().toUpperCase() !== 'NAO';
    if (!ativo && !incluirInativos) return;

    const categoria = String(l[1]).trim();
    if (filtro && normalizar_(categoria) !== filtro) return;

    const minimo = Number(l[4]) || 0;
    const saldo  = saldos[id] || 0;

    let situacao = 'OK';
    if (saldo <= 0)          situacao = 'ZERADO';
    else if (saldo <= minimo) situacao = 'CRITICO';

    out.push({
      id: id,
      categoria: categoria,
      descricao: String(l[2]).trim(),
      unidade: String(l[3]).trim(),
      minimo: minimo,
      localizacao: String(l[5]).trim(),
      observacao: String(l[6]).trim(),
      ativo: ativo,
      saldo: saldo,
      situacao: situacao
    });
  });

  out.sort(function (a, b) {
    if (a.categoria !== b.categoria) return a.categoria.localeCompare(b.categoria);
    return a.descricao.localeCompare(b.descricao);
  });

  return out;
}

function listarMovimentos(limite) {
  const aba = getAba_(ABA_MOVIMENTOS);
  const ult = aba.getLastRow();
  if (ult < 2) return [];

  const linhas = aba.getRange(2, 1, ult - 1, CAB_MOVIMENTOS.length).getValues();

  const out = linhas.map(function (l) {
    return {
      data: l[0] instanceof Date ? l[0].toISOString() : String(l[0]),
      id: String(l[1]).trim(),
      categoria: String(l[2]).trim(),
      descricao: String(l[3]).trim(),
      tipo: String(l[4]).trim(),
      quantidade: Number(l[5]) || 0,
      motivo: String(l[6]).trim(),
      responsavel: String(l[7]).trim()
    };
  }).filter(function (m) { return m.id !== ''; });

  out.reverse();
  return limite ? out.slice(0, Number(limite)) : out;
}

/* ============================================================
 * RELATÓRIO EM PDF
 * ============================================================ */

function gerarRelatorioPDF(categoria) {
  const itens  = listarItens(categoria, false);
  const resumo = resumoEstoque_();
  const fuso   = Session.getScriptTimeZone();
  const agora  = new Date();

  if (!itens.length) {
    const msg = 'Nenhum item ativo encontrado para o relatório.';
    try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
    return { ok: false, mensagem: msg };
  }

  const linhas = itens.map(function (i) {
    const cor = i.situacao === 'ZERADO' ? '#fdecea'
              : i.situacao === 'CRITICO' ? '#fff4e5'
              : '#ffffff';
    return '<tr style="background:' + cor + '">' +
      '<td>' + escapar_(i.id) + '</td>' +
      '<td>' + escapar_(i.categoria) + '</td>' +
      '<td>' + escapar_(i.descricao) + '</td>' +
      '<td style="text-align:center">' + escapar_(i.unidade) + '</td>' +
      '<td style="text-align:right">' + i.saldo + '</td>' +
      '<td style="text-align:right">' + i.minimo + '</td>' +
      '<td style="text-align:center">' + i.situacao + '</td>' +
      '</tr>';
  }).join('');

  const html =
    '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#222;padding:24px}' +
    'h1{font-size:18px;margin:0 0 4px}' +
    'h2{font-size:12px;font-weight:normal;color:#666;margin:0 0 18px}' +
    'table{width:100%;border-collapse:collapse}' +
    'th{background:#1f3864;color:#fff;padding:7px;text-align:left;font-size:10px}' +
    'td{border-bottom:1px solid #ddd;padding:6px}' +
    '.kpi{margin:0 0 18px}' +
    '.kpi span{display:inline-block;margin-right:22px}' +
    '.kpi b{font-size:14px}' +
    '</style></head><body>' +
    '<h1>Relatório de Estoque</h1>' +
    '<h2>' + (categoria ? 'Categoria: ' + escapar_(categoria) + ' — ' : '') +
    'Emitido em ' + Utilities.formatDate(agora, fuso, 'dd/MM/yyyy HH:mm') + '</h2>' +
    '<div class="kpi">' +
      '<span>Itens ativos: <b>' + resumo.totalItens + '</b></span>' +
      '<span>Críticos: <b>' + resumo.criticos + '</b></span>' +
      '<span>Zerados: <b>' + resumo.zerados + '</b></span>' +
    '</div>' +
    '<table><thead><tr>' +
      '<th>ID</th><th>Categoria</th><th>Descrição</th><th>Un.</th>' +
      '<th style="text-align:right">Saldo</th>' +
      '<th style="text-align:right">Mínimo</th>' +
      '<th style="text-align:center">Situação</th>' +
    '</tr></thead><tbody>' + linhas + '</tbody></table>' +
    '</body></html>';

  const blob = Utilities.newBlob(html, MimeType.HTML, 'relatorio.html').getAs(MimeType.PDF);

  const nome = 'Estoque ' + Utilities.formatDate(agora, fuso, 'yyyy-MM-dd HHmm') +
               (categoria ? ' - ' + categoria : '') + '.pdf';
  blob.setName(nome);

  const arquivo = getPastaRelatorios_().createFile(blob);

  try {
    SpreadsheetApp.getUi().alert(
      'Relatório gerado.\n\n' +
      'Itens: ' + itens.length + '\n' +
      'Arquivo: ' + nome + '\n\n' +
      'Abrir: ' + arquivo.getUrl()
    );
  } catch (e) {}

  return { ok: true, nome: nome, url: arquivo.getUrl(), total: itens.length };
}

/* ============================================================
 * WEB APP
 * ============================================================ */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Controle de Estoque')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ============================================================
 * INTERNOS
 * ============================================================ */

function getPlanilha_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SPREADSHEET_ID');

  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* segue para o fallback */ }
  }

  const ativa = SpreadsheetApp.getActiveSpreadsheet();
  if (ativa) {
    props.setProperty('SPREADSHEET_ID', ativa.getId());
    return ativa;
  }

  throw new Error(
    'Planilha não encontrada. Abra o script pela planilha ou execute instalar() uma vez pelo editor.'
  );
}

function getAba_(nome) {
  const aba = getPlanilha_().getSheetByName(nome);
  if (!aba) {
    throw new Error('A aba "' + nome + '" não existe. Use o menu Estoque > Instalar / reparar abas.');
  }
  return aba;
}

function proximoId_() {
  const aba = getAba_(ABA_ITENS);
  const ult = aba.getLastRow();
  let maior = 0;

  if (ult > 1) {
    aba.getRange(2, 1, ult - 1, 1).getValues().forEach(function (l) {
      const m = String(l[0]).match(/(\d+)\s*$/);
      if (m) maior = Math.max(maior, parseInt(m[1], 10));
    });
  }

  return 'ITM-' + String(maior + 1).padStart(4, '0');
}

function localizarLinhaItem_(aba, id) {
  const ult = aba.getLastRow();
  if (ult < 2) return -1;

  const alvo = normalizar_(id);
  const ids = aba.getRange(2, 1, ult - 1, 1).getValues();

  for (let i = 0; i < ids.length; i++) {
    if (normalizar_(ids[i][0]) === alvo) return i + 2;
  }

  return -1;
}

function obterItem_(id) {
  const aba = getAba_(ABA_ITENS);
  const linha = localizarLinhaItem_(aba, id);
  if (linha < 0) return null;

  const l = aba.getRange(linha, 1, 1, CAB_ITENS.length).getValues()[0];

  return {
    id: String(l[0]).trim(),
    categoria: String(l[1]).trim(),
    descricao: String(l[2]).trim(),
    unidade: String(l[3]).trim() || 'UN',
    minimo: Number(l[4]) || 0,
    ativo: String(l[7]).trim().toUpperCase() !== 'NAO'
  };
}

/**
 * Soma o histórico. ENTRADA e AJUSTE positivo somam;
 * CONSUMO e EXCLUSAO subtraem; AJUSTE negativo subtrai.
 */
function mapaSaldos_() {
  const aba = getAba_(ABA_MOVIMENTOS);
  const ult = aba.getLastRow();
  const saldos = {};
  if (ult < 2) return saldos;

  aba.getRange(2, 1, ult - 1, CAB_MOVIMENTOS.length).getValues().forEach(function (l) {
    const id = String(l[1]).trim();
    if (!id) return;

    const tipo = String(l[4]).trim().toUpperCase();
    const qtd  = Number(l[5]) || 0;

    if (!(id in saldos)) saldos[id] = 0;

    if (tipo === ENTRADA)       saldos[id] += qtd;
    else if (tipo === CONSUMO)  saldos[id] -= qtd;
    else if (tipo === EXCLUSAO) saldos[id] -= qtd;
    else if (tipo === AJUSTE)   saldos[id] += qtd;
  });

  return saldos;
}

function registrarMovimento_(item, tipo, quantidade, motivo, responsavel) {
  getAba_(ABA_MOVIMENTOS).appendRow([
    new Date(),
    item.id,
    item.categoria,
    item.descricao,
    tipo,
    Number(quantidade) || 0,
    String(motivo || '').trim(),
    String(responsavel || '').trim()
  ]);
}

function resumoEstoque_() {
  const itens = listarItens(null, false);
  const mov   = getAba_(ABA_MOVIMENTOS);

  return {
    totalItens: itens.length,
    criticos: itens.filter(function (i) { return i.situacao === 'CRITICO'; }).length,
    zerados: itens.filter(function (i) { return i.situacao === 'ZERADO'; }).length,
    totalMovimentos: Math.max(mov.getLastRow() - 1, 0)
  };
}

function getPastaRelatorios_() {
  const pastas = DriveApp.getFoldersByName(PASTA_RELATORIOS);
  return pastas.hasNext() ? pastas.next() : DriveApp.createFolder(PASTA_RELATORIOS);
}

function normalizar_(valor) {
  return String(valor == null ? '' : valor).trim().toLowerCase();
}

function escapar_(texto) {
  return String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function verificarInstalacao() {
  const ss = getPlanilha_();
  Logger.log('Planilha: ' + ss.getName());
  Logger.log('Abas: ' + ss.getSheets().map(function (a) { return a.getName(); }).join(', '));

  [ABA_ITENS, ABA_MOVIMENTOS, ABA_CATEGORIAS].forEach(function (nome) {
    const aba = ss.getSheetByName(nome);
    if (!aba) { Logger.log(nome + ': NAO EXISTE'); return; }
    Logger.log(
      nome + ': ' + Math.max(aba.getLastRow() - 1, 0) + ' linha(s) | ' +
      aba.getRange(1, 1, 1, aba.getLastColumn()).getValues()[0].join(' | ')
    );
  });
}