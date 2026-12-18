'use strict';

/*************************************************************
 * MIGRACAO V3 — USO / APLICACAO
 * Arquivo: src/main/db/migracoes-v3.js
 *
 * descricao passa a ser o CODIGO do item (PEL2002, 100A).
 * uso guarda a aplicacao (UNO, PALIO, SIENA...).
 *
 * Idempotente: confere a coluna antes de criar.
 *************************************************************/

const COLUNAS = [
  { tabela: 'itens', coluna: 'uso', tipo: 'TEXT' }
];

function existeColuna(db, tabela, coluna) {
  let linhas = [];

  try {
    linhas = db.prepare('PRAGMA table_info(' + tabela + ')').all();
  } catch (erro) {
    return false;
  }

  return linhas.some(function (linha) {
    return String(linha.name).toLowerCase() === coluna.toLowerCase();
  });
}

function aplicarV3(db) {
  const aplicadas = [];

  db.exec('BEGIN IMMEDIATE');

  try {
    for (const c of COLUNAS) {
      if (existeColuna(db, c.tabela, c.coluna)) continue;
      db.exec('ALTER TABLE ' + c.tabela + ' ADD COLUMN ' + c.coluna + ' ' + c.tipo);
      aplicadas.push(c.tabela + '.' + c.coluna);
    }

    db.exec('COMMIT');
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch (ignorado) {}
    throw erro;
  }

  return aplicadas;
}

module.exports = { aplicarV3 };
