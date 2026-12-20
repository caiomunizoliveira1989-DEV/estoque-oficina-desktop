'use strict';

/*************************************************************
 * CSS DA PREVIA DE IMPRESSAO
 * Arquivo: scripts/patch-css-previa.js
 *
 * 1. Troca a margem de @page de 8mm para 0 (a folha tem
 *    padding proprio de 8mm).
 * 2. Adiciona os estilos da folha A4 paisagem e do modo
 *    "aud-imprimindo".
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'renderer', 'styles.css');
let css = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

if (css.indexOf('.aud-previa') !== -1) {
  console.log('Estilos da previa ja presentes. Nada foi alterado.');
  process.exit(0);
}

/* margem zero em @page */
const antes = '@page { size: A4 landscape; margin: 8mm; }';
const depois = '@page { size: A4 landscape; margin: 0; }';

if (css.indexOf(antes) === -1) {
  console.log('AVISO: @page com margin 8mm nao encontrado; mantendo como esta.');
} else {
  css = css.replace(antes, depois);
  console.log('OK    @page margin 8mm -> 0');
}

const bloco = [
  '',
  '/* ---------- previa de impressao ---------- */',
  '.aud-previa {',
  '  position: fixed; inset: 0; z-index: 9500;',
  '  display: flex; flex-direction: column; background: #334155;',
  '}',
  '.aud-previa[hidden] { display: none !important; }',
  '',
  '.aud-previa-topo {',
  '  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;',
  '  padding: 10px 16px; background: #1e293b; color: #e2e8f0;',
  '}',
  '.aud-previa-titulo { margin: 0; font-size: 13px; color: #e2e8f0; }',
  '.aud-previa-topo .aud-acoes { margin-left: auto; display: flex; gap: 6px; }',
  '.aud-previa-topo .btn-sm { padding: 3px 9px; min-width: 30px; }',
  '.aud-previa-status { flex: 1 0 100%; font-size: 11px; color: #94a3b8; }',
  '',
  '.aud-previa-area {',
  '  flex: 1 1 auto; overflow: auto; padding: 22px;',
  '  display: flex; flex-direction: column; align-items: center; gap: 22px;',
  '}',
  '',
  '.aud-folha-wrap {',
  '  width: calc(297mm * var(--aud-zoom, 1));',
  '  height: calc(210mm * var(--aud-zoom, 1));',
  '  flex: 0 0 auto; overflow: hidden;',
  '}',
  '',
  '.aud-folha {',
  '  width: 297mm; height: 210mm; padding: 8mm; box-sizing: border-box;',
  '  background: #fff; color: #111; display: flex; flex-direction: column;',
  '  transform: scale(var(--aud-zoom, 1)); transform-origin: 0 0;',
  '  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.4);',
  '  font-family: "Segoe UI", system-ui, sans-serif;',
  '}',
  '',
  '.aud-folha-topo { border-bottom: 1.1pt solid #111; padding-bottom: 2mm; margin-bottom: 2mm; }',
  '.aud-folha-topo h3 { margin: 0; font-size: 12pt; }',
  '.aud-folha-topo p { margin: 0.8mm 0 0; font-size: 7.5pt; color: #333; }',
  '',
  '.aud-folha-corpo { flex: 1 1 auto; overflow: hidden; }',
  '',
  '.aud-folha-tabela { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7pt; }',
  '.aud-folha-tabela th,',
  '.aud-folha-tabela td {',
  '  border: 0.4pt solid #8a8a8a; padding: 0.8mm 1mm;',
  '  vertical-align: top; text-align: left;',
  '  word-wrap: break-word; overflow-wrap: break-word;',
  '}',
  '.aud-folha-tabela th {',
  '  background: #e8e8e8; font-size: 6.4pt;',
  '  text-transform: uppercase; letter-spacing: 0.02em;',
  '}',
  '.aud-folha-tabela td.num { text-align: right; }',
  '',
  '.aud-folha-pe {',
  '  margin-top: auto; padding-top: 1.6mm; border-top: 0.4pt solid #bbbbbb;',
  '  display: flex; justify-content: space-between;',
  '  font-size: 6.4pt; color: #444;',
  '}',
  '',
  '/* ---------- impressao: apenas as folhas ---------- */',
  '@media print {',
  '  body.aud-imprimindo > header,',
  '  body.aud-imprimindo > .subheader,',
  '  body.aud-imprimindo > .conteudo,',
  '  body.aud-imprimindo > .aud-tela,',
  '  body.aud-imprimindo > .aviso,',
  '  body.aud-imprimindo > .modal-overlay { display: none !important; }',
  '',
  '  body.aud-imprimindo .aud-previa {',
  '    position: static !important; display: block !important;',
  '    background: #fff !important;',
  '  }',
  '  body.aud-imprimindo .aud-previa-topo { display: none !important; }',
  '  body.aud-imprimindo .aud-previa-area {',
  '    display: block !important; overflow: visible !important;',
  '    padding: 0 !important; background: #fff !important;',
  '  }',
  '  body.aud-imprimindo .aud-folha-wrap {',
  '    width: 297mm !important; height: 210mm !important;',
  '    overflow: visible !important;',
  '  }',
  '  body.aud-imprimindo .aud-folha {',
  '    transform: none !important; box-shadow: none !important;',
  '    page-break-after: always; break-after: page;',
  '  }',
  '  body.aud-imprimindo .aud-folha-wrap:last-child .aud-folha {',
  '    page-break-after: auto; break-after: auto;',
  '  }',
  '}',
  ''
].join('\n');

fs.writeFileSync(CAMINHO, css + bloco, 'utf8');
console.log('OK    estilos da previa adicionados');
