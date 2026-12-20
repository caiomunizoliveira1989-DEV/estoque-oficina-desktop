'use strict';

/*************************************************************
 * REGISTRA O CANAL auditoria:listar NO main.js
 * Arquivo: scripts/patch-auditoria-main.js
 *
 * Detecta o nome da variavel do repositorio por varias pistas
 * diferentes, porque o main.js pode atribuir sem declarar.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'main.js');
let t = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

if (t.indexOf('auditoria:listar') !== -1) {
  console.log('Canal ja registrado. Nada foi alterado.');
  process.exit(0);
}

/* ---------- 1. descobrir o nome da variavel ---------- */

const estrategias = [
  { nome: 'declaracao com abrirRepositorio', re: /(?:const|let|var)\s+(\w+)\s*=\s*abrirRepositorio\s*\(/ },
  { nome: 'atribuicao com abrirRepositorio', re: /(\w+)\s*=\s*abrirRepositorio\s*\(/ },
  { nome: 'chamada a listarCategorias', re: /(\w+)\.listarCategorias\s*\(/ },
  { nome: 'chamada a listarItens', re: /(\w+)\.listarItens\s*\(/ },
  { nome: 'chamada a saldoDoItem', re: /(\w+)\.saldoDoItem\s*\(/ },
  { nome: 'acesso direto a .db.prepare', re: /(\w+)\.db\.prepare\s*\(/ }
];

let nomeRepo = null;
let origem = null;

for (const e of estrategias) {
  const m = t.match(e.re);

  if (m && m[1] && m[1] !== 'this' && m[1] !== 'module') {
    nomeRepo = m[1];
    origem = e.nome;
    break;
  }
}

if (!nomeRepo) {
  console.error('Nao consegui identificar a variavel do repositorio.');
  console.error('');
  console.error('Linhas que mencionam abrirRepositorio ou ipcMain.handle:');

  t.split('\n').forEach(function (l, i) {
    if (/abrirRepositorio|ipcMain\.handle/.test(l)) {
      console.error('  ' + (i + 1) + ': ' + l.trim());
    }
  });

  console.error('');
  console.error('Cole essas linhas aqui e eu ajusto o patch.');
  process.exit(1);
}

console.log('Variavel do repositorio: ' + nomeRepo + '  (pista: ' + origem + ')');

/* ---------- 2. montar o handler ---------- */

const bloco = [
  '/* ---------- auditoria ---------- */',
  '',
  "ipcMain.handle('auditoria:listar', (evento, filtro) => {",
  '  try {',
  '    const f = filtro || {};',
  '    const params = [];',
  '',
  "    let sql = 'SELECT id, data, categoria, descricao, marca, equivalencia, uso, ' +",
  "              'tipo, quantidade, motivo, responsavel, detalhe ' +",
  "              'FROM auditoria WHERE 1 = 1';",
  '',
  '    if (f.de) {',
  "      sql += ' AND date(data) >= date(?)';",
  '      params.push(String(f.de));',
  '    }',
  '',
  '    if (f.ate) {',
  "      sql += ' AND date(data) <= date(?)';",
  '      params.push(String(f.ate));',
  '    }',
  '',
  '    if (Array.isArray(f.tipos) && f.tipos.length) {',
  "      sql += ' AND UPPER(tipo) IN (' + f.tipos.map(function () { return '?'; }).join(', ') + ')';",
  '      for (const tipo of f.tipos) params.push(String(tipo).toUpperCase());',
  '    }',
  '',
  "    sql += ' ORDER BY data DESC, id DESC';",
  '',
  '    const limite = Number(f.limite);',
  '',
  '    if (Number.isFinite(limite) && limite > 0) {',
  "      sql += ' LIMIT ' + Math.floor(limite);",
  '    }',
  '',
  '    const linhas = ' + nomeRepo + '.db.prepare(sql).all(...params);',
  '',
  '    return { ok: true, dados: linhas };',
  '  } catch (erro) {',
  "    return { ok: false, erro: { codigo: 'AUDITORIA', mensagem: erro.message } };",
  '  }',
  '});',
  '',
  ''
].join('\n');

/* ---------- 3. inserir antes do primeiro ipcMain.handle ---------- */

const linhas = t.split('\n');
const alvo = linhas.findIndex(function (l) { return l.indexOf('ipcMain.handle(') !== -1; });

if (alvo === -1) {
  console.error('Nenhum ipcMain.handle encontrado no main.js.');
  process.exit(1);
}

linhas.splice(alvo, 0, bloco);

fs.writeFileSync(CAMINHO, linhas.join('\n'), 'utf8');

/* ---------- 4. conferir ---------- */

const depois = fs.readFileSync(CAMINHO, 'utf8');

const checagens = [
  ['canal auditoria:listar registrado', depois.indexOf('auditoria:listar') !== -1],
  ['handler le da tabela auditoria', depois.indexOf('FROM auditoria') !== -1],
  ['handler usa ' + nomeRepo, depois.indexOf(nomeRepo + '.db.prepare') !== -1]
];

console.log('');

let falhou = 0;

for (const c of checagens) {
  console.log((c[1] ? 'OK    ' : 'FALHA ') + c[0]);
  if (!c[1]) falhou++;
}

if (falhou) {
  console.log('');
  console.log('Algo saiu errado. Me mande esta saida.');
  process.exit(1);
}

console.log('');
console.log('main.js atualizado. Linha inserida: ' + (alvo + 1));
