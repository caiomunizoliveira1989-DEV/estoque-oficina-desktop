'use strict';

/*************************************************************
 * INSTALA A TELA DE AUDITORIA
 * Arquivo: scripts/instalar-auditoria.js
 *
 * 1. repositorio.js chama aplicarV4
 * 2. main.js registra o canal auditoria:listar
 * 3. preload.js expoe listarAuditoria
 * 4. index.html carrega auditoria.js
 * 5. styles.css ganha a tela e a regra de impressao
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

const ok = [];
const falhas = [];

function ler(rel) {
  const p = path.join(RAIZ, rel);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

function gravar(rel, texto) {
  fs.writeFileSync(path.join(RAIZ, rel), texto, 'utf8');
}

/* ============ 1. repositorio.js ============ */

let repo = ler('src/main/db/repositorio.js');

if (!repo) {
  falhas.push('repositorio.js nao encontrado');
} else if (repo.indexOf('aplicarV4') !== -1) {
  ok.push('repositorio: v4 ja ligada');
} else {
  const req = "const { aplicarV3 } = require('./migracoes-v3');";
  const chamada = '    aplicarV3(db);';

  if (repo.indexOf(req) === -1) {
    falhas.push('repositorio: require da v3 nao encontrado');
  } else if (repo.indexOf(chamada) === -1) {
    falhas.push('repositorio: chamada aplicarV3(db) nao encontrada');
  } else {
    repo = repo.replace(req, req + "\nconst { aplicarV4 } = require('./migracoes-v4');");
    repo = repo.replace(chamada, chamada + '\n    aplicarV4(db);');
    gravar('src/main/db/repositorio.js', repo);
    ok.push('repositorio: v4 ligada');
  }
}

/* ============ 2. main.js ============ */

let main = ler('src/main/main.js');

if (!main) {
  falhas.push('main.js nao encontrado');
} else if (main.indexOf('auditoria:listar') !== -1) {
  ok.push('main: canal ja registrado');
} else {
  const mRepo = main.match(/(?:const|let|var)\s+(\w+)\s*=\s*abrirRepositorio\s*\(/);
  const nomeRepo = mRepo ? mRepo[1] : null;

  if (!nomeRepo) {
    falhas.push('main: nao identifiquei a variavel do repositorio');
  } else if (main.indexOf('ipcMain.handle(') === -1) {
    falhas.push('main: nenhum ipcMain.handle encontrado');
  } else {
    const bloco = [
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
      "      sql += ' AND UPPER(tipo) IN (' + f.tipos.map(() => '?').join(', ') + ')';",
      '      for (const t of f.tipos) params.push(String(t).toUpperCase());',
      '    }',
      '',
      "    sql += ' ORDER BY data DESC, id DESC';",
      '',
      '    const limite = Number(f.limite);',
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

    const linhas = main.split('\n');
    const alvo = linhas.findIndex(function (l) { return l.indexOf('ipcMain.handle(') !== -1; });

    linhas.splice(alvo, 0, bloco);

    gravar('src/main/main.js', linhas.join('\n'));
    ok.push('main: canal auditoria:listar registrado (repo: ' + nomeRepo + ')');
  }
}

/* ============ 3. preload.js ============ */

let preload = ler('src/main/preload.js');

if (!preload) {
  falhas.push('preload.js nao encontrado');
} else if (preload.indexOf('listarAuditoria') !== -1) {
  ok.push('preload: listarAuditoria ja exposta');
} else {
  const m = preload.match(/\n([ \t]*)sair:\s*\(\)\s*=>/);

  if (!m) {
    falhas.push('preload: nao achei a entrada sair');
  } else {
    const recuo = m[1];
    const linha = '\n' + recuo + 'listarAuditoria: (filtro) => chamar(\'auditoria:listar\', filtro),';

    preload = preload.replace(m[0], linha + m[0]);
    gravar('src/main/preload.js', preload);
    ok.push('preload: listarAuditoria exposta');
  }
}

/* ============ 4. index.html ============ */

let html = ler('src/renderer/index.html');

if (!html) {
  falhas.push('index.html nao encontrado');
} else if (html.indexOf('auditoria.js') !== -1) {
  ok.push('html: auditoria.js ja carregado');
} else {
  const alvo = '<script src="app.js" defer></script>';

  if (html.indexOf(alvo) === -1) {
    falhas.push('html: tag do app.js nao encontrada');
  } else {
    html = html.replace(alvo, alvo + '\n  <script src="auditoria.js" defer></script>');
    gravar('src/renderer/index.html', html);
    ok.push('html: auditoria.js carregado');
  }
}

/* ============ 5. styles.css ============ */

let css = ler('src/renderer/styles.css');

if (!css) {
  falhas.push('styles.css nao encontrado');
} else if (css.indexOf('aud-tela') !== -1) {
  ok.push('css: estilos da auditoria ja presentes');
} else {
  const blocoCss = [
    '',
    '/* ---------- tela de auditoria ---------- */',
    '.aud-tela {',
    '  position: fixed; inset: 0; z-index: 9000;',
    '  display: flex; flex-direction: column;',
    '  background: #f8fafc; color: #0f172a;',
    '}',
    '.aud-tela[hidden] { display: none !important; }',
    '.aud-topo {',
    '  display: flex; align-items: center; gap: 12px;',
    '  padding: 12px 18px; background: #fff; border-bottom: 1px solid #e2e8f0;',
    '}',
    '.aud-titulo { margin: 0; font-size: 16px; }',
    '.aud-acoes { margin-left: auto; display: flex; gap: 8px; }',
    '.aud-filtros {',
    '  display: flex; gap: 22px; flex-wrap: wrap;',
    '  padding: 10px 18px; background: #fff; border-bottom: 1px solid #e2e8f0;',
    '}',
    '.aud-grupo { display: flex; align-items: center; gap: 6px; }',
    '.aud-grupo-rotulo {',
    '  font-size: 10px; text-transform: uppercase; letter-spacing: .05em;',
    '  color: #64748b; font-weight: 600;',
    '}',
    '.aud-chip {',
    '  padding: 5px 11px; font: inherit; font-size: 12px; cursor: pointer;',
    '  background: #fff; color: #334155;',
    '  border: 1px solid #cbd5e1; border-radius: 999px;',
    '}',
    '.aud-chip:hover { background: #f1f5f9; }',
    '.aud-chip.is-ativo { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    '.aud-resumo { padding: 8px 18px; font-size: 12px; color: #475569; }',
    '.aud-scroll { flex: 1 1 auto; overflow: auto; padding: 0 18px 18px; }',
    '.aud-tabela {',
    '  width: 100%; border-collapse: collapse; background: #fff; font-size: 12px;',
    '  table-layout: fixed;',
    '}',
    '.aud-tabela th, .aud-tabela td {',
    '  border: 1px solid #e2e8f0; padding: 6px 8px;',
    '  text-align: left; vertical-align: top; word-wrap: break-word;',
    '}',
    '.aud-tabela th {',
    '  background: #f1f5f9; color: #475569;',
    '  font-size: 10px; text-transform: uppercase; letter-spacing: .04em;',
    '  position: sticky; top: 0;',
    '}',
    '.aud-tabela td.num { text-align: right; }',
    '.aud-tag {',
    '  display: inline-block; padding: 1px 7px;',
    '  font-size: 10px; font-weight: 700; border-radius: 999px;',
    '}',
    '.aud-tag-entrada { background: #dcfce7; color: #166534; }',
    '.aud-tag-saida { background: #fee2e2; color: #991b1b; }',
    '.aud-tag-exclusao { background: #e2e8f0; color: #334155; }',
    '.aud-tag-cadastro { background: #dbeafe; color: #1e40af; }',
    '.aud-tag-edicao { background: #fef3c7; color: #92400e; }',
    '.aud-vazio { padding: 26px; text-align: center; color: #64748b; }',
    '',
    '/* ---------- impressao: paisagem, uma pagina ---------- */',
    '@page { size: A4 landscape; margin: 8mm; }',
    '',
    '@media print {',
    '  body { background: #fff !important; }',
    '  body > header, body > .subheader, body > .conteudo,',
    '  .aviso, .modal-overlay { display: none !important; }',
    '  .aud-tela {',
    '    position: static !important; inset: auto !important;',
    '    display: block !important; background: #fff !important;',
    '  }',
    '  .aud-topo, .aud-filtros, .aud-acoes { display: none !important; }',
    '  .aud-resumo {',
    '    padding: 0 0 2mm; font-size: 8pt; color: #000;',
    '  }',
    '  .aud-scroll { overflow: visible !important; padding: 0 !important; height: auto !important; }',
    '  .aud-tabela { font-size: var(--aud-fonte, 8px); width: 100%; table-layout: fixed; }',
    '  .aud-tabela thead { display: table-header-group; }',
    '  .aud-tabela th, .aud-tabela td {',
    '    padding: 1mm 1.4mm; border: 1px solid #999;',
    '    word-wrap: break-word; overflow-wrap: break-word;',
    '  }',
    '  .aud-tabela th { background: #eee !important; color: #000; font-size: 1em; }',
    '  .aud-tabela tr { page-break-inside: avoid; }',
    '  .aud-tag {',
    '    padding: 0; border-radius: 0; background: none !important;',
    '    color: #000 !important; font-weight: 700;',
    '  }',
    '}',
    ''
  ].join('\n');

  gravar('src/renderer/styles.css', css + blocoCss);
  ok.push('css: tela e impressao adicionadas');
}

/* ============ relatorio ============ */

console.log('--- ALTERACOES ---');
for (const l of ok) console.log('  ' + l);

if (falhas.length) {
  console.log('');
  console.log('--- FALHAS ---');
  for (const l of falhas) console.log('  ' + l);
  console.log('');
  console.log('Nao rode o app ainda. Me mande esta saida.');
  process.exit(1);
}

console.log('');
console.log('Tudo instalado.');
