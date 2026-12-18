'use strict';

/*************************************************************
 * PATCH — SUPORTE A USO NO REPOSITORIO
 * Arquivo: scripts/patch-uso.js
 *
 * Idempotente e verificado: confere todas as ancoras antes de
 * escrever. Se faltar qualquer uma, nao altera nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'db', 'repositorio.js');
let t = fs.readFileSync(CAMINHO, 'utf8');

if (t.includes('aplicarV3')) {
  console.log('Patch ja aplicado. Nada foi alterado.');
  process.exit(0);
}

const trocas = [
  {
    nome: 'require da v3',
    de: "const { aplicarV2 } = require('./migracoes-v2');",
    para: "const { aplicarV2 } = require('./migracoes-v2');\nconst { aplicarV3 } = require('./migracoes-v3');",
    vezes: 1
  },
  {
    nome: 'chamada da v3',
    de: "    aplicarMigracoes(db);\n    aplicarV2(db);",
    para: "    aplicarMigracoes(db);\n    aplicarV2(db);\n    aplicarV3(db);",
    vezes: 1
  },
  {
    nome: 'SQL_ITEM',
    de: "    SELECT id, categoria, descricao, unidade, estoque_minimo, ativo,\n           marca, equivalencia, criado_em, atualizado_em",
    para: "    SELECT id, categoria, descricao, uso, unidade, estoque_minimo, ativo,\n           marca, equivalencia, criado_em, atualizado_em",
    vezes: 1
  },
  {
    nome: 'criarItem: variavel uso',
    de: "      const marca = texto(dados.marca) || null;\n      const equivalencia = resolverEquivalencia(categoria, marca, descricao, dados.equivalencia);",
    para: "      const uso = texto(dados.uso) || null;\n      const marca = texto(dados.marca) || null;\n      const equivalencia = resolverEquivalencia(categoria, marca, descricao, dados.equivalencia);",
    vezes: 1
  },
  {
    nome: 'criarItem: INSERT',
    de: "            (id, categoria, descricao, unidade, estoque_minimo, ativo, marca, equivalencia, criado_em)\n          VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)\n        `).run(id, categoria, descricao, unidade, minimo, marca, equivalencia, carimbo);",
    para: "            (id, categoria, descricao, uso, unidade, estoque_minimo, ativo, marca, equivalencia, criado_em)\n          VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)\n        `).run(id, categoria, descricao, uso, unidade, minimo, marca, equivalencia, carimbo);",
    vezes: 1
  },
  {
    nome: 'criarItem: retorno',
    de: "        id,\n        categoria,\n        descricao,\n        unidade,",
    para: "        id,\n        categoria,\n        descricao,\n        uso,\n        unidade,",
    vezes: 1
  },
  {
    nome: 'editarItem: variavel uso',
    de: "      const unidade = dados.unidade === undefined\n        ? atual.unidade\n        : (texto(dados.unidade) || 'UN');",
    para: "      const uso = dados.uso === undefined\n        ? atual.uso\n        : (texto(dados.uso) || null);\n\n      const unidade = dados.unidade === undefined\n        ? atual.unidade\n        : (texto(dados.unidade) || 'UN');",
    vezes: 1
  },
  {
    nome: 'editarItem: UPDATE',
    de: "             SET categoria = ?, descricao = ?, unidade = ?, estoque_minimo = ?,\n                 marca = ?, equivalencia = ?, atualizado_em = ?\n           WHERE id = ?\n        `).run(categoria, descricao, unidade, minimo, marca, equivalencia, carimbo, id);",
    para: "             SET categoria = ?, descricao = ?, uso = ?, unidade = ?, estoque_minimo = ?,\n                 marca = ?, equivalencia = ?, atualizado_em = ?\n           WHERE id = ?\n        `).run(categoria, descricao, uso, unidade, minimo, marca, equivalencia, carimbo, id);",
    vezes: 1
  },
  {
    nome: 'editarItem: retorno',
    de: "        ...atual,\n        categoria,\n        descricao,\n        unidade,",
    para: "        ...atual,\n        categoria,\n        descricao,\n        uso,\n        unidade,",
    vezes: 1
  },
  {
    nome: 'listarItens e buscarItem',
    de: "      SELECT i.id, i.categoria, i.descricao, i.unidade, i.estoque_minimo,",
    para: "      SELECT i.id, i.categoria, i.descricao, i.uso, i.unidade, i.estoque_minimo,",
    vezes: 2
  }
];

const faltando = [];

for (const troca of trocas) {
  const partes = t.split(troca.de);
  const achou = partes.length - 1;

  if (achou !== troca.vezes) {
    faltando.push(troca.nome + ' (esperado ' + troca.vezes + ', achado ' + achou + ')');
  }
}

if (faltando.length) {
  console.error('ANCORAS FORA DO ESPERADO. Nada foi alterado:');
  for (const f of faltando) console.error('  ' + f);
  process.exit(1);
}

for (const troca of trocas) {
  t = t.split(troca.de).join(troca.para);
}

fs.writeFileSync(CAMINHO, t, 'utf8');
console.log('repositorio.js atualizado com uso.');
