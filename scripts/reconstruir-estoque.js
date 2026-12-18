'use strict';

/*************************************************************
 * RECONSTRUCAO DO ESTOQUE — v2 (corrigida)
 * Arquivo: scripts/reconstruir-estoque.js
 *
 * Corrige o erro da v1: a comparacao de categorias agora e
 * EXATA. O SQLite COLLATE NOCASE nao iguala "O" com "Ó",
 * entao "FILTRO DE OLEO" e "Filtro de óleo" sao categorias
 * diferentes e precisam ser tratadas como tal.
 *
 * Ordem obrigatoria:
 *   1. apagar movimentos e itens
 *   2. apagar as categorias legadas
 *   3. criar as canonicas que faltarem
 *   4. importar
 *
 * Simulacao: node scripts/reconstruir-estoque.js
 * Gravar:    node scripts/reconstruir-estoque.js --aplicar
 *************************************************************/

const path = require('node:path');
const fs = require('node:fs');
const XLSX = require('xlsx');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const RAIZ = path.join(__dirname, '..');
const ARQUIVOS = ['controle-estoque-filtros.xlsx', 'ESTOQUE.xlsx'];
const APLICAR = process.argv.includes('--aplicar');
const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');

const CATEGORIAS_CANONICAS = [
  'Filtro de óleo',
  'Filtro de combustível',
  'Filtro de ar',
  'Filtro sedimentador',
  'Filtro desumidificador',
  'Filtro separador de água',
  'Óleo lubrificante',
  'Baterias'
];

/* Categorias vazias que devem sobreviver. */
const PRESERVAR = ['PNEUS', 'Filtro de cabine', 'Correia dentada', 'Palhetas', 'Diversos'];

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

/* ---------- 1. monta a lista final ---------- */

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

/* ---------- 2. estado atual e plano ---------- */

if (!fs.existsSync(BANCO)) {
  console.error('Banco nao encontrado: ' + BANCO);
  process.exit(1);
}

const repo = abrirRepositorio(BANCO);

const itensAtuais = repo.listarItens({ incluirInativos: true });
const movsAtuais = repo.ultimosMovimentos({ limite: 1000000 });
const nomesAtuais = repo.listarCategorias().map((c) => c.nome);

/* Comparacao EXATA. Nada de chave() aqui. */
const manter = new Set(CATEGORIAS_CANONICAS.concat(PRESERVAR));
const remover = nomesAtuais.filter((n) => !manter.has(n));
const criar = CATEGORIAS_CANONICAS.filter((n) => !nomesAtuais.includes(n));

const porCategoria = new Map();
for (const g of lista) {
  if (!porCategoria.has(g.categoria)) porCategoria.set(g.categoria, { n: 0, un: 0 });
  const c = porCategoria.get(g.categoria);
  c.n += 1;
  c.un += g.quantidade;
}

console.log('');
console.log('ESTADO ATUAL');
console.log('  categorias: ' + nomesAtuais.length);
console.log('  itens: ' + itensAtuais.length);
console.log('  movimentos: ' + movsAtuais.length);
console.log('  soma dos saldos: ' + itensAtuais.reduce((s, i) => s + Number(i.saldo), 0));

console.log('');
console.log('CATEGORIAS A REMOVER (' + remover.length + ')');
for (const n of remover) console.log('  ' + n);

console.log('');
console.log('CATEGORIAS CANONICAS A CRIAR (' + criar.length + ')');
for (const n of criar) console.log('  ' + n);

console.log('');
console.log('ESTADO FINAL');
console.log('  itens: ' + lista.length);
console.log('  unidades: ' + lista.reduce((s, g) => s + g.quantidade, 0));
for (const [nome, c] of porCategoria) {
  console.log('    ' + nome + ' -> ' + c.n + ' itens, ' + c.un + ' unidades');
}

/* checagem que a v1 nao fazia: toda categoria alvo estara disponivel? */
const alvoOk = new Set(CATEGORIAS_CANONICAS);
const semCategoria = Array.from(porCategoria.keys()).filter((n) => !alvoOk.has(n));
if (semCategoria.length) {
  console.log('');
  console.log('ATENCAO: categorias de destino fora da lista canonica:');
  for (const n of semCategoria) console.log('  ' + n);
}

if (!APLICAR) {
  console.log('');
  console.log('SIMULACAO. Nada foi alterado. Use --aplicar para reconstruir.');
  repo.fechar();
  process.exit(0);
}

/* ---------- 3. execucao ---------- */

const selo = new Date().toISOString().replace(/[:.]/g, '-');
const copia = BANCO + '.' + selo + '.bak';
fs.copyFileSync(BANCO, copia);
console.log('');
console.log('backup automatico: ' + copia);

let movsApagados = 0;
let itensApagados = 0;

try {
  repo.db.exec('BEGIN IMMEDIATE');
  movsApagados = repo.db.prepare('DELETE FROM movimentos').run().changes;
  itensApagados = repo.db.prepare('DELETE FROM itens').run().changes;
  repo.db.exec('COMMIT');
} catch (erro) {
  try { repo.db.exec('ROLLBACK'); } catch (_) {}
  console.error('Falha ao limpar: ' + erro.message);
  repo.fechar();
  process.exit(1);
}

/* apaga as legadas ANTES de criar as canonicas */
let catsRemovidas = 0;
for (const nome of remover) {
  const usados = repo.db.prepare('SELECT COUNT(*) AS n FROM itens WHERE categoria = ? COLLATE BINARY').get(nome);
  if (usados && usados.n > 0) {
    console.log('  mantida (ainda tem item): ' + nome);
    continue;
  }
  repo.db.prepare('DELETE FROM categorias WHERE nome = ? COLLATE BINARY').run(nome);
  catsRemovidas++;
}

/* agora cria as que faltam */
let catsCriadas = 0;
const falhas = [];

for (const nome of CATEGORIAS_CANONICAS) {
  const existe = repo.db
    .prepare('SELECT nome FROM categorias WHERE nome = ? COLLATE BINARY')
    .get(nome);

  if (existe) continue;

  try {
    repo.criarCategoria(nome);
    catsCriadas++;
  } catch (erro) {
    falhas.push('categoria ' + nome + ': ' + (erro.codigo || 'ERRO') + ' ' + erro.message);
  }
}

/* importa */
let criados = 0;
let lancados = 0;
let unidades = 0;

for (const g of lista) {
  try {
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

    criados++;
    lancados++;
    unidades += g.quantidade;
  } catch (erro) {
    falhas.push(g.categoria + ' / ' + g.item + ': ' + (erro.codigo || 'ERRO') + ' ' + erro.message);
  }
}

repo.fechar();

console.log('');
console.log('--- RESULTADO ---');
console.log('Movimentos apagados: ' + movsApagados);
console.log('Itens apagados: ' + itensApagados);
console.log('Categorias legadas removidas: ' + catsRemovidas);
console.log('Categorias canonicas criadas: ' + catsCriadas);
console.log('Itens criados: ' + criados);
console.log('Entradas lancadas: ' + lancados);
console.log('Unidades: ' + unidades);
console.log('Falhas: ' + falhas.length);
for (const f of falhas) console.log('  ' + f);

