'use strict';

/*************************************************************
 * ESQUEMA DO BANCO — CONTROLE DE ESTOQUE
 * Arquivo: src/main/db/esquema.js
 * Driver : node:sqlite (embutido no Electron 45 / Node 24)
 *************************************************************/

const VERSAO_ATUAL = 1;

/* Cada item do array sobe a versão em 1. Nunca edite uma migração
   já publicada: crie a próxima. */
const MIGRACOES = [
  {
    versao: 1,
    nome: 'estrutura inicial',
    sql: `
      CREATE TABLE categorias (
        nome      TEXT PRIMARY KEY COLLATE NOCASE,
        criado_em TEXT NOT NULL
      ) STRICT;

      CREATE TABLE itens (
        id             TEXT PRIMARY KEY,
        categoria      TEXT NOT NULL REFERENCES categorias(nome) ON UPDATE CASCADE,
        descricao      TEXT NOT NULL,
        unidade        TEXT NOT NULL DEFAULT 'UN',
        estoque_minimo REAL NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
        ativo          INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
        criado_em      TEXT NOT NULL,
        atualizado_em  TEXT
      ) STRICT;

      CREATE UNIQUE INDEX ux_itens_duplicado_ativo
        ON itens (LOWER(TRIM(categoria)), LOWER(TRIM(descricao)))
        WHERE ativo = 1;

      CREATE INDEX ix_itens_categoria ON itens (categoria);

      CREATE TABLE movimentos (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        id_item     TEXT NOT NULL REFERENCES itens(id) ON UPDATE CASCADE,
        tipo        TEXT NOT NULL CHECK (tipo IN ('ENTRADA','CONSUMO','AJUSTE','EXCLUSAO')),
        quantidade  REAL NOT NULL,
        motivo      TEXT,
        responsavel TEXT,
        categoria   TEXT NOT NULL,
        descricao   TEXT NOT NULL,
        data        TEXT NOT NULL
      ) STRICT;

      CREATE INDEX ix_movimentos_item_data ON movimentos (id_item, data DESC);
      CREATE INDEX ix_movimentos_data      ON movimentos (data DESC);

      CREATE VIEW vw_saldos AS
      SELECT
        i.id AS id_item,
        COALESCE(SUM(
          CASE m.tipo
            WHEN 'CONSUMO'  THEN -m.quantidade
            WHEN 'EXCLUSAO' THEN -m.quantidade
            ELSE m.quantidade
          END
        ), 0) AS saldo
      FROM itens i
      LEFT JOIN movimentos m ON m.id_item = i.id
      GROUP BY i.id;
    `
  }
];

function configurar(db, { memoria = false } = {}) {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  if (!memoria) {
    db.prepare('PRAGMA journal_mode = WAL').get();
    db.prepare('PRAGMA synchronous = NORMAL').get();
  }

  return db;
}

function abrirBanco(caminho, opcoes = {}) {
  const { DatabaseSync } = require('node:sqlite');

  const db = new DatabaseSync(caminho);
  configurar(db, { memoria: caminho === ':memory:', ...opcoes });

  return db;
}

function lerVersao(db) {
  return db.prepare('PRAGMA user_version').get().user_version;
}

function aplicarMigracoes(db) {
  const de = lerVersao(db);

  if (de > VERSAO_ATUAL) {
    throw new Error(
      `Banco na versão ${de}, mas este programa conhece só até ${VERSAO_ATUAL}. Atualize o aplicativo.`
    );
  }

  const pendentes = MIGRACOES.filter(m => m.versao > de);

  if (pendentes.length === 0) {
    return { de, para: de, aplicadas: [] };
  }

  db.exec('BEGIN');
  try {
    for (const m of pendentes) {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${Number(m.versao)}`);
    }
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }

  return { de, para: lerVersao(db), aplicadas: pendentes.map(m => m.versao) };
}

module.exports = {
  VERSAO_ATUAL,
  MIGRACOES,
  abrirBanco,
  configurar,
  aplicarMigracoes,
  lerVersao
};
