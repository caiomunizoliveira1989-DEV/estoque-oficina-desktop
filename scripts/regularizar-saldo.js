'use strict';

/*************************************************************
 * REGULARIZA SALDO DE ITENS EXISTENTES
 * Arquivo: scripts/regularizar-saldo.js
 *
 * Lanca ENTRADA nos itens que ja existem no banco mas estao
 * com saldo zero, usando a quantidade das planilhas.
 *
 * Simulacao: node scripts/regularizar-saldo.js
 * Gravar:    node scripts/regularizar-saldo.js --aplicar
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

function lerArquivo(nome) {
  const caminho = path.join(RAIZ, nome);
  if (!fs.existsSync(caminho)) {
    console.error('Arquivo nao encontrado: ' + nome);
    process.exit(1);
  }

  const wb = XLSX.readFile(caminho);
  const saida = [];

  for (const aba of wb.SheetNames) {
    const matriz = XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, blankrows: false, defval: '' });
    if (matriz.length < 2) continue;

    const cab = matriz[0].map(chave);
    const cItem = cab.indexOf('ITEM');
    const cQtd = cab.indexOf('QUANTIDADE');
    if (cItem < 0 || cQtd < 0) continue;

    for (let i = 1; i < matriz.length; i++) {
      const linha = matriz[i] || [];
      const item = texto(linha[cItem]);
      if (!item) continue;

      const bruto = String(linha[cQtd] === null || linha[cQtd] === undefined ? '' : linha[cQtd]).replace(',', '.');
      const qtd = Number(bruto);
      if (!Number.isFinite(qtd) || qtd <= 0) continue;

      saida.push({ categoria: categoriaDe(aba), item: item, quantidade: qtd });
    }
  }

  return saida;
}

const grupos = new Map();

for (const nome of ARQUIVOS) {
  for (const l of lerArquivo(nome)) {
    const k = chave(l.categoria) + '|' + chave(l.item);
    const g = grupos.get(k);
    if (!g) grupos.set(k, { categoria: l.categoria, item: l.item, quantidade: l.quantidade });
    else g.quantidade = Math.max(g.quantidade, l.quantidade);
  }
}

const repo = abrirRepositorio(BANCO);
const porCategoria = new Map();

for (const i of repo.listarItens({ incluirInativos: true })) {
  porCategoria.set(chave(i.categoria) + '|' + chave(i.descricao), i);
}

let pendentes = 0;
let lancados = 0;
let unidades = 0;
const naoAchou = [];
const falhas = [];

for (const g of grupos.values()) {
  const alvo = porCategoria.get(chave(g.categoria) + '|' + chave(g.item));

  if (!alvo) { naoAchou.push(g.categoria + ' / ' + g.item); continue; }
  if (Number(alvo.saldo) !== 0) continue;

  pendentes++;

  if (!APLICAR) {
    console.log('ok   ' + alvo.id + ' | ' + g.categoria + ' | ' + g.item + ' -> +' + g.quantidade);
    continue;
  }

  try {
    repo.registrarPlano({
      idItem: alvo.id,
      tipo: 'ENTRADA',
      quantidade: g.quantidade,
      motivo: 'carga inicial'
    });
    lancados++;
    unidades += g.quantidade;
  } catch (erro) {
    falhas.push(alvo.id + ': ' + (erro.codigo || 'ERRO') + ' ' + erro.message);
  }
}

repo.fechar();

console.log('');
console.log('Itens com saldo zero a regularizar: ' + pendentes);
console.log('Lancados: ' + lancados);
console.log('Unidades: ' + unidades);
console.log('Nao encontrados no banco: ' + naoAchou.length);
for (const n of naoAchou) console.log('  ' + n);
console.log('Falhas: ' + falhas.length);
for (const f of falhas) console.log('  ' + f);

if (!APLICAR) console.log('\nSIMULACAO. Use --aplicar para gravar.');
