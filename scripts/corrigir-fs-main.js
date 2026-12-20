'use strict';

/*************************************************************
 * CORRIGE O CONFLITO DE fs NO main.js
 * Arquivo: scripts/corrigir-fs-main.js
 *
 * Problema: o patch anterior inseriu const fs = require('node:fs')
 * sem perceber que o arquivo ja tinha
 * const fs = require('node:fs/promises').
 *
 * Solucao:
 *   1. remove a declaracao duplicada de fs (node:fs puro)
 *   2. cria const fsSync = require('node:fs')
 *   3. passa as chamadas sincronas de fs para fsSync
 *   4. confere com node --check
 *
 * Idempotente.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'main.js');
let t = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

const SINCRONOS = [
  'writeFileSync', 'readFileSync', 'existsSync', 'mkdirSync', 'copyFileSync',
  'statSync', 'readdirSync', 'unlinkSync', 'rmSync', 'appendFileSync',
  'renameSync', 'realpathSync', 'createReadStream'
];

let linhas = t.split('\n');
let mexeu = 0;

/* 1. relatorio do estado atual */

const antes = linhas.filter(function (l) {
  return /^\s*(?:const|let|var)\s+fs\s*=/.test(l);
});

console.log('Declaracoes de fs encontradas: ' + antes.length);
for (const l of antes) console.log('  ' + l.trim());

/* 2. remove declaracoes de fs puro (node:fs ou fs) */

const ehFsPuro = /^\s*(?:const|let|var)\s+fs\s*=\s*require\(\s*['"](?:node:)?fs['"]\s*\)\s*;?\s*$/;

const filtradas = linhas.filter(function (l) { return !ehFsPuro.test(l); });

if (filtradas.length !== linhas.length) {
  mexeu += linhas.length - filtradas.length;
  console.log('Removida(s) ' + (linhas.length - filtradas.length) + ' declaracao(oes) duplicada(s) de fs');
}

linhas = filtradas;

/* 3. se nao sobrou nenhuma declaracao de fs, repoe a padrao */

const sobrou = linhas.some(function (l) { return /^\s*(?:const|let|var)\s+fs\s*=/.test(l); });

if (!sobrou) {
  const idx = linhas.findIndex(function (l) { return l.indexOf('require(') !== -1; });
  linhas.splice(idx + 1, 0, "const fs = require('node:fs');");
  console.log('Reposta a declaracao const fs = require(node:fs)');
  mexeu++;
}

/* 4. garante fsSync para as chamadas sincronas */

let texto = linhas.join('\n');

if (texto.indexOf('const fsSync') === -1) {
  const arr = texto.split('\n');
  const alvo = arr.findIndex(function (l) { return /^\s*(?:const|let|var)\s+fs\s*=/.test(l); });

  arr.splice(alvo + 1, 0, "const fsSync = require('node:fs');");
  texto = arr.join('\n');

  console.log('Adicionada const fsSync = require(node:fs)');
  mexeu++;
}

/* 5. chamadas sincronas passam a usar fsSync */

for (const metodo of SINCRONOS) {
  const re = new RegExp('\\bfs\\.' + metodo + '\\(', 'g');

  if (re.test(texto)) {
    texto = texto.replace(new RegExp('\\bfs\\.' + metodo + '\\(', 'g'), 'fsSync.' + metodo + '(');
    console.log('  fs.' + metodo + ' -> fsSync.' + metodo);
    mexeu++;
  }
}

fs.writeFileSync(CAMINHO, texto, 'utf8');

/* 6. verificacao real */

const check = spawnSync(process.execPath, ['--check', CAMINHO], { encoding: 'utf8' });

console.log('');

if (check.status === 0) {
  console.log('OK    main.js sem erro de sintaxe');
} else {
  console.log('FALHA main.js ainda tem erro:');
  console.log(String(check.stderr || '').split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}

/* 7. estado final */

const final = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

const decls = final.split('\n').filter(function (l) {
  return /^\s*(?:const|let|var)\s+fs(Sync)?\s*=/.test(l);
});

console.log('');
console.log('Importacoes agora:');
for (const l of decls) console.log('  ' + l.trim());

console.log('');
console.log('Canais de auditoria presentes: ' +
  (final.indexOf('auditoria:pdf') !== -1 && final.indexOf('auditoria:imprimir') !== -1 ? 'sim' : 'NAO'));

if (!mexeu) console.log('Nada precisava mudar; o arquivo ja estava normalizado.');
