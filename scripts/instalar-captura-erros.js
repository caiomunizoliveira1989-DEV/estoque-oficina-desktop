'use strict';

/*************************************************************
 * INSTALA CAPTURA DE ERROS NA INTERFACE
 * Arquivo: scripts/instalar-captura-erros.js
 *
 * Insere um script no index.html que mostra qualquer erro de
 * JavaScript numa faixa vermelha, e avisa se a inicializacao
 * nao terminar em 5 segundos.
 *
 * Idempotente: rodar duas vezes nao faz nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'renderer', 'index.html');

if (!fs.existsSync(CAMINHO)) {
  console.error('Nao encontrei: ' + CAMINHO);
  process.exit(1);
}

let html = fs.readFileSync(CAMINHO, 'utf8');

if (html.includes('captura-erros')) {
  console.log('Captura de erros ja instalada. Nada foi alterado.');
  process.exit(0);
}

const alvo = '<script src="app.js"';

if (!html.includes(alvo)) {
  console.error('Nao achei a tag <script src="app.js"... no index.html.');
  console.error('Me mande o index.html que eu adapto.');
  process.exit(1);
}

const bloco = [
  '  <script id="captura-erros">',
  '    (function () {',
  '      function faixa(texto) {',
  '        var el = document.getElementById("aviso-falha");',
  '',
  '        if (!el) {',
  '          el = document.createElement("div");',
  '          el.id = "aviso-falha";',
  '          el.style.cssText = [',
  '            "position:fixed", "top:0", "left:0", "right:0", "z-index:99999",',
  '            "padding:10px 14px", "background:#b91c1c", "color:#fff",',
  '            "font:13px/1.45 Segoe UI,system-ui,sans-serif", "white-space:pre-wrap"',
  '          ].join(";");',
  '          document.body.appendChild(el);',
  '        }',
  '',
  '        el.textContent = el.textContent',
  '          ? el.textContent + " | " + texto',
  '          : "Falha: " + texto;',
  '      }',
  '',
  '      window.addEventListener("error", function (e) {',
  '        faixa((e.message || "erro") + " [" + (e.filename || "?") + ":" + (e.lineno || "?") + "]");',
  '      });',
  '',
  '      window.addEventListener("unhandledrejection", function (e) {',
  '        var m = e.reason;',
  '        faixa("promessa rejeitada: " + (m && m.message ? m.message : String(m)));',
  '      });',
  '',
  '      window.addEventListener("DOMContentLoaded", function () {',
  '        setTimeout(function () {',
  '          var corpo = document.body.innerText || "";',
  '          if (corpo.indexOf("Carregando") >= 0) {',
  '            faixa("a interface ainda esta em Carregando apos 5s — a inicializacao nao terminou");',
  '          }',
  '        }, 5000);',
  '      });',
  '    })();',
  '  </script>',
  ''
].join('\n');

html = html.replace(alvo, bloco + '  ' + alvo);
fs.writeFileSync(CAMINHO, html, 'utf8');

console.log('Captura de erros instalada em src/renderer/index.html');
