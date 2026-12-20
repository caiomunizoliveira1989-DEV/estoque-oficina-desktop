'use strict';

/*************************************************************
 * MIGRACAO V4 — AUDITORIA
 * Arquivo: src/main/db/migracoes-v4.js
 *
 * Cria a tabela auditoria e os gatilhos que registram toda
 * alteracao. Na primeira execucao importa o historico de
 * movimentos que ja existe.
 *
 * Idempotente: se a tabela existe, nao recria nada.
 *************************************************************/

function tabelaExiste(db, nome) {
  const linha = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(nome);

  return !!linha;
}

const TABELA = `
  CREATE TABLE IF NOT EXISTS auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL,
    categoria TEXT,
    descricao TEXT,
    marca TEXT,
    equivalencia TEXT,
    uso TEXT,
    tipo TEXT NOT NULL,
    quantidade REAL,
    motivo TEXT,
    responsavel TEXT,
    detalhe TEXT
  )
`;

const INDICES = [
  'CREATE INDEX IF NOT EXISTS idx_auditoria_data ON auditoria (data)',
  'CREATE INDEX IF NOT EXISTS idx_auditoria_tipo ON auditoria (tipo)'
];

const TRIGGERS = [
  /* toda movimentacao vira registro de auditoria */
  `
  CREATE TRIGGER IF NOT EXISTS trg_aud_movimento
  AFTER INSERT ON movimentos
  BEGIN
    INSERT INTO auditoria
      (data, categoria, descricao, marca, equivalencia, uso,
       tipo, quantidade, motivo, responsavel, detalhe)
    VALUES (
      NEW.data, NEW.categoria, NEW.descricao, NEW.marca, NEW.equivalencia,
      (SELECT uso FROM itens WHERE id = NEW.id_item),
      NEW.tipo, NEW.quantidade, NEW.motivo, NEW.responsavel, 'movimento'
    );
  END
  `,

  /* cadastro de item novo */
  `
  CREATE TRIGGER IF NOT EXISTS trg_aud_item_novo
  AFTER INSERT ON itens
  BEGIN
    INSERT INTO auditoria
      (data, categoria, descricao, marca, equivalencia, uso,
       tipo, quantidade, motivo, responsavel, detalhe)
    VALUES (
      NEW.criado_em, NEW.categoria, NEW.descricao, NEW.marca, NEW.equivalencia,
      NEW.uso, 'CADASTRO', 0, NULL, NULL, 'item criado'
    );
  END
  `,

  /* edicao de item ativo */
  `
  CREATE TRIGGER IF NOT EXISTS trg_aud_item_editado
  AFTER UPDATE ON itens
  WHEN NEW.ativo = 1 AND (
    IFNULL(OLD.categoria, '') <> IFNULL(NEW.categoria, '') OR
    IFNULL(OLD.descricao, '') <> IFNULL(NEW.descricao, '') OR
    IFNULL(OLD.marca, '') <> IFNULL(NEW.marca, '') OR
    IFNULL(OLD.equivalencia, '') <> IFNULL(NEW.equivalencia, '') OR
    IFNULL(OLD.uso, '') <> IFNULL(NEW.uso, '') OR
    IFNULL(OLD.unidade, '') <> IFNULL(NEW.unidade, '') OR
    IFNULL(OLD.estoque_minimo, -1) <> IFNULL(NEW.estoque_minimo, -1)
  )
  BEGIN
    INSERT INTO auditoria
      (data, categoria, descricao, marca, equivalencia, uso,
       tipo, quantidade, motivo, responsavel, detalhe)
    VALUES (
      NEW.atualizado_em, NEW.categoria, NEW.descricao, NEW.marca, NEW.equivalencia,
      NEW.uso, 'EDICAO', 0, NULL, NULL, 'item editado'
    );
  END
  `
];

function aplicarV4(db) {
  const nova = !tabelaExiste(db, 'auditoria');
  let importados = 0;

  db.exec('BEGIN IMMEDIATE');

  try {
    db.exec(TABELA);

    for (const sql of INDICES) db.exec(sql);
    for (const sql of TRIGGERS) db.exec(sql);

    if (nova) {
      importados = db.prepare(`
        INSERT INTO auditoria
          (data, categoria, descricao, marca, equivalencia, uso,
           tipo, quantidade, motivo, responsavel, detalhe)
        SELECT m.data, m.categoria, m.descricao, m.marca, m.equivalencia,
               (SELECT i.uso FROM itens i WHERE i.id = m.id_item),
               m.tipo, m.quantidade, m.motivo, m.responsavel,
               'historico importado'
        FROM movimentos m
      `).run().changes;
    }

    db.exec('COMMIT');
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch (ignorado) {}
    throw erro;
  }

  return { nova, importados };
}

module.exports = { aplicarV4 };
