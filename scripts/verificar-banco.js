'use strict';

const path = require('node:path');
const { abrirRepositorio } = require('../src/main/db/repositorio');

const BANCO = path.join(process.env.APPDATA || '', 'estoque-oficina', 'estoque.db');
const repo = abrirRepositorio(BANCO);

const cats = repo.listarCategorias();
const itens = repo.listarItens({ incluirInativos: true });
const movs = repo.ultimosMovimentos({ limite: 1000000 });

console.log('CATEGORIAS (' + cats.length + ')');
for (const c of cats) console.log('  ' + c.nome + ' -> ' + c.itens_ativos + ' itens ativos');

console.log('');
console.log('ITENS');
console.log('  total: ' + itens.length);

let soma = 0;
let zerados = 0;
for (const i of itens) {
  const s = Number(i.saldo);
  soma += s;
  if (s === 0) zerados++;
}

console.log('  soma dos saldos: ' + soma);
console.log('  itens com saldo zero: ' + zerados);

console.log('');
console.log('MOVIMENTOS: ' + movs.length);

const tipos = {};
const motivos = {};
for (const m of movs) {
  tipos[m.tipo] = (tipos[m.tipo] || 0) + 1;
  motivos[m.motivo || '(sem motivo)'] = (motivos[m.motivo || '(sem motivo)'] || 0) + 1;
}
console.log('  por tipo: ' + JSON.stringify(tipos));
console.log('  por motivo: ' + JSON.stringify(motivos));

console.log('');
console.log('ESPERADO: 103 itens e 398 unidades');

repo.fechar();
