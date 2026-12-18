const fs = require('node:fs');
const path = require('node:path');

const raiz = 'C:/Users/junioremsj/Desktop/estoque-desktop';

const pares = [
  ['Lancar saida',   'Lançar saída'],
  ['Lancar Saida',   'Lançar Saída'],
  ['Lancar Saída',   'Lançar Saída'],
  ['Lançar saida',   'Lançar saída'],
  ['Lancar entrada', 'Lançar entrada'],
  ['Lancar Entrada', 'Lançar Entrada'],
  ['LANCAR SAIDA',   'LANÇAR SAÍDA'],
  ['LANCAR ENTRADA', 'LANÇAR ENTRADA'],
  ['lancar saida',   'lançar saída'],
  ['lancar entrada', 'lançar entrada'],
  ['>Lancar saida<', '>Lançar saída<'],
  ['>Lancar entrada<', '>Lançar entrada<'],
  ['>Lancar<',       '>Lançar<'],
  ['>LANCAR<',       '>LANÇAR<']
];

const arquivos = [];
for (const nome of ['index.html', 'app.js', 'styles.css', 'preload.js', 'main.js']) {
  const p = path.join(raiz, nome);
  if (fs.existsSync(p)) arquivos.push(p);
}
const dirScripts = path.join(raiz, 'scripts');
if (fs.existsSync(dirScripts)) {
  for (const nome of fs.readdirSync(dirScripts)) {
    if (nome.endsWith('.js') && nome !== 'corrigir-acentos.js') {
      arquivos.push(path.join(dirScripts, nome));
    }
  }
}

let totalGeral = 0;

for (const arquivo of arquivos) {
  if (path.basename(arquivo) === 'corrigir-acentos.js') continue;

  let texto = fs.readFileSync(arquivo, 'utf8');
  const original = texto;
  const resumo = [];
  let total = 0;

  for (const [de, para] of pares) {
    const partes = texto.split(de);
    if (partes.length > 1) {
      resumo.push(`   "${de}" -> ${partes.length - 1}x`);
      total += partes.length - 1;
      texto = partes.join(para);
    }
  }

  if (texto !== original) {
    fs.writeFileSync(arquivo, texto, 'utf8');
  }

  totalGeral += total;
  console.log(`${path.basename(arquivo)}: ${total} correcao(oes)`);
  for (const linha of resumo) console.log(linha);
}

console.log(`TOTAL DE CORRECOES: ${totalGeral}`);

console.log('');
console.log('--- CONFERENCIA: linhas que ainda tem Lancar / saida / Saida ---');
let restantes = 0;
for (const arquivo of arquivos) {
  if (path.basename(arquivo) === 'corrigir-acentos.js') continue;
  const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/);
  linhas.forEach((linha, i) => {
    if (/Lancar|LANCAR|saida|Saida|SAIDA/.test(linha)) {
      restantes += 1;
      console.log(`${path.basename(arquivo)}:${i + 1}: ${linha.trim().slice(0, 180)}`);
    }
  });
}
console.log(`LINHAS RESTANTES: ${restantes}`);