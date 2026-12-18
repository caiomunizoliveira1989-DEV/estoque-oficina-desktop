'use strict';

/*************************************************************
 * TESTE DE EXPORTACAO E BACKUP
 * Arquivo: scripts/testar-exportacao.js
 *
 * Gera previa real do CSV e do backup a partir do banco e
 * confere o caminho de ida e volta num banco temporario.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const RAIZ = path.join(__dirname, '..');
const MAIN = path.join(RAIZ, 'src', 'main', 'main.js');
const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');

let falhas = 0;

function checar(nome, ok, detalhe) {
  console.log((ok ? 'OK    ' : 'FALHA ') + nome + (detalhe ? '  -> ' + detalhe : ''));
  if (!ok) falhas++;
}

function campo(v) {
  const bruto = v === null || v === undefined ? '' : String(v);
  return /[";\r\n]/.test(bruto) ? '"' + bruto.replace(/"/g, '""') + '"' : bruto;
}

/* ---------- cabecalho lido do proprio main.js ---------- */

const main = fs.readFileSync(MAIN, 'utf8').replace(/\r\n/g, '\n');
const mCab = main.match(/const linhas = (\[\[[^\]]*\]\]);/);

let cabecalho = null;

if (mCab) {
  try {
    const lido = JSON.parse(mCab[1].replace(/'/g, '"'));
    cabecalho = Array.isArray(lido[0]) ? lido[0] : lido;
  } catch (_) { cabecalho = null; }
}

console.log('=== cabecalho ===');
checar('cabecalho legivel no main.js', cabecalho !== null);
checar('cabecalho tem EQUIVALENCIA', cabecalho ? cabecalho.indexOf('EQUIVALENCIA') !== -1 : false);

if (!cabecalho) {
  console.log('');
  console.log('Nao consegui ler o cabecalho. Abortando.');
  process.exit(1);
}

console.log('  ' + cabecalho.join(' ; '));

/* ---------- previa do CSV ---------- */

const repo = abrirRepositorio(BANCO);
const itens = repo.listarItens({ incluirInativos: true });

const linhas = [cabecalho];

for (const i of itens) {
  linhas.push([
    i.descricao || i.id,
    i.saldo,
    i.marca || '',
    i.equivalencia || '',
    i.uso || '',
    i.unidade || '',
    i.estoque_minimo === undefined ? 0 : i.estoque_minimo
  ]);
}

const csv = '\uFEFF' + linhas.map(function (l) { return l.map(campo).join(';'); }).join('\r\n');
const destinoCsv = path.join(RAIZ, 'previa-exportacao.csv');

fs.writeFileSync(destinoCsv, csv, 'utf8');

console.log('');
console.log('=== CSV ===');
console.log('  arquivo: ' + destinoCsv);
console.log('  linhas: ' + itens.length);
console.log('  primeiras 3:');
for (let k = 0; k < Math.min(3, linhas.length); k++) {
  console.log('    ' + linhas[k].map(campo).join(' ; '));
}

checar('CSV gravado e nao vazio', fs.existsSync(destinoCsv) && fs.statSync(destinoCsv).size > 0);
checar('CSV tem uma linha por item', linhas.length === itens.length + 1);

const equivalenciasNoCsv = linhas.slice(1).filter(function (l) { return String(l[3]).trim(); }).length;

checar('CSV traz equivalencias preenchidas', equivalenciasNoCsv > 0, equivalenciasNoCsv + ' item(ns)');

/* ---------- previa do backup ---------- */

const backup = {
  formato: 'estoque-desktop',
  versao: 3,
  geradoEm: new Date().toISOString(),
  categorias: repo.listarCategorias(),
  itens: itens,
  movimentos: repo.ultimosMovimentos({ limite: 1000000 })
};

const destinoJson = path.join(RAIZ, 'previa-backup.json');
fs.writeFileSync(destinoJson, JSON.stringify(backup, null, 2), 'utf8');

console.log('');
console.log('=== BACKUP ===');
console.log('  arquivo: ' + destinoJson);
console.log('  itens: ' + itens.length);
console.log('  movimentos: ' + backup.movimentos.length);

checar('backup traz o campo equivalencia', itens.every(function (i) {
  return Object.prototype.hasOwnProperty.call(i, 'equivalencia');
}));

checar('backup traz o campo marca', itens.every(function (i) {
  return Object.prototype.hasOwnProperty.call(i, 'marca');
}));

checar('backup traz o campo uso', itens.every(function (i) {
  return Object.prototype.hasOwnProperty.call(i, 'uso');
}));

repo.fechar();

/* ---------- ida e volta no modelo ---------- */

console.log('');
console.log('=== ROUND-TRIP ===');

const temp = abrirRepositorio(':memory:');
temp.criarCategoria('Filtro de Teste');

const criado = temp.criarItem({
  categoria: 'Filtro de Teste',
  descricao: 'TESTE-1',
  marca: 'Wega',
  equivalencia: 'PSL158',
  uso: 'UNO, PALIO'
});

const lido = temp.buscarItem(criado.id);

checar('marca sobrevive', lido.marca === 'Wega', lido.marca);
checar('equivalencia sobrevive', lido.equivalencia === 'PSL158', lido.equivalencia);
checar('uso sobrevive', lido.uso === 'UNO, PALIO', lido.uso);

const tecnico = temp.criarItem({
  categoria: 'Filtro de Teste',
  descricao: 'AP7108',
  marca: 'Tecfil'
});

checar('regra Tecfil preenche sozinha', tecnico.equivalencia === 'AP7108', tecnico.equivalencia);

temp.fechar();

/* ---------- veredito ---------- */

console.log('');

if (falhas) {
  console.log('RESULTADO: ' + falhas + ' verificacao(oes) falharam.');
  process.exit(1);
}

console.log('RESULTADO: todas as verificacoes passaram.');
