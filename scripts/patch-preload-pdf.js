'use strict';

/*************************************************************
 * EXPOE auditoriaPdf E auditoriaImprimir NO PRELOAD
 * Arquivo: scripts/patch-preload-pdf.js
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'preload.js');
let t = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

if (t.indexOf('auditoriaPdf') !== -1) {
  console.log('Preload ja expoe PDF e impressao. Nada foi alterado.');
  process.exit(0);
}

const m = t.match(/\n([ \t]*)listarAuditoria:[^\n]*/);

if (!m) {
  console.error('Nao achei a linha listarAuditoria no preload.');
  console.error('Me mande o bloco do objeto estoque.');
  process.exit(1);
}

const recuo = m[1];

const novas = [
  m[0],
  '\n' + recuo + "auditoriaPdf: () => chamar('auditoria:pdf'),",
  '\n' + recuo + "auditoriaImprimir: () => chamar('auditoria:imprimir'),"
].join('');

fs.writeFileSync(CAMINHO, t.replace(m[0], novas), 'utf8');

const depois = fs.readFileSync(CAMINHO, 'utf8');

console.log((depois.indexOf('auditoriaPdf') !== -1 ? 'OK    ' : 'FALHA ') + 'auditoriaPdf');
console.log((depois.indexOf('auditoriaImprimir') !== -1 ? 'OK    ' : 'FALHA ') + 'auditoriaImprimir');
