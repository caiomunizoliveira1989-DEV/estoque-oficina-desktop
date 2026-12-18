'use strict';

/*************************************************************
 * ADICIONA renomearCategoria E excluirCategoria
 * Arquivo: scripts/adicionar-categorias.js
 *
 * Idempotente: se as funcoes ja existem, nao faz nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'db', 'repositorio.js');
let t = fs.readFileSync(CAMINHO, 'utf8');

if (t.includes('function renomearCategoria(')) {
  console.log('Funcoes ja existem. Nada foi alterado.');
  process.exit(0);
}

const ancoraFuncoes = '  /* ---------- itens ---------- */';
const ancoraRetorno = '    criarCategoria,\n    listarCategorias,';

if (!t.includes(ancoraFuncoes) || !t.includes(ancoraRetorno)) {
  console.error('Ancora nao encontrada. Nada foi alterado.');
  process.exit(1);
}

const funcoes = [
  '  /* ---------- categorias: renomear e excluir ---------- */',
  '',
  '  /* Renomeia a categoria e propaga o novo nome para itens e movimentos. */',
  '  function renomearCategoria(atual, novo) {',
  '    const de = texto(atual);',
  '    const para = texto(novo);',
  '',
  '    if (!de) {',
  '      throw new ErroNegocio(\'CATEGORIA_OBRIGATORIA\', \'Informe a categoria atual.\');',
  '    }',
  '    if (!para) {',
  '      throw new ErroNegocio(\'CATEGORIA_OBRIGATORIA\', \'Informe o novo nome da categoria.\');',
  '    }',
  '',
  '    return emTransacao(db, () => {',
  '      const existe = db',
  '        .prepare(\'SELECT nome FROM categorias WHERE nome = ? COLLATE BINARY\')',
  '        .get(de);',
  '',
  '      if (!existe) {',
  '        throw new ErroNegocio(\'CATEGORIA_INEXISTENTE\', `A categoria "${de}" nao esta cadastrada.`);',
  '      }',
  '',
  '      if (de === para) return { de, para, itens: 0, movimentos: 0 };',
  '',
  '      const conflito = db',
  '        .prepare(\'SELECT nome FROM categorias WHERE nome = ? COLLATE NOCASE\')',
  '        .get(para);',
  '',
  '      if (conflito) {',
  '        throw new ErroNegocio(\'CATEGORIA_DUPLICADA\', `Ja existe a categoria "${conflito.nome}".`);',
  '      }',
  '',
  '      const carimbo = relogio();',
  '',
  '      db.prepare(\'UPDATE categorias SET nome = ? WHERE nome = ? COLLATE BINARY\').run(para, de);',
  '',
  '      const itens = db',
  '        .prepare(\'UPDATE itens SET categoria = ?, atualizado_em = ? WHERE categoria = ? COLLATE BINARY\')',
  '        .run(para, carimbo, de).changes;',
  '',
  '      /* movimentos antigos guardam o nome da epoca; atualiza para manter a busca coerente */',
  '      const movimentos = db',
  '        .prepare(\'UPDATE movimentos SET categoria = ? WHERE categoria = ? COLLATE BINARY\')',
  '        .run(para, de).changes;',
  '',
  '      return { de, para, itens, movimentos };',
  '    });',
  '  }',
  '',
  '  /* Exclui a categoria somente quando nao ha nenhum item ativo nela. */',
  '  function excluirCategoria(nome) {',
  '    const alvo = texto(nome);',
  '',
  '    if (!alvo) {',
  '      throw new ErroNegocio(\'CATEGORIA_OBRIGATORIA\', \'Informe o nome da categoria.\');',
  '    }',
  '',
  '    return emTransacao(db, () => {',
  '      const existe = db',
  '        .prepare(\'SELECT nome FROM categorias WHERE nome = ? COLLATE BINARY\')',
  '        .get(alvo);',
  '',
  '      if (!existe) {',
  '        throw new ErroNegocio(\'CATEGORIA_INEXISTENTE\', `A categoria "${alvo}" nao esta cadastrada.`);',
  '      }',
  '',
  '      const ativos = db',
  '        .prepare(\'SELECT COUNT(*) AS n FROM itens WHERE categoria = ? COLLATE BINARY AND ativo = 1\')',
  '        .get(alvo);',
  '',
  '      if (ativos && ativos.n > 0) {',
  '        throw new ErroNegocio(',
  '          \'CATEGORIA_COM_ITENS\',',
  '          `A categoria "${alvo}" tem ${ativos.n} item(ns) ativo(s). Mova ou exclua os itens antes.`',
  '        );',
  '      }',
  '',
  '      db.prepare(\'DELETE FROM categorias WHERE nome = ? COLLATE BINARY\').run(alvo);',
  '',
  '      return { nome: alvo, excluida: true };',
  '    });',
  '  }',
  '',
  ''
].join('\n');

t = t
  .replace(ancoraFuncoes, funcoes + ancoraFuncoes)
  .replace(ancoraRetorno, '    criarCategoria,\n    listarCategorias,\n    renomearCategoria,\n    excluirCategoria,');

fs.writeFileSync(CAMINHO, t, 'utf8');
console.log('renomearCategoria e excluirCategoria adicionadas.');
