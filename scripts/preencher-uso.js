'use strict';

/*************************************************************
 * PREENCHE A COLUNA USO A PARTIR DAS PLANILHAS
 * Arquivo: scripts/preencher-uso.js
 *
 * Simulacao: node scripts/preencher-uso.js
 * Gravar:    node scripts/preencher-uso.js --aplicar
 *************************************************************/

const path = require('node:path');
const fs = require('node:fs');
const XLSX = require('xlsx');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const RAIZ = path.join(__dirname, '..');
const ARQUIVOS = ['controle-estoque-filtros.xlsx', 'ESTOQUE.xlsx'];
const APLICAR = process.argv.includes('--aplicar');
const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');

const MAPA_CATEGORIAS = {
  'FILTRO DE OLEO': 'Filtro de óleo',
  'FILTRO DE COMBUSTIVEL': 'Filtro de combustível',
  'FILTRO DE AR': 'Filtro de ar',
  'FILTRO SEDIMENTADOR': 'Filtro sedimentador',
  'FILTRO DESUMIDIFICADOR': 'Filtro desumidificador',
  'FILTRO SEPARADOR DE AGUA': 'Filtro separador de água',
  'OLEOS': 'Óleo lubrificante',
  'BATERIAS': 'Baterias'
};

function texto(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

function semAcento(v) {
  return texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function chave(v) {
  return semAcento(v).toUpperCase();
}

function categoriaDe(aba) {
  return MAPA_CATEGORIAS[chave(aba)] || texto(aba);
}

const usos = new Map();

for (const nome of ARQUIVOS) {
  const caminho = path.join(RAIZ, nome);

  if (!fs.existsSync(caminho)) {
    console.error('Arquivo nao encontrado: ' + nome);
    process.exit(1);
  }

  const wb = XLSX.readFile(caminho);

  for (const aba of wb.SheetNames) {
    const matriz = XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, blankrows: false, defval: '' });
    if (matriz.length < 2) continue;

    const cab = matriz[0].map(chave);
    const cItem = cab.indexOf('ITEM');
    const cUso = cab.indexOf('USO');
    if (cItem < 0 || cUso < 0) continue;

    for (let i = 1; i < matriz.length; i++) {
      const linha = matriz[i] || [];
      const item = texto(linha[cItem]);
      const uso = texto(linha[cUso]);
      if (!item || !uso) continue;

      const k = chave(categoriaDe(aba)) + '|' + chave(item);
      const atual = usos.get(k);

      if (!atual || uso.length > atual.length) usos.set(k, uso);
    }
  }
}

console.log('Combinacoes com uso preenchido: ' + usos.size);

const repo = abrirRepositorio(BANCO);
const itens = repo.listarItens({ incluirInativos: true });

let encontrados = 0;
let gravados = 0;
let semUso = 0;
const falhas = [];

for (const item of itens) {
  const k = chave(item.categoria) + '|' + chave(item.descricao);
  const uso = usos.get(k);

  if (!uso) { semUso++; continue; }

  encontrados++;

  if (!APLICAR) {
    console.log('ok   ' + item.id + ' | ' + item.descricao + ' -> ' + uso.slice(0, 60));
    continue;
  }

  try {
    repo.db.prepare('UPDATE itens SET uso = ?, atualizado_em = ? WHERE id = ?')
      .run(uso, new Date().toISOString(), item.id);
    gravados++;
  } catch (erro) {
    falhas.push(item.id + ': ' + erro.message);
  }
}

repo.fechar();

console.log('');
console.log('Itens no banco: ' + itens.length);
console.log('Com uso na planilha: ' + encontrados);
console.log('Gravados: ' + gravados);
console.log('Sem uso (normal: filtros sem aplicacao, oleos, bateria): ' + semUso);
console.log('Falhas: ' + falhas.length);
for (const f of falhas) console.log('  ' + f);

if (!APLICAR) console.log('\nSIMULACAO. Use --aplicar para gravar.');
