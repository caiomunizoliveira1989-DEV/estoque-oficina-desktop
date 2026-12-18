'use strict';

/*************************************************************
 * MIGRACAO V2 — MARCA E EQUIVALENCIA
 * Arquivo: src/main/db/migracoes-v2.js
 *
 * Idempotente: confere a coluna antes de criar.
 * marca       = fabricante do item. Opcional.
 * equivalencia = codigo Tecfil equivalente.
 *************************************************************/

const COLUNAS = [
  { tabela: 'itens', coluna: 'marca', tipo: 'TEXT' },
  { tabela: 'itens', coluna: 'equivalencia', tipo: 'TEXT' },
  { tabela: 'movimentos', coluna: 'marca', tipo: 'TEXT' },
  { tabela: 'movimentos', coluna: 'equivalencia', tipo: 'TEXT' }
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

function aplicarV2(db) {
  const aplicadas = [];

  db.exec('BEGIN IMMEDIATE');

  try {
    for (const c of COLUNAS) {
      if (existeColuna(db, c.tabela, c.coluna)) continue;

      db.exec('ALTER TABLE ' + c.tabela + ' ADD COLUMN ' + c.coluna + ' ' + c.tipo);
      aplicadas.push(c.tabela + '.' + c.coluna);
    }

    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_itens_equivalencia ' +
      'ON itens (equivalencia) WHERE equivalencia IS NOT NULL'
    );

    db.exec('COMMIT');
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch (ignorado) {}
    throw erro;
  }

  return aplicadas;
}

module.exports = { aplicarV2 };
