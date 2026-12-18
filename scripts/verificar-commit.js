'use strict';

/*************************************************************
 * VERIFICACAO ANTES DO COMMIT
 * Arquivo: scripts/verificar-commit.js
 *
 * Somente le e reporta. Nao altera nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');

let falhas = 0;
let avisos = 0;

function ler(relativo) {
  const p = path.join(RAIZ, relativo);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

function ok(rotulo, cond, detalhe) {
  console.log((cond ? 'OK    ' : 'FALHA ') + rotulo + (detalhe ? '  -> ' + detalhe : ''));
  if (!cond) falhas++;
}

function aviso(rotulo, cond, detalhe) {
  console.log((cond ? 'OK    ' : 'AVISO ') + rotulo + (detalhe ? '  -> ' + detalhe : ''));
  if (!cond) avisos++;
}

function sintaxe(relativo) {
  const p = path.join(RAIZ, relativo);
  if (!fs.existsSync(p)) return false;
  const r = spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' });
  return r.status === 0;
}

/* ================= 1. main.js ================= */

console.log('=== 1. main.js: exportacao e backup ===');

const main = ler('src/main/main.js');

if (!main) {
  console.log('FALHA  src/main/main.js nao encontrado');
  process.exit(1);
}

const mCab = main.match(/const linhas = \[\[([^\]]*)\]\]/);
const cabecalho = mCab ? mCab[1] : '';

ok('cabecalho do CSV tem MARCA', cabecalho.indexOf("'MARCA'") !== -1);
ok('cabecalho do CSV tem EQUIVALENCIA', cabecalho.indexOf("'EQUIVALENCIA'") !== -1);
ok('CSV grava item.marca', /linhas\.push\(\[[\s\S]{0,400}item\.marca/.test(main));
ok('CSV grava item.equivalencia', /linhas\.push\(\[[\s\S]{0,400}item\.equivalencia/.test(main));
ok('CSV usa o codigo do item, nao o id interno', /linhas\.push\(\[\s*item\.descricao/.test(main));
ok('restauracao repassa uso', /uso: item\.uso/.test(main));
ok('restauracao repassa marca', /marca: item\.marca/.test(main));
ok('backup marcado como versao 3', /versao: 3,/.test(main));

console.log('');
console.log('  Cabecalho em uso agora:');
console.log('  ' + cabecalho.replace(/, /g, ' ; '));

/* ================= 2. sintaxe ================= */

console.log('');
console.log('=== 2. sintaxe dos arquivos ===');

const arquivos = [
  'src/main/main.js',
  'src/main/preload.js',
  'src/main/db/repositorio.js',
  'src/main/db/migracoes-v2.js',
  'src/main/db/migracoes-v3.js',
  'src/renderer/app.js'
];

for (const a of arquivos) {
  ok(a, sintaxe(a));
}

/* ================= 3. coluna e IPC ================= */

console.log('');
console.log('=== 3. coluna de equivalencia e IPC ===');

const app = ler('src/renderer/app.js') || '';
const preload = ler('src/main/preload.js') || '';
const html = ler('src/renderer/index.html') || '';

ok('app.js define abaTemEquivalencia', app.indexOf('function abaTemEquivalencia') !== -1);
ok('app.js define celulaEquivalencia', app.indexOf('function celulaEquivalencia') !== -1);
ok('app.js chama aplicarModoEquivalencia', app.indexOf('aplicarModoEquivalencia()') !== -1);
ok('preload expoe definirEquivalencia', preload.indexOf('definirEquivalencia') !== -1);
ok('index.html tem id="th-equiv"', html.indexOf('id="th-equiv"') !== -1);
ok('index.html tem o checkbox so-pendentes', html.indexOf('id="so-pendentes"') !== -1);

/* ================= 4. previas ================= */

console.log('');
console.log('=== 4. arquivos de previa ===');

const previaCsv = path.join(RAIZ, 'previa-exportacao.csv');
const previaJson = path.join(RAIZ, 'previa-backup.json');

if (fs.existsSync(previaCsv) && fs.statSync(previaCsv).size > 0) {
  const conteudo = fs.readFileSync(previaCsv, 'utf8').replace(/^\uFEFF/, '');
  const linhas = conteudo.split(/\r?\n/).filter(Boolean);

  ok('previa-exportacao.csv existe e tem conteudo', true, linhas.length + ' linhas');
  console.log('  Primeiras 3 linhas:');
  for (let i = 0; i < Math.min(3, linhas.length); i++) {
    console.log('    ' + linhas[i]);
  }
} else {
  aviso('previa-exportacao.csv existe e tem conteudo', false,
    'rode: node scripts\\testar-exportacao.js');
}

if (fs.existsSync(previaJson) && fs.statSync(previaJson).size > 0) {
  const texto = fs.readFileSync(previaJson, 'utf8');
  const temEquiv = texto.indexOf('"equivalencia"') !== -1;
  ok('previa-backup.json contem o campo equivalencia', temEquiv);
} else {
  aviso('previa-backup.json existe e tem conteudo', false,
    'rode: node scripts\\testar-exportacao.js');
}

/* ================= 5. o que o git vai levar ================= */

console.log('');
console.log('=== 5. arquivos que o git vai levar ===');

let status = '';

try {
  status = execSync('git status --porcelain', { cwd: RAIZ, encoding: 'utf8' });
} catch (e) {
  console.log('AVISO  nao consegui rodar git status');
  avisos++;
}

const listadas = status.split('\n').filter(function (l) { return l.trim(); });

const perigosos = listadas.filter(function (l) {
  const arquivo = l.slice(3).trim();
  if (/^package(-lock)?\.json$/.test(arquivo)) return false;
  return /\.(xlsx|xls|db|bak|log|wal|shm)$/i.test(arquivo)
    || /^previa-.*\.(csv|json)$/.test(arquivo)
    || /^estoque-equivalencia\.csv$/.test(arquivo);
});

console.log('  Arquivos com alteracao: ' + listadas.length);

if (perigosos.length) {
  console.log('');
  console.log('  ATENCAO: dados de estoque entrariam no commit:');
  for (const p of perigosos) console.log('    ' + p);
  avisos += perigosos.length;
} else {
  console.log('  Nenhum dado de estoque na lista.');
}

/* ================= veredito ================= */

console.log('');
console.log('================ VEREDITO ================');

if (falhas) {
  console.log('NAO COMMITE. ' + falhas + ' verificacao(oes) criticas falharam.');
  process.exit(1);
}

if (avisos) {
  console.log('Pode commitar depois de resolver ' + avisos + ' aviso(s) acima.');
  console.log('Os avisos nao quebram o app, mas escondem risco.');
  process.exit(0);
}

console.log('TUDO CERTO. Pode commitar.');
