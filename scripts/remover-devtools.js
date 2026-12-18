'use strict';

/*************************************************************
 * REMOVE A ABERTURA AUTOMATICA DO DEVTOOLS
 * Arquivo: scripts/remover-devtools.js
 *
 * Remove a linha de diagnostico que abre o DevTools junto com
 * o app. Idempotente: se ja foi removida, nao faz nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'main.js');
let t = fs.readFileSync(CAMINHO, 'utf8');

const linhas = t.split(/\r?\n/);
const restantes = linhas.filter(function (linha) {
  return !/openDevTools\s*\(/.test(linha);
});

const removidas = linhas.length - restantes.length;

if (removidas === 0) {
  console.log('Nenhuma chamada a openDevTools encontrada. Nada foi alterado.');
  process.exit(0);
}

fs.writeFileSync(CAMINHO, restantes.join('\n'), 'utf8');

console.log('Linhas removidas: ' + removidas);
for (let i = 0; i < linhas.length; i++) {
  if (/openDevTools\s*\(/.test(linhas[i])) {
    console.log('  ' + linhas[i].trim());
  }
}
