'use strict';

/*************************************************************
 * REPOSITORIO — CONTROLE DE ESTOQUE
 * Arquivo: src/main/db/repositorio.js
 *************************************************************/

const { abrirBanco, aplicarMigracoes } = require('./esquema');

const TIPOS = new Set(['ENTRADA', 'CONSUMO', 'AJUSTE', 'EXCLUSAO']);

class ErroNegocio extends Error {
  constructor(codigo, mensagem, dados = {}) {
    super(mensagem);
    this.name = 'ErroNegocio';
    this.codigo = codigo;
    this.dados = dados;
  }
}

function texto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).trim();
}

function normalizarId(valor) {
  const limpo = texto(valor).toUpperCase();
  if (!limpo) throw new ErroNegocio('ID_OBRIGATORIO', 'Informe o ID do item.');
  return limpo;
}

function emTransacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ja desfeito */ }
    throw erro;
  }
}

function traduzirErroSqlite(erro, contexto = 'item') {
  const mensagem = String(erro && erro.message ? erro.message : erro);

  if (mensagem.includes('UNIQUE constraint failed')) {
    return contexto === 'categoria'
      ? new ErroNegocio('CATEGORIA_DUPLICADA', 'Essa categoria ja existe.')
      : new ErroNegocio('DUPLICADO', 'Ja existe um item ativo com essa descricao nesta categoria.');
  }
  if (mensagem.includes('FOREIGN KEY constraint failed')) {
    return new ErroNegocio('CATEGORIA_INEXISTENTE', 'A categoria informada nao esta cadastrada.');
  }
  if (mensagem.includes('CHECK constraint failed')) {
    return new ErroNegocio('VALOR_INVALIDO', 'Um dos valores informados nao e aceito pelo banco.');
  }
  return erro;
}

/* Coluna marca entrou depois da v1. Em banco novo, o esquema ainda
   nao a conhece, entao ela e criada aqui antes de qualquer escrita. */
function garantirColunaMarca(db) {
  const colunas = db.prepare('PRAGMA table_info(itens)').all();
  const existe = colunas.some(function (coluna) {
    return String(coluna.name).toLowerCase() === 'marca';
  });

  if (!existe) db.exec('ALTER TABLE itens ADD COLUMN marca TEXT');
}

function criarRepositorio(db, opcoes = {}) {
  const relogio = typeof opcoes.agora === 'function'
    ? opcoes.agora
    : () => new Date().toISOString();

  const SQL_ITEM = 'SELECT id, categoria, descricao, marca, unidade, estoque_minimo, ativo, criado_em, atualizado_em FROM itens WHERE UPPER(id) = ?';

  function resolverCategoria(nome) {
    const limpo = texto(nome);
    if (!limpo) throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe a categoria.');

    const achada = db.prepare('SELECT nome FROM categorias WHERE nome = ?').get(limpo);
    if (!achada) {
      throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${limpo}" nao esta cadastrada.`);
    }
    return achada.nome;
  }

  function exigirItemAtivo(idItem) {
    const item = db.prepare(SQL_ITEM).get(normalizarId(idItem));
    if (!item) throw new ErroNegocio('ITEM_NAO_ENCONTRADO', 'Item nao encontrado.');
    if (!item.ativo) throw new ErroNegocio('ITEM_INATIVO', 'Item inativo nao recebe movimento.');
    return item;
  }

  function saldoDoItem(idItem) {
    const linha = db.prepare('SELECT saldo FROM vw_saldos WHERE id_item = ?').get(normalizarId(idItem));
    return linha ? Number(linha.saldo) : 0;
  }

  /* ---------- categorias ---------- */

  function listarCategorias() {
    return db.prepare(`
      SELECT c.nome,
             c.criado_em,
             (SELECT COUNT(*) FROM itens i WHERE i.categoria = c.nome AND i.ativo = 1) AS itens_ativos
        FROM categorias c
       ORDER BY c.nome COLLATE NOCASE
    `).all();
  }

  function criarCategoria(nome) {
    const limpo = texto(nome);
    if (!limpo) throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe o nome da categoria.');

    try {
      db.prepare('INSERT INTO categorias (nome, criado_em) VALUES (?, ?)').run(limpo, relogio());
    } catch (erro) {
      throw traduzirErroSqlite(erro, 'categoria');
    }

    return limpo;
  }

  function renomearCategoria(nomeAtual, novoNome) {
    const de = texto(nomeAtual);
    const para = texto(novoNome);

    if (!de || !para) throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe o nome da categoria.');
    if (de === para) return para;

    const carimbo = relogio();

    return emTransacao(db, () => {
      const atual = db.prepare('SELECT nome, criado_em FROM categorias WHERE nome = ?').get(de);
      if (!atual) {
        throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${de}" nao esta cadastrada.`);
      }

      try {
        db.prepare('INSERT INTO categorias (nome, criado_em) VALUES (?, ?)')
          .run(para, atual.criado_em || carimbo);
      } catch (erro) {
        throw traduzirErroSqlite(erro, 'categoria');
      }

      db.prepare('UPDATE itens SET categoria = ?, atualizado_em = ? WHERE categoria = ?')
        .run(para, carimbo, atual.nome);

      db.prepare('UPDATE movimentos SET categoria = ? WHERE categoria = ?')
        .run(para, atual.nome);

      db.prepare('DELETE FROM categorias WHERE nome = ?').run(atual.nome);

      return para;
    });
  }

  function excluirCategoria(nome) {
    const alvo = texto(nome);
    if (!alvo) throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe a categoria.');

    return emTransacao(db, () => {
      const categoria = db.prepare('SELECT nome FROM categorias WHERE nome = ?').get(alvo);
      if (!categoria) {
        throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${alvo}" nao esta cadastrada.`);
      }

      const contagem = db.prepare('SELECT COUNT(*) AS total FROM itens WHERE categoria = ?').get(categoria.nome);
      if (Number(contagem.total) > 0) {
        throw new ErroNegocio(
          'CATEGORIA_EM_USO',
          `Essa aba tem ${contagem.total} item(ns) no historico e nao pode ser apagada.`
        );
      }

      db.prepare('DELETE FROM categorias WHERE nome = ?').run(categoria.nome);
      return categoria.nome;
    });
  }

  /* ---------- itens ---------- */

  function proximoId() {
    const linhas = db.prepare('SELECT id FROM itens').all();
    let maior = 0;

    for (const linha of linhas) {
      const partes = /^ITM-(\d+)$/.exec(String(linha.id).trim().toUpperCase());
      if (partes) maior = Math.max(maior, Number(partes[1]));
    }

    return 'ITM-' + String(maior + 1).padStart(4, '0');
  }

  function criarItem(dados = {}) {
    const id = normalizarId(dados.id || proximoId());
    const carimbo = relogio();

    return emTransacao(db, () => {
      const categoria = resolverCategoria(dados.categoria);
      const descricao = texto(dados.descricao);
      if (!descricao) throw new ErroNegocio('DESCRICAO_OBRIGATORIA', 'Informe a descricao.');

      const unidade = texto(dados.unidade) || 'UN';
      const marca = texto(dados.marca) || null;
      const minimo = Number(dados.estoqueMinimo ?? dados.estoque_minimo ?? 0);

      try {
        db.prepare(`
          INSERT INTO itens (id, categoria, descricao, marca, unidade, estoque_minimo, ativo, criado_em)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        `).run(id, categoria, descricao, marca, unidade, minimo, carimbo);
      } catch (erro) {
        throw traduzirErroSqlite(erro);
      }

      return {
        id,
        categoria,
        descricao,
        marca,
        unidade,
        estoque_minimo: minimo,
        ativo: 1,
        criado_em: carimbo,
        atualizado_em: null,
        saldo: 0
      };
    });
  }

  function editarItem(idItem, dados = {}) {
    const id = normalizarId(idItem);
    const carimbo = relogio();

    return emTransacao(db, () => {
      const atual = db.prepare(SQL_ITEM).get(id);
      if (!atual) throw new ErroNegocio('ITEM_NAO_ENCONTRADO', 'Item nao encontrado.');
      if (!atual.ativo) throw new ErroNegocio('ITEM_INATIVO', 'Item inativo nao pode ser editado.');

      const categoria = dados.categoria === undefined
        ? atual.categoria
        : resolverCategoria(dados.categoria);

      const descricao = dados.descricao === undefined ? atual.descricao : texto(dados.descricao);
      if (!descricao) throw new ErroNegocio('DESCRICAO_OBRIGATORIA', 'Informe a descricao.');

      const marca = dados.marca === undefined ? atual.marca : (texto(dados.marca) || null);
      const unidade = dados.unidade === undefined ? atual.unidade : (texto(dados.unidade) || 'UN');

      const minimo = dados.estoqueMinimo === undefined && dados.estoque_minimo === undefined
        ? atual.estoque_minimo
        : Number(dados.estoqueMinimo ?? dados.estoque_minimo);

      try {
        db.prepare(`
          UPDATE itens
             SET categoria = ?, descricao = ?, marca = ?, unidade = ?, estoque_minimo = ?, atualizado_em = ?
           WHERE id = ?
        `).run(categoria, descricao, marca, unidade, minimo, carimbo, id);
      } catch (erro) {
        throw traduzirErroSqlite(erro);
      }

      return {
        ...atual,
        categoria,
        descricao,
        marca,
        unidade,
        estoque_minimo: minimo,
        atualizado_em: carimbo,
        saldo: saldoDoItem(id)
      };
    });
  }

  /* ---------- movimentos ---------- */

  function inserirMovimento(plano = {}) {
    const idItem = normalizarId(plano.idItem ?? plano.id_item);
    const tipo = texto(plano.tipo).toUpperCase();
    const quantidade = Number(plano.quantidade);

    if (!TIPOS.has(tipo)) {
      throw new ErroNegocio('TIPO_INVALIDO', `Tipo de movimento invalido: ${plano.tipo}`);
    }
    if (!Number.isFinite(quantidade)) {
      throw new ErroNegocio('QUANTIDADE_INVALIDA', 'Quantidade invalida.');
    }

    const carimbo = plano.data || relogio();
    const motivo = texto(plano.motivo) || null;
    const responsavel = texto(plano.responsavel) || null;

    return emTransacao(db, () => {
      const item = exigirItemAtivo(idItem);

      if (tipo === 'CONSUMO' || tipo === 'EXCLUSAO') {
        const disponivel = saldoDoItem(item.id);

        if (quantidade > disponivel) {
          throw new ErroNegocio(
            'SALDO_INSUFICIENTE',
            `Saldo insuficiente: disponivel ${disponivel}, pedido ${quantidade}.`,
            { disponivel, pedido: quantidade }
          );
        }
      }

      const resultado = db.prepare(`
        INSERT INTO movimentos (id_item, tipo, quantidade, motivo, responsavel, categoria, descricao, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(item.id, tipo, quantidade, motivo, responsavel, item.categoria, item.descricao, carimbo);

      return {
        id: Number(resultado.lastInsertRowid),
        id_item: item.id,
        tipo,
        quantidade,
        motivo,
        responsavel,
        categoria: item.categoria,
        descricao: item.descricao,
        data: carimbo,
        saldo: saldoDoItem(item.id)
      };
    });
  }

  function registrarPlano(plano) {
    if (!plano || typeof plano !== 'object') {
      throw new ErroNegocio('PLANO_INVALIDO', 'Plano invalido.');
    }

    if (plano.ok === false || plano.erro) {
      const erro = plano.erro && typeof plano.erro === 'object' ? plano.erro : {};
      throw new ErroNegocio(
        erro.codigo || 'PLANO_RECUSADO',
        erro.mensagem || 'Operacao recusada pelo dominio.',
        erro
      );
    }

    return inserirMovimento(plano.movimento || plano);
  }

  function excluirItem(idItem, { motivo, responsavel, saldo } = {}) {
    const id = normalizarId(idItem);
    const motivoLimpo = texto(motivo);
    if (!motivoLimpo) throw new ErroNegocio('MOTIVO_OBRIGATORIO', 'Informe o motivo da exclusao.');

    const carimbo = relogio();

    return emTransacao(db, () => {
      const item = exigirItemAtivo(id);
      const restante = saldo === undefined ? saldoDoItem(item.id) : Number(saldo);
      const lancados = [];

      if (Number.isFinite(restante) && restante !== 0) {
        const resultado = db.prepare(`
          INSERT INTO movimentos (id_item, tipo, quantidade, motivo, responsavel, categoria, descricao, data)
          VALUES (?, 'EXCLUSAO', ?, ?, ?, ?, ?, ?)
        `).run(item.id, restante, motivoLimpo, texto(responsavel) || null, item.categoria, item.descricao, carimbo);

        lancados.push(Number(resultado.lastInsertRowid));
      }

      db.prepare('UPDATE itens SET ativo = 0, atualizado_em = ? WHERE id = ?').run(carimbo, item.id);

      return {
        id_item: item.id,
        baixa: Number.isFinite(restante) ? restante : 0,
        movimentos: lancados,
        saldo: 0
      };
    });
  }

  /* ---------- consultas ---------- */

  function listarItens({ categoria = null, incluirInativos = false } = {}) {
    const filtro = texto(categoria) || null;

    return db.prepare(`
      SELECT i.id, i.categoria, i.descricao, i.marca, i.unidade, i.estoque_minimo,
             i.ativo, i.criado_em, i.atualizado_em,
             COALESCE(s.saldo, 0) AS saldo
        FROM itens i
        LEFT JOIN vw_saldos s ON s.id_item = i.id
       WHERE (? = 1 OR i.ativo = 1)
         AND (? IS NULL OR i.categoria = ? COLLATE NOCASE)
       ORDER BY i.descricao COLLATE NOCASE, i.id COLLATE NOCASE
    `).all(incluirInativos ? 1 : 0, filtro, filtro);
  }

  function buscarItem(termo) {
    const alvo = texto(termo);
    if (!alvo) return null;

    return db.prepare(`
      SELECT i.id, i.categoria, i.descricao, i.marca, i.unidade, i.estoque_minimo,
             i.ativo, i.criado_em, i.atualizado_em,
             COALESCE(s.saldo, 0) AS saldo
        FROM itens i
        LEFT JOIN vw_saldos s ON s.id_item = i.id
       WHERE UPPER(i.id) = ?
       LIMIT 1
    `).get(alvo.toUpperCase()) || null;
  }

  function movimentosDoItem(idItem, { limite = 100 } = {}) {
    return db.prepare(`
      SELECT id, id_item, tipo, quantidade, motivo, responsavel, categoria, descricao, data
        FROM movimentos
       WHERE id_item = ?
       ORDER BY data DESC, id DESC
       LIMIT ?
    `).all(normalizarId(idItem), Number(limite));
  }

  function ultimosMovimentos({ limite = 50 } = {}) {
    return db.prepare(`
      SELECT id, id_item, tipo, quantidade, motivo, responsavel, categoria, descricao, data
        FROM movimentos
       ORDER BY data DESC, id DESC
       LIMIT ?
    `).all(Number(limite));
  }

  return {
    db,
    proximoId,
    saldoDoItem,
    criarCategoria,
    renomearCategoria,
    excluirCategoria,
    listarCategorias,
    criarItem,
    editarItem,
    buscarItem,
    listarItens,
    inserirMovimento,
    registrarPlano,
    excluirItem,
    movimentosDoItem,
    ultimosMovimentos
  };
}

function abrirRepositorio(caminho, opcoes = {}) {
  const db = abrirBanco(caminho);

  if (opcoes.migrar !== false) aplicarMigracoes(db);

  garantirColunaMarca(db);

  const repositorio = criarRepositorio(db, opcoes);
  repositorio.fechar = () => db.close();

  return repositorio;
}

module.exports = {
  ErroNegocio,
  criarRepositorio,
  abrirRepositorio
};