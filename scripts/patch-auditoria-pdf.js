'use strict';

/*************************************************************
 * PDF E IMPRESSAO DA AUDITORIA
 * Arquivo: scripts/patch-auditoria-pdf.js
 *
 * Registra dois canais:
 *   auditoria:pdf       -> printToPDF + dialogo de salvar
 *   auditoria:imprimir  -> dialogo de impressao do sistema
 *
 * Ambos usam A4 paisagem, fundo ligado e margem zero, porque
 * a folha ja tem padding proprio de 8mm.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', 'src', 'main', 'main.js');
let t = fs.readFileSync(CAMINHO, 'utf8').replace(/\r\n/g, '\n');

if (t.indexOf('auditoria:pdf') !== -1) {
  console.log('Canais de PDF e impressao ja registrados. Nada foi alterado.');
  process.exit(0);
}

/* dependencias necessarias */

const precisa = [];

if (!/require\(['"]electron['"]\)/.test(t)) precisa.push("require('electron')");
if (!/\bdialog\b/.test(t)) precisa.push('dialog');
if (!/\bipcMain\b/.test(t)) precisa.push('ipcMain');
if (!/require\(['"]node:fs['"]\)|require\(['"]fs['"]\)/.test(t)) precisa.push("require('node:fs')");

if (!/\bdialog\b/.test(t) || !/\bipcMain\b/.test(t)) {
  console.error('O main.js nao expoe dialog/ipcMain no destructuring do electron.');
  console.error('Abra o topo do main.js e me mande a linha require(electron).');
  process.exit(1);
}

const temFs = /require\(['"]node:fs['"]\)|require\(['"]fs['"]\)/.test(t);

const bloco = [
  '/* ---------- auditoria: pdf e impressao ---------- */',
  '',
  "ipcMain.handle('auditoria:pdf', async (evento) => {",
  '  try {',
  "    const data = new Date().toISOString().slice(0, 10);",
  '',
  '    const escolha = await dialog.showSaveDialog({',
  "      title: 'Salvar auditoria em PDF',",
  "      defaultPath: 'auditoria-' + data + '.pdf',",
  "      filters: [{ name: 'PDF', extensions: ['pdf'] }]",
  '    });',
  '',
  '    if (escolha.canceled || !escolha.filePath) {',
  '      return { ok: true, dados: { salvo: false } };',
  '    }',
  '',
  '    const pdf = await evento.sender.printToPDF({',
  '      landscape: true,',
  "      pageSize: 'A4',",
  '      printBackground: true,',
  "      margins: { marginType: 'none' }",
  '    });',
  '',
  '    fs.writeFileSync(escolha.filePath, pdf);',
  '',
  '    return { ok: true, dados: { salvo: true, caminho: escolha.filePath } };',
  '  } catch (erro) {',
  "    return { ok: false, erro: { codigo: 'PDF', mensagem: erro.message } };",
  '  }',
  '});',
  '',
  "ipcMain.handle('auditoria:imprimir', async (evento) => {",
  '  return new Promise(function (resolver) {',
  '    evento.sender.print({',
  '      silent: false,',
  '      printBackground: true,',
  '      landscape: true,',
  "      pageSize: 'A4',",
  "      margins: { marginType: 'none' }",
  '    }, function (sucesso, motivo) {',
  '      if (sucesso) {',
  '        resolver({ ok: true, dados: { impresso: true } });',
  '      } else {',
  "        resolver({ ok: false, erro: { codigo: 'IMPRESSAO', mensagem: String(motivo || 'cancelada') } });",
  '      }',
  '    });',
  '  });',
  '});',
  '',
  ''
].join('\n');

let conteudo = t;

if (!temFs) {
  const m = conteudo.match(/require\(['"]electron['"]\);?/);
  if (m) conteudo = conteudo.replace(m[0], m[0] + "\nconst fs = require('node:fs');");
}

const linhas = conteudo.split('\n');
const alvo = linhas.findIndex(function (l) { return l.indexOf('ipcMain.handle(') !== -1; });

if (alvo === -1) {
  console.error('Nenhum ipcMain.handle encontrado no main.js.');
  process.exit(1);
}

linhas.splice(alvo, 0, bloco);

fs.writeFileSync(CAMINHO, linhas.join('\n'), 'utf8');

const depois = fs.readFileSync(CAMINHO, 'utf8');

const checagens = [
  ['canal auditoria:pdf', depois.indexOf('auditoria:pdf') !== -1],
  ['canal auditoria:imprimir', depois.indexOf('auditoria:imprimir') !== -1],
  ['printToPDF em paisagem', /printToPDF\(\{[\s\S]{0,200}landscape: true/.test(depois)],
  ['print do sistema', /sender\.print\(\{/.test(depois)]
];

console.log('');
let falhou = 0;

for (const c of checagens) {
  console.log((c[1] ? 'OK    ' : 'FALHA ') + c[0]);
  if (!c[1]) falhou++;
}

if (falhou) {
  console.log('');
  console.log('Me mande esta saida.');
  process.exit(1);
}

console.log('');
console.log('main.js atualizado.');
