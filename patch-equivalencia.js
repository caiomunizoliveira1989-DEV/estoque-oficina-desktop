const fs = require('fs');
const APP = 'src/renderer/app.js';
const PRE = 'src/main/preload.js';
const MAIN = 'src/main/main.js';

let mudou = 0;
let falhou = 0;
function ler(p) { return fs.readFileSync(p, 'utf8'); }
function aplicar(arquivo, titulo, fn) {
  const antes = ler(arquivo);
  const depois = fn(antes);
  if (depois === antes) {
    console.log('  [--] ' + titulo);
    falhou += 1;
    return;
  }
  fs.writeFileSync(arquivo, depois, 'utf8');
  mudou += 1;
  console.log('  [ok] ' + titulo);
}
function removerFuncao(s, nome) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + nome + '\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}\\r?\\n', 'm');
  return s.replace(re, '');
}
function cortar(s, inicio, fim, substituto) {
  const i = s.indexOf(inicio);
  if (i < 0) return s;
  const j = s.indexOf(fim, i);
  if (j < 0) return s;
  return s.slice(0, i) + (substituto || '') + s.slice(j);
}

console.log('--- app.js ---');

aplicar(APP, 'estado sem soPendentes e ultimaEquivalencia', (s) => s.replace(
  /const estado = \{[\s\S]*?\n\};/,
  "const estado = {\n  categorias: [],\n  categoria: null,\n  itens: [],\n  busca: '',\n  importando: false\n};"
));

aplicar(APP, 'remove ehCategoriaFiltro', (s) => removerFuncao(s, 'ehCategoriaFiltro'));
aplicar(APP, 'remove abaTemEquivalencia', (s) => removerFuncao(s, 'abaTemEquivalencia'));
aplicar(APP, 'remove celulaEquivalencia', (s) => removerFuncao(s, 'celulaEquivalencia'));
aplicar(APP, 'remove salvarEquivalencia', (s) => removerFuncao(s, 'salvarEquivalencia'));

aplicar(APP, 'aplicarModoEquivalencia -> ocultarResquiciosEquivalencia', (s) => {
  let r = removerFuncao(s, 'aplicarModoEquivalencia');
  if (r === s) return s;
  r = r.replace('async function pedir(promessa) {',
    "function ocultarResquiciosEquivalencia() {\n" +
    "  const th = id('th-equiv');\n" +
    "  if (th) th.hidden = true;\n" +
    "  const caixa = id('caixa-pendentes');\n" +
    "  if (caixa) caixa.hidden = true;\n" +
    "  const chk = id('so-pendentes');\n" +
    "  if (chk) {\n" +
    "    chk.checked = false;\n" +
    "    const bloco = chk.closest('label') || chk.parentElement;\n" +
    "    if (bloco) bloco.hidden = true;\n" +
    "  }\n" +
    "}\n\nasync function pedir(promessa) {");
  return r.replace(/aplicarModoEquivalencia\(\);/g, 'ocultarResquiciosEquivalencia();');
});

aplicar(APP, 'itensVisiveis sem filtro de pendentes', (s) => cortar(
  s,
  '  if (estado.soPendentes && abaTemEquivalencia()) {',
  '  const termo = estado.busca.trim().toLowerCase();'
));

aplicar(APP, 'renderTabela: 5 colunas e sem celula de equivalencia', (s) => {
  let r = s.replace('const colunas = abaTemEquivalencia() ? 6 : 5;', 'const colunas = 5;');
  if (r === s) return s;
  r = r.replace(/\n    if \(estado\.soPendentes && abaTemEquivalencia\(\)\) \{[\s\S]*?\n    \} else if \(estado\.busca\) \{/, '\n    if (estado.busca) {');
  r = r.replace(/\n    if \(abaTemEquivalencia\(\)\) \{\r?\n      tr\.appendChild\(celulaEquivalencia\(item\)\);\r?\n    \}/, '');
  return r;
});

aplicar(APP, 'liga eventos: remove bloco do botao OK', (s) => cortar(
  s,
  "    const salvar = e.target.closest('[data-equiv-salvar]');",
  "    const alvo = e.target.closest('[data-action]');"
));

aplicar(APP, 'liga eventos: remove teclado do campo equiv', (s) => cortar(
  s,
  "  const corpo = id('corpo-tabela');",
  "  const abas = document.querySelector('.tabs');"
));

aplicar(APP, 'liga eventos: remove checkbox so-pendentes', (s) => cortar(
  s,
  "  const pendentes = id('so-pendentes');",
  'async function iniciar()',
  '}\n\n'
));

aplicar(APP, 'modal: remove campo Equivalencia', (s) => s.replace(
  /\n      \{ nome: 'equivalencia'[^\n]*\n/g, '\n'
));

aplicar(APP, 'payloads: remove chave equivalencia', (s) => s.replace(
  /\n\s*equivalencia: v\.equivalencia,/g, ''
));

aplicar(APP, 'acaoNovoItem: remove ultimaEquivalencia', (s) => {
  let r = s.replace(/\n\s*estado\.ultimaEquivalencia = criado\.equivalencia \|\| '';/, '');
  if (r === s) return s;
  return cortar(
    r,
    '  const eq = estado.ultimaEquivalencia;',
    '  await atualizarTudo();',
    "  avisar('Item ' + String(ok.codigo).trim() + ' cadastrado.');\n"
  );
});

console.log('--- preload.js ---');

aplicar(PRE, 'remove comentario de equivalencia', (s) => s.replace(
  /\n[^\n]*\/\*[^\n]*equivalencia[^\n]*\*\/[^\n]*/gi, ''
));
aplicar(PRE, 'remove definirEquivalencia', (s) => s.replace(
  /\n[^\n]*definirEquivalencia[^\n]*/g, ''
));
aplicar(PRE, 'remove pendentesDeEquivalencia', (s) => s.replace(
  /\n[^\n]*pendentesDeEquivalencia[^\n]*/g, ''
));

console.log('--- main.js ---');

aplicar(MAIN, 'remove ipc itens:equivalencia', (s) => {
  let r = s.replace(
    /\n  ipcMain\.handle\('itens:equivalencia:definir',[\s\S]*?repositorio\.atualizarEquivalencia\(idItem, valor\)\)\);/,
    ''
  );
  if (r === s) return s;
  return r.replace(
    /\n  ipcMain\.handle\('itens:equivalencia:pendentes',[\s\S]*?pendentesDeEquivalencia\(filtro \|\| \{\}\)\)\);/,
    ''
  );
});

aplicar(MAIN, 'csv: remove coluna EQUIVALENCIA', (s) => {
  let r = s.replace(", 'EQUIVALENCIA'", '');
  if (r === s) return s;
  return r.replace(/\n\s*item\.equivalencia \|\| '',/g, '');
});

aplicar(MAIN, 'backup e mesclagem: remove chave equivalencia', (s) => s.replace(
  /\n\s*equivalencia: item\.equivalencia,/g, ''
));

aplicar(MAIN, 'mesclagem: remove equivalencia do plano', (s) => s.replace(
  /\n\s*equivalencia: linha\.equivalencia \|\| '',/g, ''
));

aplicar(MAIN, 'colunas aceitas: remove equivalencia', (s) => s.replace(
  /\n\s*equivalencia: \['equivalencia'[^\n]*/g, ''
));

aplicar(MAIN, 'leitor CSV: remove mapeamento de equivalencia', (s) => s.replace(
  /\n\s*equivalencia: mapa\.equivalencia === undefined \? '' : lerTexto\(colunas\[mapa\.equivalencia\]\),/g, ''
));

aplicar(MAIN, 'leitor JSON: remove equivalencia', (s) => s.replace(
  /\n\s*equivalencia: lerTexto\(item\.equivalencia \|\| item\['equivalência'\]\),/g, ''
));

console.log('');
console.log('alteracoes aplicadas: ' + mudou + ' | nao encontradas: ' + falhou);