'use strict';

/*************************************************************
 * EXPORTA O BANCO PARA CSV DE EQUIVALENCIA
 * Arquivo: scripts/exportar-equivalencia.js
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');
const SAIDA = path.join(__dirname, '..', 'estoque-equivalencia.csv');

function campo(v) {
  const bruto = v === null || v === undefined ? '' : String(v);
  return /[";\r\n]/.test(bruto) ? '"' + bruto.replace(/"/g, '""') + '"' : bruto;
}

if (!fs.existsSync(BANCO)) {
  console.error('Banco nao encontrado: ' + BANCO);
  process.exit(1);
}

const repo = abrirRepositorio(BANCO);
const itens = repo.listarItens({ incluirInativos: true });

const linhas = [['ID', 'CATEGORIA', 'ITEM', 'MARCA', 'EQUIVALENCIA', 'SALDO']];

for (const i of itens) {
  linhas.push([i.id, i.categoria, i.descricao, i.marca || '', i.equivalencia || '', i.saldo]);
}

fs.writeFileSync(SAIDA, '\uFEFF' + linhas.map((l) => l.map(campo).join(';')).join('\r\n'), 'utf8');
repo.fechar();

console.log('Arquivo: ' + SAIDA);
console.log('Itens exportados: ' + itens.length);
console.log('Sem equivalencia: ' + itens.filter((i) => !i.equivalencia).length);
