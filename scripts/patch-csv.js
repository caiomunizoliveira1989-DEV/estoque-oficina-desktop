'use strict';

/*************************************************************
 * PATCH — CSV COM MARCA E EQUIVALENCIA
 * Arquivo: scripts/patch-csv.js
 *
 * Corrige tres pontos no main.js:
 *   1. CSV ganha as colunas MARCA e EQUIVALENCIA
 *   2. primeira coluna do CSV passa a ser o codigo (descricao)
 *   3. restauracao de backup passa a repassar uso
 *
 * Verificado: confere cada ancora antes de gravar. Se faltar
 * uma, nao altera nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'main.js');
let t = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

const trocas = [
  {
    nome: 'cabecalho do CSV',
    de: "  const linhas = [['ITEM (CODIGO)', 'QUANTIDADE', 'USO / APLICACAO', 'UNIDADE', 'ESTOQUE MINIMO']];",
    para: "  const linhas = [['ITEM (CODIGO)', 'QUANTIDADE', 'MARCA', 'EQUIVALENCIA', 'USO / APLICACAO', 'UNIDADE', 'ESTOQUE MINIMO']];"
  },
  {
    nome: 'linha de dados do CSV',
    de: "    linhas.push([item.id, item.saldo, item.descricao || '', item.unidade || '', item.estoque_minimo === undefined ? 0 : item.estoque_minimo]);",
    para: [
      '    linhas.push([',
      "      item.descricao || item.id,",
      '      item.saldo,',
      "      item.marca || '',",
      "      item.equivalencia || '',",
      "      item.uso || '',",
      "      item.unidade || '',",
      '      item.estoque_minimo === undefined ? 0 : item.estoque_minimo',
      '    ]);'
    ].join('\n')
  },
  {
    nome: 'restauracao: uso',
    de: "        marca: item.marca,\n        equivalencia: item.equivalencia\n      });",
    para: "        marca: item.marca,\n        equivalencia: item.equivalencia,\n        uso: item.uso\n      });"
  },
  {
    nome: 'versao do backup',
    de: '    versao: 2,',
    para: '    versao: 3,'
  }
];

const faltando = [];

for (const troca of trocas) {
  const n = t.split(troca.de).length - 1;

  if (n !== 1) faltando.push(troca.nome + ' (achado ' + n + ')');
}

if (faltando.length) {
  console.error('ANCORAS FORA DO ESPERADO. Nada foi alterado:');
  for (const f of faltando) console.error('  ' + f);
  console.error('');
  console.error('Abra o main.js no VSCode e procure por: const linhas = [');
  console.error('Se o conteudo estiver diferente, me mande a funcao montarCsv.');
  process.exit(1);
}

for (const troca of trocas) {
  t = t.split(troca.de).join(troca.para);
}

fs.writeFileSync(CAMINHO, t, 'utf8');
console.log('main.js atualizado:');
for (const troca of trocas) console.log('  ' + troca.nome);
