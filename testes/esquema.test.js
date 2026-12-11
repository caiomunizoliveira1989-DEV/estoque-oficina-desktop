'use strict';

/*************************************************************
 * TESTES DO ESQUEMA — CONTROLE DE ESTOQUE
 * Arquivo: testes/esquema.test.js
 *************************************************************/

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  VERSAO_ATUAL,
  abrirBanco,
  aplicarMigracoes,
  lerVersao
} = require('../src/main/db/esquema');

const CAT = "INSERT INTO categorias (nome, criado_em) VALUES (?, '2026-12-08T10:00:00.000Z')";

function bancoPronto() {
  const db = abrirBanco(':memory:');
  aplicarMigracoes(db);
  return db;
}

function criarCategoria(db, nome) {
  db.prepare(CAT).run(nome);
}

function criarItem(db, extra = {}) {
  const item = {
    id: 'ITM-0001',
    categoria: 'Ferramentas',
    descricao: 'Alicate',
    unidade: 'UN',
    estoque_minimo: 2,
    ativo: 1,
    criado_em: '2026-12-08T10:00:00.000Z',
    ...extra
  };

  db.prepare(`
    INSERT INTO itens (id, categoria, descricao, unidade, estoque_minimo, ativo, criado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.id, item.categoria, item.descricao, item.unidade,
    item.estoque_minimo, item.ativo, item.criado_em
  );

  return item;
}

test('banco novo nasce na versão zero e sobe para a atual', () => {
  const db = abrirBanco(':memory:');

  assert.equal(lerVersao(db), 0);
  assert.equal(aplicarMigracoes(db).para, VERSAO_ATUAL);
  assert.equal(lerVersao(db), VERSAO_ATUAL);
});

test('rodar as migrações duas vezes não faz nada na segunda', () => {
  const db = bancoPronto();
  const r = aplicarMigracoes(db);

  assert.deepEqual(r.aplicadas, []);
  assert.equal(lerVersao(db), VERSAO_ATUAL);
});

test('as tabelas e a view existem', () => {
  const db = bancoPronto();
  const nomes = db
    .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')")
    .all()
    .map(l => l.name);

  assert.ok(nomes.includes('categorias'));
  assert.ok(nomes.includes('itens'));
  assert.ok(nomes.includes('movimentos'));
  assert.ok(nomes.includes('vw_saldos'));
});

test('item sem categoria cadastrada é recusado', () => {
  const db = bancoPronto();

  assert.throws(
    () => criarItem(db),
    /FOREIGN KEY constraint failed/
  );
});

test('duplicidade entre itens ativos é bloqueada, ignorando maiúsculas', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');
  criarItem(db);

  assert.throws(
    () => criarItem(db, { id: 'ITM-0002', categoria: 'FERRAMENTAS', descricao: '  ALICATE ' }),
    /UNIQUE constraint failed/
  );
});

test('item inativo libera o nome para novo cadastro', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');

  criarItem(db, { ativo: 0 });

  assert.doesNotThrow(() => criarItem(db, { id: 'ITM-0002' }));
});

test('estoque mínimo negativo é recusado', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');

  assert.throws(
    () => criarItem(db, { estoque_minimo: -1 }),
    /CHECK constraint failed/
  );
});

test('tipo de movimento inválido é recusado', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');
  criarItem(db);

  assert.throws(
    () => db.prepare(`
      INSERT INTO movimentos (id_item, tipo, quantidade, categoria, descricao, data)
      VALUES ('ITM-0001', 'DEVOLUCAO', 5, 'Ferramentas', 'Alicate', '2026-12-08T10:00:00.000Z')
    `).run(),
    /CHECK constraint failed/
  );
});

test('a view de saldo soma entrada e subtrai consumo e exclusão', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');
  criarItem(db);

  const lancar = db.prepare(`
    INSERT INTO movimentos (id_item, tipo, quantidade, categoria, descricao, data)
    VALUES ('ITM-0001', ?, ?, 'Ferramentas', 'Alicate', '2026-12-08T10:00:00.000Z')
  `);

  lancar.run('ENTRADA', 10);
  lancar.run('CONSUMO', 3);
  lancar.run('AJUSTE', -1);

  const { saldo } = db.prepare('SELECT saldo FROM vw_saldos WHERE id_item = ?').get('ITM-0001');

  assert.equal(saldo, 6);
});

test('item sem movimento aparece na view com saldo zero', () => {
  const db = bancoPronto();
  criarCategoria(db, 'Ferramentas');
  criarItem(db);

  const { saldo } = db.prepare('SELECT saldo FROM vw_saldos WHERE id_item = ?').get('ITM-0001');

  assert.equal(saldo, 0);
});
