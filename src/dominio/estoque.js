'use strict';

/*************************************************************
 * CONTROLE DE ESTOQUE — OFICINA
 * Arquivo: src/dominio/estoque.js
 *
 * Camada de domínio: regras de negócio puras.
 * NÃO conhece banco de dados, Electron, arquivo ou tela.
 * Recebe dados e devolve decisões (o que gravar), nunca grava.
 *
 * Portado de Code.gs (Google Apps Script) para uso offline.
 *************************************************************/

/* ============================================================
 * CONSTANTES
 * ============================================================ */

const TIPOS = Object.freeze({
  ENTRADA: 'ENTRADA',
  CONSUMO: 'CONSUMO',
  EXCLUSAO: 'EXCLUSAO',
  AJUSTE: 'AJUSTE'
});

const SITUACOES = Object.freeze({
  OK: 'OK',
  CRITICO: 'CRITICO',
  ZERADO: 'ZERADO'
});

const MOTIVOS = Object.freeze({
  ENTRADA: ['Compra', 'Devolução de obra', 'Transferência', 'Doação'],
  CONSUMO: ['Uso na OS', 'Manutenção', 'Perda / avaria', 'Empréstimo'],
  AJUSTE: ['Ajuste de inventário', 'Correção de contagem'],
  EXCLUSAO: ['Item descontinuado', 'Cadastro duplicado', 'Erro de cadastro']
});

const UNIDADE_PADRAO = 'UN';
const MOTIVO_AJUSTE_PADRAO = 'Ajuste de inventário';
const CASAS_DECIMAIS = 4;

/* ============================================================
 * UTILITÁRIOS PUROS
 * ============================================================ */

/** Texto limpo: null/undefined viram string vazia, sempre com trim. */
function texto(valor) {
  return String(valor == null ? '' : valor).trim();
}

/** Chave de comparação: sem espaços nas pontas, sem diferença de maiúsculas. */
function normalizar(valor) {
  return texto(valor).toLowerCase();
}

/**
 * Arredonda para evitar lixo de ponto flutuante.
 * 0.1 + 0.2 em JS dá 0.30000000000000004; aqui vira 0.3.
 */
function arredondar(valor, casas) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 0;
  const fator = Math.pow(10, casas == null ? CASAS_DECIMAIS : casas);
  return Math.round((n + Number.EPSILON) * fator) / fator;
}

/** Número no formato brasileiro, para as mensagens ao usuário. */
function formatarNumero(valor) {
  return String(arredondar(valor)).replace('.', ',');
}

/* ============================================================
 * CÁLCULO DE SALDO — o coração do sistema
 *
 * O saldo NUNCA é armazenado. Ele é sempre a soma do histórico.
 * ENTRADA e AJUSTE positivo somam; CONSUMO e EXCLUSAO subtraem;
 * AJUSTE negativo subtrai.
 * ============================================================ */

/** Quanto um movimento desloca o saldo. Tipo desconhecido não desloca nada. */
function efeitoNoSaldo(tipo, quantidade) {
  const qtd = Number(quantidade) || 0;
  switch (texto(tipo).toUpperCase()) {
    case TIPOS.ENTRADA:  return qtd;
    case TIPOS.CONSUMO:  return -qtd;
    case TIPOS.EXCLUSAO: return -qtd;
    case TIPOS.AJUSTE:   return qtd;
    default:             return 0;
  }
}

/**
 * Saldo de todos os itens em uma única passada.
 * @returns {Object} mapa idItem -> saldo
 */
function calcularSaldos(movimentos) {
  const saldos = Object.create(null);

  for (const mov of movimentos || []) {
    const id = texto(mov.idItem);
    if (!id) continue;
    if (!(id in saldos)) saldos[id] = 0;
    saldos[id] += efeitoNoSaldo(mov.tipo, mov.quantidade);
  }

  for (const id in saldos) {
    saldos[id] = arredondar(saldos[id]);
  }

  return saldos;
}

/** Saldo de um item específico. */
function calcularSaldo(movimentos, idItem) {
  const alvo = normalizar(idItem);
  let saldo = 0;
  for (const mov of movimentos || []) {
    if (normalizar(mov.idItem) !== alvo) continue;
    saldo += efeitoNoSaldo(mov.tipo, mov.quantidade);
  }
  return arredondar(saldo);
}

/**
 * Situação visual do item.
 * Sem saldo -> ZERADO. No limite ou abaixo do mínimo -> CRITICO.
 * Atenção: saldo igual ao mínimo já é crítico, como no sistema original.
 */
function classificarSituacao(saldo, estoqueMinimo) {
  const s = arredondar(saldo);
  const m = arredondar(estoqueMinimo);
  if (s <= 0) return SITUACOES.ZERADO;
  if (s <= m) return SITUACOES.CRITICO;
  return SITUACOES.OK;
}

/* ============================================================
 * VALIDAÇÃO
 * ============================================================ */

/**
 * Valida e normaliza os dados de um item.
 *
 * Regra de duplicidade: bloqueia quando já existe item ATIVO com a mesma
 * categoria e descrição. Se o conflito for com um item inativo, permite
 * o cadastro e devolve um aviso — o histórico fica separado, mas o usuário
 * é informado em vez de receber um erro sem explicação.
 *
 * @param {Object} dados           campos informados
 * @param {Array}  itens           itens já cadastrados
 * @param {string} [idIgnorado]    id a desconsiderar (usado na edição)
 */
function validarItem(dados, itens, idIgnorado) {
  dados = dados || {};

  const categoria = texto(dados.categoria);
  const descricao = texto(dados.descricao);

  if (!categoria) return { ok: false, mensagem: 'Selecione a categoria.' };
  if (!descricao) return { ok: false, mensagem: 'Informe a descrição do item.' };

  let estoqueMinimo = 0;
  const minimoBruto = dados.estoqueMinimo;
  if (minimoBruto !== undefined && minimoBruto !== null && texto(minimoBruto) !== '') {
    estoqueMinimo = Number(minimoBruto);
    if (!Number.isFinite(estoqueMinimo)) {
      return { ok: false, mensagem: 'O estoque mínimo deve ser um número.' };
    }
  }
  if (estoqueMinimo < 0) {
    return { ok: false, mensagem: 'O estoque mínimo não pode ser negativo.' };
  }

  const idAlvo = idIgnorado == null ? null : normalizar(idIgnorado);
  const catNorm = normalizar(categoria);
  const descNorm = normalizar(descricao);

  const conflitos = (itens || []).filter(function (i) {
    if (idAlvo !== null && normalizar(i.id) === idAlvo) return false;
    return normalizar(i.categoria) === catNorm && normalizar(i.descricao) === descNorm;
  });

  const conflitoAtivo = conflitos.filter(function (i) { return i.ativo !== false; })[0];
  if (conflitoAtivo) {
    return { ok: false, mensagem: 'Já existe "' + descricao + '" nesta categoria.' };
  }

  const aviso = conflitos.length
    ? 'Já existe um item inativo com esta descrição (' + conflitos[0].id +
      '). Este cadastro ficará separado no histórico.'
    : null;

  return {
    ok: true,
    aviso: aviso,
    dados: {
      categoria: categoria,
      descricao: descricao,
      unidade: texto(dados.unidade) || UNIDADE_PADRAO,
      estoqueMinimo: arredondar(estoqueMinimo),
      localizacao: texto(dados.localizacao),
      observacao: texto(dados.observacao)
    }
  };
}

/** Valida o nome de uma nova categoria contra as já existentes. */
function validarCategoria(nome, categorias) {
  const limpo = texto(nome);
  if (!limpo) return { ok: false, mensagem: 'Informe o nome da categoria.' };

  const alvo = normalizar(limpo);
  const existe = (categorias || []).some(function (c) {
    return normalizar(c) === alvo;
  });

  if (existe) {
    return { ok: false, mensagem: 'A categoria "' + limpo + '" já existe.' };
  }

  return { ok: true, categoria: limpo };
}

/** Bloqueia movimentação em item inativo, que é o estado de "excluído". */
function validarItemAtivo(item) {
  if (!item) return { ok: false, mensagem: 'Item não encontrado.' };
  if (item.ativo === false) {
    return { ok: false, mensagem: 'Item inativo não recebe movimentos.' };
  }
  return { ok: true };
}

/* ============================================================
 * IDENTIFICADOR
 * ============================================================ */

/**
 * Próximo ID no formato ITM-0001, a partir do maior número existente.
 * Mantém o padrão do sistema original.
 */
function gerarProximoId(itens) {
  let maior = 0;

  for (const item of itens || []) {
    const achado = String(item && item.id ? item.id : '').match(/(\d+)\s*$/);
    if (achado) maior = Math.max(maior, parseInt(achado[1], 10));
  }

  return 'ITM-' + String(maior + 1).padStart(4, '0');
}

/* ============================================================
 * CONSTRUÇÃO DE MOVIMENTO
 *
 * Categoria e descrição são copiadas para dentro do movimento.
 * Isso é proposital: se o item for renomeado ou excluído depois,
 * o histórico continua mostrando como ele se chamava na época.
 * ============================================================ */

function montarMovimento(item, tipo, quantidade, motivo, responsavel, data) {
  return {
    data: data,
    idItem: item.id,
    categoria: item.categoria,
    descricao: item.descricao,
    tipo: tipo,
    quantidade: arredondar(quantidade),
    motivo: texto(motivo),
    responsavel: texto(responsavel)
  };
}

function agoraOuPadrao(opcoes) {
  return (opcoes && opcoes.agora) || new Date().toISOString();
}

/* ============================================================
 * AÇÕES — cada uma devolve um PLANO, não grava nada
 * ============================================================ */

/**
 * Cadastro de item novo.
 * @returns {Object} { ok, mensagem, item, aviso }
 */
function planejarCadastro(dados, itens, opcoes) {
  opcoes = opcoes || {};

  const validacao = validarItem(dados, itens, null);
  if (!validacao.ok) return validacao;

  const id = opcoes.id || gerarProximoId(itens);
  const agora = agoraOuPadrao(opcoes);

  return {
    ok: true,
    mensagem: 'Item ' + id + ' cadastrado.',
    aviso: validacao.aviso,
    item: Object.assign({}, validacao.dados, {
      id: id,
      ativo: true,
      criadoEm: agora,
      atualizadoEm: agora
    })
  };
}

/**
 * Edição de item existente. Campos não informados são preservados.
 * O saldo não muda aqui: só movimentos alteram saldo.
 */
function planejarEdicao(itemAtual, dados, itens, opcoes) {
  opcoes = opcoes || {};

  if (!itemAtual) return { ok: false, mensagem: 'Item não encontrado.' };
  dados = dados || {};

  const mesclado = {
    categoria: dados.categoria !== undefined ? dados.categoria : itemAtual.categoria,
    descricao: dados.descricao !== undefined ? dados.descricao : itemAtual.descricao,
    unidade: dados.unidade !== undefined ? dados.unidade : itemAtual.unidade,
    estoqueMinimo: dados.estoqueMinimo !== undefined ? dados.estoqueMinimo : itemAtual.estoqueMinimo,
    localizacao: dados.localizacao !== undefined ? dados.localizacao : itemAtual.localizacao,
    observacao: dados.observacao !== undefined ? dados.observacao : itemAtual.observacao
  };

  const validacao = validarItem(mesclado, itens, itemAtual.id);
  if (!validacao.ok) return validacao;

  return {
    ok: true,
    mensagem: 'Item ' + itemAtual.id + ' atualizado.',
    aviso: validacao.aviso,
    item: Object.assign({}, itemAtual, validacao.dados, {
      atualizadoEm: agoraOuPadrao(opcoes)
    })
  };
}

/** Entrada de estoque. Quantidade sempre positiva. */
function planejarEntrada(item, saldoAtual, quantidade, motivo, responsavel, opcoes) {
  const check = validarItemAtivo(item);
  if (!check.ok) return check;

  const qtd = Number(quantidade);
  if (!(qtd > 0)) return { ok: false, mensagem: 'A quantidade deve ser maior que zero.' };

  const saldo = arredondar(saldoAtual);

  return {
    ok: true,
    mensagem: 'Entrada de ' + formatarNumero(qtd) + ' ' + item.unidade +
              ' registrada em ' + item.descricao + '.',
    movimento: montarMovimento(item, TIPOS.ENTRADA, qtd, motivo, responsavel, agoraOuPadrao(opcoes)),
    saldoFinal: arredondar(saldo + qtd)
  };
}

/** Consumo. Nunca deixa o saldo negativo. */
function planejarConsumo(item, saldoAtual, quantidade, motivo, responsavel, opcoes) {
  const check = validarItemAtivo(item);
  if (!check.ok) return check;

  const qtd = Number(quantidade);
  if (!(qtd > 0)) return { ok: false, mensagem: 'A quantidade deve ser maior que zero.' };

  const saldo = arredondar(saldoAtual);
  if (qtd > saldo) {
    return {
      ok: false,
      mensagem: 'Saldo insuficiente em ' + item.descricao + '. Disponível: ' +
                formatarNumero(saldo) + ' ' + item.unidade + '.'
    };
  }

  return {
    ok: true,
    mensagem: 'Consumo de ' + formatarNumero(qtd) + ' ' + item.unidade +
              ' registrado em ' + item.descricao + '.',
    movimento: montarMovimento(item, TIPOS.CONSUMO, qtd, motivo, responsavel, agoraOuPadrao(opcoes)),
    saldoFinal: arredondar(saldo - qtd)
  };
}

/**
 * Ajuste de inventário: registra apenas a DIFERENÇA entre o contado
 * e o saldo do sistema. Se já confere, não grava nada.
 */
function planejarAjuste(item, saldoAtual, saldoContado, motivo, responsavel, opcoes) {
  const check = validarItemAtivo(item);
  if (!check.ok) return check;

  const contado = Number(saldoContado);
  if (Number.isNaN(contado) || contado < 0) {
    return { ok: false, mensagem: 'O saldo contado deve ser zero ou maior.' };
  }

  const saldo = arredondar(saldoAtual);
  const diferenca = arredondar(contado - saldo);

  if (diferenca === 0) {
    return { ok: true, mensagem: 'Saldo já confere com o sistema.', movimento: null, saldoFinal: saldo };
  }

  return {
    ok: true,
    mensagem: 'Ajuste registrado: ' + (diferenca > 0 ? '+' : '') + formatarNumero(diferenca) +
              ' ' + item.unidade + ' em ' + item.descricao + '.',
    movimento: montarMovimento(
      item,
      TIPOS.AJUSTE,
      diferenca,
      motivo || MOTIVO_AJUSTE_PADRAO,
      responsavel,
      agoraOuPadrao(opcoes)
    ),
    saldoFinal: arredondar(contado)
  };
}

/**
 * Exclusão lógica: o item nunca é apagado, vira inativo.
 * Sempre lança um movimento de EXCLUSAO — inclusive com quantidade 0,
 * quando o saldo já era zero. Isso preserva motivo e responsável no
 * histórico, que era uma lacuna do sistema original.
 */
function planejarExclusao(item, saldoAtual, motivo, responsavel, opcoes) {
  if (!item) return { ok: false, mensagem: 'Item não encontrado.' };
  if (item.ativo === false) return { ok: false, mensagem: 'Este item já está inativo.' };

  const motivoLimpo = texto(motivo);
  if (!motivoLimpo) return { ok: false, mensagem: 'O motivo da exclusão é obrigatório.' };

  const saldo = arredondar(saldoAtual);
  const data = agoraOuPadrao(opcoes);

  return {
    ok: true,
    mensagem: 'Item ' + item.id + ' excluído. Motivo registrado no histórico.',
    movimentos: [montarMovimento(item, TIPOS.EXCLUSAO, saldo, motivoLimpo, responsavel, data)],
    item: Object.assign({}, item, { ativo: false, atualizadoEm: data })
  };
}

/* ============================================================
 * LEITURA
 * ============================================================ */

/**
 * Lista itens com saldo e situação calculados.
 * Itens inativos ficam fora por padrão.
 */
function listarItens(itens, movimentos, opcoes) {
  opcoes = opcoes || {};

  const saldos = calcularSaldos(movimentos);
  const filtroCategoria = opcoes.categoria ? normalizar(opcoes.categoria) : null;
  const incluirInativos = opcoes.incluirInativos === true;

  const lista = [];

  for (const item of itens || []) {
    if (!item) continue;
    if (item.ativo === false && !incluirInativos) continue;
    if (filtroCategoria && normalizar(item.categoria) !== filtroCategoria) continue;

    const saldo = saldos[item.id] || 0;

    lista.push(Object.assign({}, item, {
      saldo: saldo,
      situacao: classificarSituacao(saldo, item.estoqueMinimo)
    }));
  }

  lista.sort(function (a, b) {
    const porCategoria = texto(a.categoria).localeCompare(texto(b.categoria), 'pt-BR');
    if (porCategoria !== 0) return porCategoria;
    return texto(a.descricao).localeCompare(texto(b.descricao), 'pt-BR');
  });

  return lista;
}

/** Movimentos, do mais recente para o mais antigo. */
function listarMovimentos(movimentos, limite) {
  const lista = (movimentos || []).slice().sort(function (a, b) {
    return texto(b.data).localeCompare(texto(a.data));
  });

  return limite ? lista.slice(0, Number(limite)) : lista;
}

/** Busca por ID, sem diferenciar maiúsculas ou espaços. */
function buscarItem(itens, id) {
  const alvo = normalizar(id);
  return (itens || []).filter(function (i) {
    return normalizar(i && i.id) === alvo;
  })[0] || null;
}

/** Números do topo da tela. */
function resumoEstoque(itens, movimentos) {
  const ativos = listarItens(itens, movimentos, { incluirInativos: false });

  return {
    totalItens: ativos.length,
    criticos: ativos.filter(function (i) { return i.situacao === SITUACOES.CRITICO; }).length,
    zerados: ativos.filter(function (i) { return i.situacao === SITUACOES.ZERADO; }).length,
    totalMovimentos: (movimentos || []).length
  };
}

/* ============================================================
 * EXPORTAÇÃO
 * ============================================================ */

module.exports = {
  // constantes
  TIPOS: TIPOS,
  SITUACOES: SITUACOES,
  MOTIVOS: MOTIVOS,
  UNIDADE_PADRAO: UNIDADE_PADRAO,

  // utilitários
  texto: texto,
  normalizar: normalizar,
  arredondar: arredondar,
  formatarNumero: formatarNumero,
  gerarProximoId: gerarProximoId,

  // validação
  validarItem: validarItem,
  validarCategoria: validarCategoria,
  validarItemAtivo: validarItemAtivo,

  // cálculo
  efeitoNoSaldo: efeitoNoSaldo,
  calcularSaldos: calcularSaldos,
  calcularSaldo: calcularSaldo,
  classificarSituacao: classificarSituacao,

  // leitura
  listarItens: listarItens,
  listarMovimentos: listarMovimentos,
  buscarItem: buscarItem,
  resumoEstoque: resumoEstoque,

  // ações
  planejarCadastro: planejarCadastro,
  planejarEdicao: planejarEdicao,
  planejarEntrada: planejarEntrada,
  planejarConsumo: planejarConsumo,
  planejarAjuste: planejarAjuste,
  planejarExclusao: planejarExclusao
};