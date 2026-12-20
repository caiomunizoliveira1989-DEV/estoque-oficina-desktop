'use strict';

/*************************************************************
 * ESTILO DAS CAIXAS DE SELECAO DA AUDITORIA
 * Arquivo: scripts/patch-css-auditoria.js
 *
 * Idempotente: se .aud-select ja existe, nao faz nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'renderer', 'styles.css');
let css = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

if (css.indexOf('.aud-select') !== -1) {
  console.log('Estilos das caixas ja presentes. Nada foi alterado.');
  process.exit(0);
}

const bloco = [
  '',
  '/* ---------- caixas de selecao da auditoria ---------- */',
  '.aud-select {',
  '  min-width: 152px; padding: 5px 8px;',
  '  font: inherit; font-size: 12px; color: #334155;',
  '  background: #fff; cursor: pointer;',
  '  border: 1px solid #cbd5e1; border-radius: 6px;',
  '}',
  '.aud-select:hover { border-color: #94a3b8; }',
  '.aud-select:focus { outline: 2px solid rgba(37, 99, 235, 0.35); outline-offset: -1px; }',
  ''
].join('\n');

fs.writeFileSync(CAMINHO, css + bloco, 'utf8');
console.log('Estilos das caixas adicionados.');
