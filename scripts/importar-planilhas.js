'use strict';

const path = require('node:path');
const fs = require('node:fs');
const XLSX = require('xlsx');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const RAIZ = path.join(__dirname, '..');
const ARQUIVOS = ['controle-estoque-filtros.xlsx', 'ESTOQUE.xlsx'];
const APLICAR = process.argv.includes('--aplicar');
const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');

/* Mapa das abas das planilhas para as categorias do app. */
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

function semNota(v) {
  return texto(v).replace(/\(.*\)/g, ' ');
}

function ehTecfil(marca) {
  return semAcento(semNota(marca)).toUpperCase().replace(/[^A-Z]/g, '') === 'TECFIL';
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
    const cMarca = cab.indexOf('MARCA');
    if (cItem < 0 || cQtd < 0) continue;

    for (let i = 1; i < matriz.length; i++) {
      const linha = matriz[i] || [];
      const item = texto(linha[cItem]);
      if (!item) continue;

      const bruto = String(linha[cQtd] === null || linha[cQtd] === undefined ? '' : linha[cQtd]).replace(',', '.');
      const qtd = Number(bruto);
      if (!Number.isFinite(qtd) || qtd <= 0) continue;

      saida.push({
        categoria: categoriaDe(aba),
        item: item,
        marca: texto(cMarca >= 0 ? linha[cMarca] : ''),
        quantidade: qtd
      });
    }
  }

  return saida;
}

const grupos = new Map();

for (const nome of ARQUIVOS) {
  const lidas = lerArquivo(nome);
  console.log(nome + ': ' + lidas.length + ' linhas');

  for (const l of lidas) {
    const k = chave(l.categoria) + '|' + chave(l.item);
    const g = grupos.get(k);

    if (!g) {
      grupos.set(k, { categoria: l.categoria, item: l.item, marca: l.marca, quantidade: l.quantidade });
    } else {
      g.quantidade = Math.max(g.quantidade, l.quantidade);
      if (!g.marca && l.marca) g.marca = l.marca;
    }
  }
}

const lista = Array.from(grupos.values());
const porCategoria = new Map();

for (const g of lista) {
  if (!porCategoria.has(g.categoria)) porCategoria.set(g.categoria, { n: 0, un: 0 });
  const c = porCategoria.get(g.categoria);
  c.n += 1;
  c.un += g.quantidade;
}

console.log('');
console.log('Itens distintos: ' + lista.length);
console.log('Unidades: ' + lista.reduce((s, g) => s + g.quantidade, 0));
console.log('');

for (const [nome, c] of porCategoria) {
  console.log('  ' + nome + ' -> ' + c.n + ' itens, ' + c.un + ' unidades');
}

if (!APLICAR) {
  console.log('');
  console.log('SIMULACAO. Use --aplicar para gravar.');
  process.exit(0);
}

if (!fs.existsSync(BANCO)) {
  console.error('Banco nao encontrado: ' + BANCO);
  process.exit(1);
}

const repo = abrirRepositorio(BANCO);

const catsOk = new Set(repo.listarCategorias().map((c) => chave(c.nome)));
const jaExiste = new Set(
  repo.listarItens({ incluirInativos: true }).map((i) => chave(i.categoria) + '|' + chave(i.descricao))
);

let cats = 0;
let itens = 0;
let pulados = 0;
let unidades = 0;
const falhas = [];

for (const g of lista) {
  try {
    const kc = chave(g.categoria);

    if (!catsOk.has(kc)) {
      repo.criarCategoria(g.categoria);
      catsOk.add(kc);
      cats++;
    }

    const ki = kc + '|' + chave(g.item);

    if (jaExiste.has(ki)) {
      pulados++;
      continue;
    }

    const criado = repo.criarItem({
      categoria: g.categoria,
      descricao: g.item,
      marca: g.marca || null
    });

    repo.registrarPlano({
      idItem: criado.id,
      tipo: 'ENTRADA',
      quantidade: g.quantidade,
      motivo: 'carga inicial'
    });

    jaExiste.add(ki);
    itens++;
    unidades += g.quantidade;
  } catch (erro) {
    falhas.push(g.categoria + ' / ' + g.item + ': ' + (erro.codigo || 'ERRO') + ' ' + erro.message);
  }
}

repo.fechar();

console.log('');
console.log('--- RESULTADO ---');
console.log('Categorias criadas: ' + cats);
console.log('Itens criados: ' + itens);
console.log('Pulados (ja existiam): ' + pulados);
console.log('Unidades lancadas: ' + unidades);
console.log('Falhas: ' + falhas.length);
for (const f of falhas) console.log('  ' + f);
