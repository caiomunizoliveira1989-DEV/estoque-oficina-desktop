'use strict';

/*************************************************************
 * TESTES DO DOMÍNIO — CONTROLE DE ESTOQUE
 * Arquivo: testes/dominio.test.js
 * Rode com: npm test
 *************************************************************/

const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../src/dominio/estoque');

/* ---------- Apoio ---------- */

const DATA_FIXA = '2026-12-08T10:00:00.000Z';

const ITEM_BASE = {
  id: 'ITM-0001',
  categoria: 'Ferramentas',
  descricao: 'Chave de fenda 3/8',
  unidade: 'UN',
  estoqueMinimo: 2,
  ativo: true
};

/** Item de teste com sobrescritas pontuais. */
function item(extra) {
  return Object.assign({}, ITEM_BASE, extra || {});
}

/* ============================================================
 * SALDO
 * ============================================================ */

test('saldo é a soma do histórico, nunca um campo armazenado', () => {
  const movs = [
    { idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: 10 },
    { idItem: 'ITM-0001', tipo: 'CONSUMO', quantidade: 3 }
  ];

  assert.equal(d.calcularSaldo(movs, 'ITM-0001'), 7);
  assert.equal(d.calcularSaldos(movs)['ITM-0001'], 7);
});

test('cada tipo desloca o saldo do jeito certo', () => {
  assert.equal(d.efeitoNoSaldo('ENTRADA', 5), 5);
  assert.equal(d.efeitoNoSaldo('CONSUMO', 5), -5);
  assert.equal(d.efeitoNoSaldo('EXCLUSAO', 5), -5);
  assert.equal(d.efeitoNoSaldo('AJUSTE', 5), 5);
  assert.equal(d.efeitoNoSaldo('AJUSTE', -2), -2);
});

test('tipo desconhecido não desloca o saldo', () => {
  assert.equal(d.efeitoNoSaldo('TIPO_INVENTADO', 99), 0);
});

test('movimento sem idItem é ignorado no cálculo', () => {
  const movs = [
    { idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: 4 },
    { tipo: 'ENTRADA', quantidade: 100 },
    { idItem: '', tipo: 'ENTRADA', quantidade: 100 }
  ];

  assert.equal(d.calcularSaldos(movs)['ITM-0001'], 4);
});

test('soma de frações não arrasta lixo de ponto flutuante', () => {
  const movs = [
    { idItem: 'ITM-9', tipo: 'ENTRADA', quantidade: 0.1 },
    { idItem: 'ITM-9', tipo: 'ENTRADA', quantidade: 0.2 }
  ];

  assert.equal(d.calcularSaldo(movs, 'ITM-9'), 0.3);
});

test('saldo de item sem movimento é zero', () => {
  assert.equal(d.calcularSaldo([], 'ITM-0001'), 0);
});

/* ============================================================
 * SITUAÇÃO
 * ============================================================ */

test('situação respeita mínimo, limite e zero', () => {
  assert.equal(d.classificarSituacao(10, 2), 'OK');
  assert.equal(d.classificarSituacao(3, 2), 'OK');
  assert.equal(d.classificarSituacao(2, 2), 'CRITICO'); // limite já é crítico
  assert.equal(d.classificarSituacao(1, 2), 'CRITICO');
  assert.equal(d.classificarSituacao(0, 2), 'ZERADO');
  assert.equal(d.classificarSituacao(-3, 2), 'ZERADO'); // defensivo
});

/* ============================================================
 * ENTRADA
 * ============================================================ */

test('entrada gera movimento e saldo final', () => {
  const r = d.planejarEntrada(item(), 5, 3, 'Compra', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.ok, true);
  assert.equal(r.saldoFinal, 8);
  assert.equal(r.movimento.tipo, 'ENTRADA');
  assert.equal(r.movimento.quantidade, 3);
  assert.equal(r.movimento.data, DATA_FIXA);
});

test('entrada recusa quantidade zero ou negativa', () => {
  assert.equal(d.planejarEntrada(item(), 5, 0).ok, false);
  assert.equal(d.planejarEntrada(item(), 5, -1).ok, false);
});

/* ============================================================
 * CONSUMO
 * ============================================================ */

test('consumo dentro do saldo reduz o saldo', () => {
  const r = d.planejarConsumo(item(), 5, 2, 'Uso na OS', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.ok, true);
  assert.equal(r.saldoFinal, 3);
  assert.equal(r.movimento.tipo, 'CONSUMO');
});

test('consumo maior que o saldo é recusado sem gerar movimento', () => {
  const r = d.planejarConsumo(item(), 5, 8, 'Uso na OS', 'Caio');

  assert.equal(r.ok, false);
  assert.match(r.mensagem, /Saldo insuficiente/);
  assert.equal(r.movimento, undefined);
});

test('consumo do saldo exato é permitido e zera o item', () => {
  const r = d.planejarConsumo(item(), 5, 5, 'Uso na OS', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.ok, true);
  assert.equal(r.saldoFinal, 0);
});

/* ============================================================
 * ITEM INATIVO
 * ============================================================ */

test('item inativo não recebe nenhum tipo de movimento', () => {
  const inativo = item({ ativo: false });

  assert.equal(d.planejarEntrada(inativo, 0, 1).ok, false);
  assert.equal(d.planejarConsumo(inativo, 10, 1).ok, false);
  assert.equal(d.planejarAjuste(inativo, 10, 8).ok, false);
});

/* ============================================================
 * AJUSTE DE INVENTÁRIO
 * ============================================================ */

test('ajuste registra apenas a diferença entre contado e sistema', () => {
  const r = d.planejarAjuste(item(), 10, 7, null, 'Caio', { agora: DATA_FIXA });

  assert.equal(r.ok, true);
  assert.equal(r.movimento.tipo, 'AJUSTE');
  assert.equal(r.movimento.quantidade, -3);
  assert.equal(r.saldoFinal, 7);
});

test('ajuste sem diferença não gera movimento', () => {
  const r = d.planejarAjuste(item(), 10, 10, null, 'Caio');

  assert.equal(r.ok, true);
  assert.equal(r.movimento, null);
  assert.equal(r.saldoFinal, 10);
});

test('ajuste para cima gera movimento positivo', () => {
  const r = d.planejarAjuste(item(), 4, 9, null, 'Caio', { agora: DATA_FIXA });

  assert.equal(r.movimento.quantidade, 5);
  assert.equal(r.saldoFinal, 9);
});

test('ajuste usa o motivo padrão quando nenhum é informado', () => {
  const r = d.planejarAjuste(item(), 10, 7, null, 'Caio', { agora: DATA_FIXA });

  assert.equal(r.movimento.motivo, 'Ajuste de inventário');
});

test('ajuste recusa saldo contado negativo', () => {
  assert.equal(d.planejarAjuste(item(), 10, -1).ok, false);
});

/* ============================================================
 * EXCLUSÃO
 * ============================================================ */

test('exclusão é lógica e sempre deixa rastro no histórico', () => {
  const r = d.planejarExclusao(item(), 0, 'Item descontinuado', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.ok, true);
  assert.equal(r.item.ativo, false);
  assert.equal(r.movimentos.length, 1);
  assert.equal(r.movimentos[0].tipo, 'EXCLUSAO');
  assert.equal(r.movimentos[0].quantidade, 0); // saldo zero, mas o rastro fica
  assert.equal(r.movimentos[0].motivo, 'Item descontinuado');
});

test('exclusão de item com saldo lança a baixa total', () => {
  const r = d.planejarExclusao(item(), 7, 'Item descontinuado', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.movimentos[0].quantidade, 7);
});

test('exclusão sem motivo é recusada', () => {
  assert.equal(d.planejarExclusao(item(), 5, '', 'Caio').ok, false);
  assert.equal(d.planejarExclusao(item(), 5, '   ', 'Caio').ok, false);
});

test('item já inativo não pode ser excluído de novo', () => {
  assert.equal(d.planejarExclusao(item({ ativo: false }), 0, 'x', 'Caio').ok, false);
});

/* ============================================================
 * CADASTRO E VALIDAÇÃO
 * ============================================================ */

test('primeiro cadastro recebe o ID ITM-0001', () => {
  const r = d.planejarCadastro(
    { categoria: 'Ferramentas', descricao: 'Alicate' },
    [],
    { agora: DATA_FIXA }
  );

  assert.equal(r.ok, true);
  assert.equal(r.item.id, 'ITM-0001');
  assert.equal(r.item.ativo, true);
  assert.equal(r.item.unidade, 'UN');
  assert.equal(r.item.estoqueMinimo, 0);
});

test('próximo ID ignora lacunas e parte do maior número', () => {
  const itens = [{ id: 'ITM-0003' }, { id: 'ITM-0011' }, { id: 'ITM-0007' }];

  assert.equal(d.gerarProximoId(itens), 'ITM-0012');
});

test('cadastro exige categoria e descrição', () => {
  assert.equal(d.validarItem({ categoria: '', descricao: 'X' }, []).ok, false);
  assert.equal(d.validarItem({ categoria: 'Ferramentas', descricao: '' }, []).ok, false);
  assert.equal(d.validarItem({ categoria: 'Ferramentas', descricao: '   ' }, []).ok, false);
});

test('estoque mínimo recusa negativo e texto', () => {
  assert.equal(d.validarItem({ categoria: 'A', descricao: 'X', estoqueMinimo: -1 }, []).ok, false);
  assert.equal(d.validarItem({ categoria: 'A', descricao: 'X', estoqueMinimo: 'abc' }, []).ok, false);
});

test('duplicidade com item ativo é bloqueada, sem diferenciar maiúsculas', () => {
  const itens = [{ id: 'ITM-0001', categoria: 'Ferramentas', descricao: 'Alicate', ativo: true }];

  assert.equal(d.validarItem({ categoria: 'ferramentas', descricao: '  ALICATE ' }, itens).ok, false);
});

test('duplicidade com item inativo é permitida, mas avisa', () => {
  const itens = [{ id: 'ITM-0001', categoria: 'Ferramentas', descricao: 'Alicate', ativo: false }];
  const r = d.validarItem({ categoria: 'Ferramentas', descricao: 'Alicate' }, itens);

  assert.equal(r.ok, true);
  assert.match(r.aviso, /inativo/);
});

test('edição pode manter a própria descrição sem acusar duplicidade', () => {
  const itens = [{ id: 'ITM-0001', categoria: 'Ferramentas', descricao: 'Alicate', ativo: true }];
  const r = d.validarItem({ categoria: 'Ferramentas', descricao: 'Alicate' }, itens, 'ITM-0001');

  assert.equal(r.ok, true);
});

test('categoria duplicada é recusada', () => {
  assert.equal(d.validarCategoria('Ferramentas', ['Ferramentas']).ok, false);
  assert.equal(d.validarCategoria('FERRAMENTAS', ['ferramentas']).ok, false);
  assert.equal(d.validarCategoria('Elétrica', ['Ferramentas']).ok, true);
  assert.equal(d.validarCategoria('', ['Ferramentas']).ok, false);
});

/* ============================================================
 * HISTÓRICO
 * ============================================================ */

test('movimento guarda categoria e descrição do momento do lançamento', () => {
  const r = d.planejarEntrada(item(), 0, 5, 'Compra', 'Caio', { agora: DATA_FIXA });

  assert.equal(r.movimento.categoria, 'Ferramentas');
  assert.equal(r.movimento.descricao, 'Chave de fenda 3/8');
  assert.equal(r.movimento.responsavel, 'Caio');
});

test('movimentos são listados do mais recente para o mais antigo', () => {
  const movs = [
    { data: '2026-12-01T10:00:00.000Z', tipo: 'ENTRADA' },
    { data: '2026-12-08T10:00:00.000Z', tipo: 'CONSUMO' },
    { data: '2026-12-05T10:00:00.000Z', tipo: 'AJUSTE' }
  ];

  const ordenado = d.listarMovimentos(movs);

  assert.equal(ordenado[0].tipo, 'CONSUMO');
  assert.equal(ordenado[2].tipo, 'ENTRADA');
  assert.equal(d.listarMovimentos(movs, 2).length, 2);
});

/* ============================================================
 * LEITURA E RESUMO
 * ============================================================ */

test('lista esconde inativos e calcula saldo e situação', () => {
  const itens = [
    item({ id: 'ITM-0001', descricao: 'Alicate' }),
    item({ id: 'ITM-0002', descricao: 'Fita isolante', estoqueMinimo: 5 }),
    item({ id: 'ITM-0003', descricao: 'Item velho', ativo: false })
  ];

  const movs = [
    { idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: 10 },
    { idItem: 'ITM-0002', tipo: 'ENTRADA', quantidade: 3 }
  ];

  const lista = d.listarItens(itens, movs);

  assert.equal(lista.length, 2);
  assert.equal(lista.find(i => i.id === 'ITM-0001').situacao, 'OK');
  assert.equal(lista.find(i => i.id === 'ITM-0002').situacao, 'CRITICO');
});

test('filtro por categoria considera apenas o que foi pedido', () => {
  const itens = [
    item({ id: 'ITM-0001', categoria: 'Ferramentas' }),
    item({ id: 'ITM-0002', categoria: 'Elétrica' })
  ];

  assert.equal(d.listarItens(itens, [], { categoria: 'elétrica' }).length, 1);
});

test('resumo conta críticos e zerados', () => {
  const itens = [
    item({ id: 'ITM-0001', estoqueMinimo: 2 }),
    item({ id: 'ITM-0002', estoqueMinimo: 5 }),
    item({ id: 'ITM-0004', estoqueMinimo: 1 })
  ];

  const movs = [
    { idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: 10 },
    { idItem: 'ITM-0002', tipo: 'ENTRADA', quantidade: 3 }
  ];

  const r = d.resumoEstoque(itens, movs);

  assert.equal(r.totalItens, 3);
  assert.equal(r.criticos, 1);
  assert.equal(r.zerados, 1);
  assert.equal(r.totalMovimentos, 2);
});

test('busca por ID ignora maiúsculas e espaços', () => {
  const itens = [item()];

  assert.equal(d.buscarItem(itens, ' itm-0001 ').id, 'ITM-0001');
  assert.equal(d.buscarItem(itens, 'ITM-9999'), null);
});