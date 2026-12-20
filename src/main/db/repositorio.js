'use strict';

/*************************************************************
 * REPOSITORIO — CONTROLE DE ESTOQUE
 * Arquivo: src/main/db/repositorio.js
 *
 * Camada de persistencia. Nao decide regra de negocio:
 * grava o que o dominio ja decidiu e devolve o que o banco respondeu.
 *
 * v2: marca (opcional) e equivalencia (codigo Tecfil correspondente).
 *************************************************************/

const { abrirBanco, aplicarMigracoes } = require('./esquema');
const { aplicarV2 } = require('./migracoes-v2');
const { aplicarV3 } = require('./migracoes-v3');
const { aplicarV4 } = require('./migracoes-v4');

const TIPOS = new Set(['ENTRADA', 'CONSUMO', 'AJUSTE', 'EXCLUSAO']);

class ErroNegocio extends Error {
  constructor(codigo, mensagem, dados = {}) {
    super(mensagem);
    this.name = 'ErroNegocio';
    this.codigo = codigo;
    this.dados = dados;
  }
}

/* ---------- utilidades ---------- */

function texto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).trim();
}

function semAcento(valor) {
  return texto(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizarId(valor) {
  const limpo = texto(valor).toUpperCase();
  if (!limpo) {
    throw new ErroNegocio('ID_OBRIGATORIO', 'Informe o ID do item.');
  }
  return limpo;
}

function emTransacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch (ignorado) { /* ja desfeito */ }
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

/* ---------- regras de equivalencia ---------- */

/* So categoria de filtro tem equivalente Tecfil. */
function ehFiltro(categoria) {
  return semAcento(categoria).toUpperCase().includes('FILTRO');
}

/* Remove anotacao entre parenteses: 'Wega (NAO EXISTE...)' vira 'Wega'. */
function semNota(valor) {
  return texto(valor).replace(/\(.*\)/g, ' ');
}

/* Aceita Tecfil, TECFIL, tecfil, 'Tecfil ' e 'Tecfil (anotacao)'. */
function ehTecfil(marca) {
  const somenteLetras = semAcento(semNota(marca)).toUpperCase().replace(/[^A-Z]/g, '');
  return somenteLetras === 'TECFIL';
}

/* Se o item ja e Tecfil, o equivalente e ele mesmo.
   Marca de outra fabricante so recebe equivalencia se for informada. */
function resolverEquivalencia(categoria, marca, codigo, informada) {
  if (texto(informada)) return texto(informada);
  if (!ehFiltro(categoria)) return null;
  if (ehTecfil(marca)) return texto(codigo) || null;
  return null;
}

/* ---------- fabrica ---------- */

function criarRepositorio(db, opcoes = {}) {
  const relogio = typeof opcoes.agora === 'function'
    ? opcoes.agora
    : () => new Date().toISOString();

  const SQL_ITEM = `
    SELECT id, categoria, descricao, uso, unidade, estoque_minimo, ativo,
           marca, equivalencia, criado_em, atualizado_em
      FROM itens
     WHERE UPPER(id) = ?
  `;

  /* Resolve o nome canonico da categoria. A coluna e COLLATE NOCASE,
     entao 'ferramentas' encontra 'Ferramentas' e devolve o nome real. */
  function resolverCategoria(nome) {
    const limpo = texto(nome);
    if (!limpo) {
      throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe a categoria.');
    }

    const achada = db.prepare('SELECT nome FROM categorias WHERE nome = ?').get(limpo);
    if (!achada) {
      throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${limpo}" nao esta cadastrada.`);
    }
    return achada.nome;
  }

  function exigirItemAtivo(idItem) {
    const item = db.prepare(SQL_ITEM).get(normalizarId(idItem));
    if (!item) {
      throw new ErroNegocio('ITEM_NAO_ENCONTRADO', 'Item nao encontrado.');
    }
    if (!item.ativo) {
      throw new ErroNegocio('ITEM_INATIVO', 'Item inativo nao recebe movimento.');
    }
    return item;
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
    if (!limpo) {
      throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe o nome da categoria.');
    }

    try {
      db.prepare('INSERT INTO categorias (nome, criado_em) VALUES (?, ?)').run(limpo, relogio());
    } catch (erro) {
      throw traduzirErroSqlite(erro, 'categoria');
    }

    return limpo;
  }

  /* ---------- categorias: renomear e excluir ---------- */

  /* Renomeia a categoria e propaga o novo nome para itens e movimentos. */
  function renomearCategoria(atual, novo) {
    const de = texto(atual);
    const para = texto(novo);

    if (!de) {
      throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe a categoria atual.');
    }
    if (!para) {
      throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe o novo nome da categoria.');
    }

    return emTransacao(db, () => {
      const existe = db
        .prepare('SELECT nome FROM categorias WHERE nome = ? COLLATE BINARY')
        .get(de);

      if (!existe) {
        throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${de}" nao esta cadastrada.`);
      }

      if (de === para) return { de, para, itens: 0, movimentos: 0 };

      const conflito = db
        .prepare('SELECT nome FROM categorias WHERE nome = ? COLLATE NOCASE')
        .get(para);

      if (conflito) {
        throw new ErroNegocio('CATEGORIA_DUPLICADA', `Ja existe a categoria "${conflito.nome}".`);
      }

      const carimbo = relogio();

      db.prepare('UPDATE categorias SET nome = ? WHERE nome = ? COLLATE BINARY').run(para, de);

      const itens = db
        .prepare('UPDATE itens SET categoria = ?, atualizado_em = ? WHERE categoria = ? COLLATE BINARY')
        .run(para, carimbo, de).changes;

      /* movimentos antigos guardam o nome da epoca; atualiza para manter a busca coerente */
      const movimentos = db
        .prepare('UPDATE movimentos SET categoria = ? WHERE categoria = ? COLLATE BINARY')
        .run(para, de).changes;

      return { de, para, itens, movimentos };
    });
  }

  /* Exclui a categoria quando nao ha nenhum item ativo nela.
     Itens inativos (ja excluidos pelo usuario) sao apagados
     definitivamente junto com seus movimentos, na mesma transacao.
     A auditoria preserva os snapshots historicos. */
  function excluirCategoria(nome) {
    const alvo = texto(nome);

    if (!alvo) {
      throw new ErroNegocio('CATEGORIA_OBRIGATORIA', 'Informe o nome da categoria.');
    }

    return emTransacao(db, () => {
      const existe = db
        .prepare('SELECT nome FROM categorias WHERE nome = ? COLLATE BINARY')
        .get(alvo);

      if (!existe) {
        throw new ErroNegocio('CATEGORIA_INEXISTENTE', `A categoria "${alvo}" nao esta cadastrada.`);
      }

      const ativos = db
        .prepare('SELECT COUNT(*) AS n FROM itens WHERE categoria = ? COLLATE BINARY AND ativo = 1')
        .get(alvo);

      if (ativos && ativos.n > 0) {
        throw new ErroNegocio(
          'CATEGORIA_COM_ITENS',
          `A categoria "${alvo}" tem ${ativos.n} item(ns) ativo(s). Mova ou exclua os itens antes.`
        );
      }

      const restantes = db
        .prepare('SELECT id FROM itens WHERE categoria = ? COLLATE BINARY')
        .all(alvo);

      let movimentosRemovidos = 0;
      for (const linha of restantes) {
        movimentosRemovidos += db
          .prepare('DELETE FROM movimentos WHERE id_item = ?')
          .run(linha.id).changes;
      }

      const itensRemovidos = restantes.length
        ? db.prepare('DELETE FROM itens WHERE categoria = ? COLLATE BINARY').run(alvo).changes
        : 0;

      db.prepare('DELETE FROM categorias WHERE nome = ? COLLATE BINARY').run(alvo);

      return {
        nome: alvo,
        excluida: true,
        itensInativosRemovidos: itensRemovidos,
        movimentosRemovidos
      };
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

      if (!descricao) {
        throw new ErroNegocio('DESCRICAO_OBRIGATORIA', 'Informe a descricao.');
      }

      const uso = texto(dados.uso) || null;
      const marca = texto(dados.marca) || null;
      const equivalencia = resolverEquivalencia(categoria, marca, descricao, dados.equivalencia);
      const unidade = texto(dados.unidade) || 'UN';
      const minimo = Number(dados.estoqueMinimo ?? dados.estoque_minimo ?? 0);

      try {
        db.prepare(`
          INSERT INTO itens
            (id, categoria, descricao, uso, unidade, estoque_minimo, ativo, marca, equivalencia, criado_em)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(id, categoria, descricao, uso, unidade, minimo, marca, equivalencia, carimbo);
      } catch (erro) {
        throw traduzirErroSqlite(erro);
      }

      return {
        id,
        categoria,
        descricao,
        uso,
        unidade,
        estoque_minimo: minimo,
        ativo: 1,
        marca,
        equivalencia,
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

      if (!atual) {
        throw new ErroNegocio('ITEM_NAO_ENCONTRADO', 'Item nao encontrado.');
      }
      if (!atual.ativo) {
        throw new ErroNegocio('ITEM_INATIVO', 'Item inativo nao pode ser editado.');
      }

      const categoria = dados.categoria === undefined
        ? atual.categoria
        : resolverCategoria(dados.categoria);

      const descricao = dados.descricao === undefined
        ? atual.descricao
        : texto(dados.descricao);

      if (!descricao) {
        throw new ErroNegocio('DESCRICAO_OBRIGATORIA', 'Informe a descricao.');
      }

      const uso = dados.uso === undefined
        ? atual.uso
        : (texto(dados.uso) || null);

      const unidade = dados.unidade === undefined
        ? atual.unidade
        : (texto(dados.unidade) || 'UN');

      const minimo = dados.estoqueMinimo === undefined && dados.estoque_minimo === undefined
        ? atual.estoque_minimo
        : Number(dados.estoqueMinimo ?? dados.estoque_minimo);

      const marca = dados.marca === undefined
        ? atual.marca
        : (texto(dados.marca) || null);

      /* equivalencia nao informada: recalcula pela regra Tecfil */
      const equivalencia = dados.equivalencia === undefined
        ? resolverEquivalencia(categoria, marca, descricao, null)
        : resolverEquivalencia(categoria, marca, descricao, dados.equivalencia);

      try {
        db.prepare(`
          UPDATE itens
             SET categoria = ?, descricao = ?, uso = ?, unidade = ?, estoque_minimo = ?,
                 marca = ?, equivalencia = ?, atualizado_em = ?
           WHERE id = ?
        `).run(categoria, descricao, uso, unidade, minimo, marca, equivalencia, carimbo, id);
      } catch (erro) {
        throw traduzirErroSqlite(erro);
      }

      return {
        ...atual,
        categoria,
        descricao,
        uso,
        unidade,
        estoque_minimo: minimo,
        marca,
        equivalencia,
        atualizado_em: carimbo,
        saldo: saldoDoItem(id)
      };
    });
  }

  /* Define ou troca a equivalencia de um item ja cadastrado. */
  function atualizarEquivalencia(idItem, equivalencia) {
    const id = normalizarId(idItem);
    const carimbo = relogio();

    return emTransacao(db, () => {
      const item = db.prepare(SQL_ITEM).get(id);

      if (!item) {
        throw new ErroNegocio('ITEM_NAO_ENCONTRADO', 'Item nao encontrado.');
      }

      const valor = texto(equivalencia) || null;

      db.prepare('UPDATE itens SET equivalencia = ?, atualizado_em = ? WHERE id = ?')
        .run(valor, carimbo, id);

      return { id: item.id, categoria: item.categoria, marca: item.marca, equivalencia: valor };
    });
  }

  /* Itens de categoria de filtro que ainda nao tem equivalencia. */
  function pendentesDeEquivalencia({ categoria = null, limite = 500 } = {}) {
    const filtro = texto(categoria) || null;

    return db.prepare(`
      SELECT i.id, i.categoria, i.descricao, i.marca, i.equivalencia
        FROM itens i
       WHERE i.ativo = 1
         AND i.equivalencia IS NULL
         AND UPPER(i.categoria) LIKE '%FILTRO%'
         AND (i.marca IS NULL OR UPPER(TRIM(i.marca)) NOT LIKE 'TECFIL%')
         AND (? IS NULL OR i.categoria = ? COLLATE NOCASE)
       ORDER BY i.categoria COLLATE NOCASE, i.descricao COLLATE NOCASE
       LIMIT ?
    `).all(filtro, filtro, Number(limite));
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

      const saldoAtual = saldoDoItem(item.id);
      const ehSaida = tipo === 'CONSUMO' || tipo === 'EXCLUSAO';
      const ajusteNegativo = tipo === 'AJUSTE' && quantidade < 0;
      const excede = ehSaida && quantidade > saldoAtual;
      const excedeAjuste = ajusteNegativo && Math.abs(quantidade) > saldoAtual;

      if (excede || excedeAjuste) {
        throw new ErroNegocio(
          'SALDO_INSUFICIENTE',
          `Saldo insuficiente: disponivel ${saldoAtual}, pedido ${quantidade}.`
        );
      }

      const resultado = db.prepare(`
        INSERT INTO movimentos
          (id_item, tipo, quantidade, motivo, responsavel,
           categoria, descricao, marca, equivalencia, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.id, tipo, quantidade, motivo, responsavel,
        item.categoria, item.descricao, item.marca, item.equivalencia, carimbo
      );

      return {
        id: Number(resultado.lastInsertRowid),
        id_item: item.id,
        tipo,
        quantidade,
        motivo,
        responsavel,
        categoria: item.categoria,
        descricao: item.descricao,
        marca: item.marca,
        equivalencia: item.equivalencia,
        data: carimbo,
        saldo: saldoDoItem(item.id)
      };
    });
  }

  /* Ponte com o dominio: aceita { ok, movimento } ou o plano direto.
     Se o dominio recusou, nada e gravado. */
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

    if (!motivoLimpo) {
      throw new ErroNegocio('MOTIVO_OBRIGATORIO', 'Informe o motivo da exclusao.');
    }

    const carimbo = relogio();

    return emTransacao(db, () => {
      const item = exigirItemAtivo(id);
      const restante = saldo === undefined ? saldoDoItem(item.id) : Number(saldo);
      const lancados = [];

      /* A baixa entra antes de desativar, porque item inativo
         nao aceita movimento. */
      if (Number.isFinite(restante) && restante !== 0) {
        const resultado = db.prepare(`
          INSERT INTO movimentos
            (id_item, tipo, quantidade, motivo, responsavel,
             categoria, descricao, marca, equivalencia, data)
          VALUES (?, 'EXCLUSAO', ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          item.id, restante, motivoLimpo, texto(responsavel) || null,
          item.categoria, item.descricao, item.marca, item.equivalencia, carimbo
        );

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

  function saldoDoItem(idItem) {
    const linha = db.prepare('SELECT saldo FROM vw_saldos WHERE id_item = ?').get(normalizarId(idItem));
    return linha ? Number(linha.saldo) : 0;
  }

  function listarItens({ categoria = null, incluirInativos = false } = {}) {
    const filtro = texto(categoria) || null;

    return db.prepare(`
      SELECT i.id, i.categoria, i.descricao, i.uso, i.unidade, i.estoque_minimo,
             i.ativo, i.marca, i.equivalencia, i.criado_em, i.atualizado_em,
             COALESCE(s.saldo, 0) AS saldo
        FROM itens i
        LEFT JOIN vw_saldos s ON s.id_item = i.id
       WHERE (? = 1 OR i.ativo = 1)
         AND (? IS NULL OR i.categoria = ? COLLATE NOCASE)
       ORDER BY i.categoria COLLATE NOCASE, i.descricao COLLATE NOCASE
    `).all(incluirInativos ? 1 : 0, filtro, filtro);
  }

  function buscarItem(termo) {
    const alvo = texto(termo);
    if (!alvo) return null;

    return db.prepare(`
      SELECT i.id, i.categoria, i.descricao, i.uso, i.unidade, i.estoque_minimo,
             i.ativo, i.marca, i.equivalencia, i.criado_em, i.atualizado_em,
             COALESCE(s.saldo, 0) AS saldo
        FROM itens i
        LEFT JOIN vw_saldos s ON s.id_item = i.id
       WHERE UPPER(i.id) = ?
       LIMIT 1
    `).get(alvo.toUpperCase()) || null;
  }

  function movimentosDoItem(idItem, { limite = 100 } = {}) {
    return db.prepare(`
      SELECT id, id_item, tipo, quantidade, motivo, responsavel,
             categoria, descricao, marca, equivalencia, data
        FROM movimentos
       WHERE id_item = ?
       ORDER BY data DESC, id DESC
       LIMIT ?
    `).all(normalizarId(idItem), Number(limite));
  }

  function ultimosMovimentos({ limite = 50 } = {}) {
    return db.prepare(`
      SELECT id, id_item, tipo, quantidade, motivo, responsavel,
             categoria, descricao, marca, equivalencia, data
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
    listarCategorias,
    renomearCategoria,
    excluirCategoria,
    criarItem,
    editarItem,
    atualizarEquivalencia,
    pendentesDeEquivalencia,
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

  if (opcoes.migrar !== false) {
    aplicarMigracoes(db);
    aplicarV2(db);
    aplicarV3(db);
    aplicarV4(db);
  }

  const repositorio = criarRepositorio(db, opcoes);
  repositorio.fechar = () => db.close();

  return repositorio;
}

module.exports = {
  ErroNegocio,
  ehFiltro,
  ehTecfil,
  resolverEquivalencia,
  criarRepositorio,
  abrirRepositorio
};
