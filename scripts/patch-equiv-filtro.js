'use strict';

/*************************************************************
 * PATCH — EQUIVALENCIA SOMENTE EM ABAS DE FILTRO
 * Arquivo: scripts/patch-equiv-filtro.js
 *
 * Abas com "filtro" no titulo exibem a coluna.
 * Oleo lubrificante, Baterias e PNEUS nao exibem.
 *
 * Normaliza CRLF para LF ao ler, entao as ancoras casam
 * mesmo em arquivo salvo pelo PowerShell.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const HTML = path.join(RAIZ, 'src', 'renderer', 'index.html');
const CSS = path.join(RAIZ, 'src', 'renderer', 'styles.css');
const APP = path.join(RAIZ, 'src', 'renderer', 'app.js');

function ler(caminho) {
  return fs.readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
}

function contar(texto, alvo) {
  return texto.split(alvo).length - 1;
}

let html = ler(HTML);
let css = ler(CSS);
let app = ler(APP);

const htmlInicial = html;
const cssInicial = css;
const appInicial = app;

const feitas = [];
const faltando = [];

/* ---------- index.html ---------- */

const thDe = '<th class="col-equiv">EQUIVAL';
const thPara = '<th class="col-equiv" id="th-equiv">EQUIVAL';

if (html.indexOf('id="th-equiv"') !== -1) {
  feitas.push('html: th ja tinha id');
} else {
  const n = contar(html, thDe);

  if (n !== 1) {
    faltando.push('html: <th class="col-equiv"> (achado ' + n + ')');
  } else {
    html = html.split(thDe).join(thPara);
    feitas.push('html: id="th-equiv" no cabecalho');
  }
}

const chkDe = '<label class="chk-pendentes"><input type="checkbox" id="so-pendentes" />';
const chkPara = '<label class="chk-pendentes" id="caixa-pendentes"><input type="checkbox" id="so-pendentes" />';

if (html.indexOf('id="caixa-pendentes"') !== -1) {
  feitas.push('html: filtro ja tinha id');
} else {
  const n = contar(html, chkDe);

  if (n !== 1) {
    faltando.push('html: label do filtro de pendentes (achado ' + n + ')');
  } else {
    html = html.split(chkDe).join(chkPara);
    feitas.push('html: id="caixa-pendentes" no filtro');
  }
}

/* ---------- styles.css ---------- */

if (css.indexOf('th[hidden]') !== -1) {
  feitas.push('css: regra de hidden ja existia');
} else {
  css += '\n/* celulas e rotulos controlados por hidden */\nth[hidden], label[hidden] { display: none !important; }\n';
  feitas.push('css: regra th[hidden], label[hidden]');
}

/* ---------- app.js ---------- */

const ancoras = [
  {
    nome: 'app: insercao das funcoes novas',
    de: [
      'function ehCategoriaFiltro(nome) {',
      "  return semAcento(nome).toUpperCase().indexOf('FILTRO') !== -1;",
      '}'
    ].join('\n'),
    para: [
      'function ehCategoriaFiltro(nome) {',
      "  return semAcento(nome).toUpperCase().indexOf('FILTRO') !== -1;",
      '}',
      '',
      '/* A coluna de equivalencia existe somente em abas de filtro. */',
      'function abaTemEquivalencia() {',
      '  return ehCategoriaFiltro(estado.categoria);',
      '}',
      '',
      '/* Mostra ou esconde o cabecalho e o filtro conforme a aba. */',
      'function aplicarModoEquivalencia() {',
      '  const tem = abaTemEquivalencia();',
      '',
      "  const th = id('th-equiv');",
      '  if (th) th.hidden = !tem;',
      '',
      "  const caixa = id('caixa-pendentes');",
      '  if (caixa) caixa.hidden = !tem;',
      '',
      '  if (!tem && estado.soPendentes) {',
      '    estado.soPendentes = false;',
      "    const chk = id('so-pendentes');",
      '    if (chk) chk.checked = false;',
      '  }',
      '}'
    ].join('\n')
  },
  {
    nome: 'app: chamada em carregarItens',
    de: [
      "  id('titulo-categoria').textContent = estado.categoria || 'Sem abas';",
      '  renderKpis();'
    ].join('\n'),
    para: [
      "  id('titulo-categoria').textContent = estado.categoria || 'Sem abas';",
      '  aplicarModoEquivalencia();',
      '  renderKpis();'
    ].join('\n')
  },
  {
    nome: 'app: filtro de pendentes',
    de: [
      '  if (estado.soPendentes) {',
      '    lista = lista.filter(function (i) {',
      "      return ehCategoriaFiltro(i.categoria) && !String(i.equivalencia || '').trim();",
      '    });',
      '  }'
    ].join('\n'),
    para: [
      '  if (estado.soPendentes && abaTemEquivalencia()) {',
      '    lista = lista.filter(function (i) {',
      "      return !String(i.equivalencia || '').trim();",
      '    });',
      '  }'
    ].join('\n')
  },
  {
    nome: 'app: colspan dinamico',
    de: '    td.colSpan = 6;',
    para: '    td.colSpan = abaTemEquivalencia() ? 6 : 5;'
  },
  {
    nome: 'app: celula condicional',
    de: [
      "    tr.appendChild(el('td', 'marca', item.marca || '-'));",
      '    tr.appendChild(celulaEquivalencia(item));',
      "    tr.appendChild(el('td', 'uso', item.uso || '-'));"
    ].join('\n'),
    para: [
      "    tr.appendChild(el('td', 'marca', item.marca || '-'));",
      '',
      '    if (abaTemEquivalencia()) {',
      '      tr.appendChild(celulaEquivalencia(item));',
      '    }',
      '',
      "    tr.appendChild(el('td', 'uso', item.uso || '-'));"
    ].join('\n')
  }
];

for (const a of ancoras) {
  const n = contar(app, a.de);

  if (n !== 1) {
    faltando.push(a.nome + ' (achado ' + n + ')');
    continue;
  }

  app = app.split(a.de).join(a.para);
  feitas.push(a.nome);
}

if (faltando.length) {
  console.error('ANCORAS FORA DO ESPERADO. Nada foi alterado:');
  for (const f of faltando) console.error('  ' + f);
  console.error('');
  console.error('Me mande o app.js atual e eu adapto o patch.');
  process.exit(1);
}

if (html !== htmlInicial) fs.writeFileSync(HTML, html, 'utf8');
if (css !== cssInicial) fs.writeFileSync(CSS, css, 'utf8');
if (app !== appInicial) fs.writeFileSync(APP, app, 'utf8');

console.log('Alteracoes aplicadas:');
for (const f of feitas) console.log('  ' + f);
