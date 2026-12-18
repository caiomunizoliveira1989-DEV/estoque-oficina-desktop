'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirRepositorio, ehFiltro, ehTecfil } = require('../src/main/db/repositorio');

function base() {
  const r = abrirRepositorio(':memory:');
  r.criarCategoria('Filtro de Oleo');
  r.criarCategoria('Oleos');
  return r;
}

test('ehFiltro reconhece categoria de filtro sem acento e em minusculas', () => {
  assert.equal(ehFiltro('Filtro de Oleo'), true);
  assert.equal(ehFiltro('FILTRO DE AR'), true);
  assert.equal(ehFiltro('Oleos'), false);
});

test('ehTecfil aceita variacoes de escrita', () => {
  assert.equal(ehTecfil('Tecfil'), true);
  assert.equal(ehTecfil('TECFIL'), true);
  assert.equal(ehTecfil(' tecfil '), true);
  assert.equal(ehTecfil('Tecfil (NÃO EXISTE SIMILAR)'), true);
  assert.equal(ehTecfil('Wega'), false);
});

test('item Tecfil em filtro recebe o proprio codigo como equivalencia', () => {
  const r = base();
  const item = r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PSL158', marca: 'Tecfil' });

  assert.equal(item.equivalencia, 'PSL158');
});

test('item Tecfil em maiusculas tambem repete o proprio codigo', () => {
  const r = base();
  const item = r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PSL283', marca: 'TECFIL' });

  assert.equal(item.equivalencia, 'PSL283');
});

test('outra marca em filtro fica sem equivalencia automatica', () => {
  const r = base();
  const item = r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PH346', marca: 'Wega' });

  assert.equal(item.marca, 'Wega');
  assert.equal(item.equivalencia, null);
});

test('categoria que nao e filtro fica sem equivalencia mesmo com Tecfil', () => {
  const r = base();
  const item = r.criarItem({ categoria: 'Oleos', descricao: 'MINERAL 15W40', marca: 'Tecfil' });

  assert.equal(item.equivalencia, null);
});

test('equivalencia informada manualmente e respeitada', () => {
  const r = base();
  const item = r.criarItem({
    categoria: 'Filtro de Oleo',
    descricao: 'PH346',
    marca: 'Wega',
    equivalencia: 'PSL158'
  });

  assert.equal(item.equivalencia, 'PSL158');
});

test('marca e opcional e nao impede o cadastro', () => {
  const r = base();
  const item = r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PEL2002' });

  assert.equal(item.marca, null);
  assert.equal(item.equivalencia, null);
  assert.equal(item.id, 'ITM-0001');
});

test('atualizarEquivalencia grava o codigo Tecfil', () => {
  const r = base();
  r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PH346', marca: 'Wega' });

  const r2 = r.atualizarEquivalencia('itm-0001', 'PSL158');

  assert.equal(r2.equivalencia, 'PSL158');
  assert.equal(r.buscarItem('ITM-0001').equivalencia, 'PSL158');
});

test('pendentesDeEquivalencia lista so filtro ativo sem equivalencia', () => {
  const r = base();
  r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PH346', marca: 'Wega' });
  r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PSL158', marca: 'Tecfil' });
  r.criarItem({ categoria: 'Oleos', descricao: 'MINERAL 15W40', marca: 'LUBRAX' });

  const pendentes = r.pendentesDeEquivalencia();

  assert.equal(pendentes.length, 1);
  assert.equal(pendentes[0].id, 'ITM-0001');
});

test('movimento guarda marca e equivalencia do momento do lancamento', () => {
  const r = base();
  r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PSL158', marca: 'Tecfil' });

  const mov = r.registrarPlano({ idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: 5 });

  assert.equal(mov.marca, 'Tecfil');
  assert.equal(mov.equivalencia, 'PSL158');
});

test('editar sem informar equivalencia recalcula pela regra Tecfil', () => {
  const r = base();
  r.criarItem({ categoria: 'Filtro de Oleo', descricao: 'PH346', marca: 'Wega' });

  const item = r.editarItem('ITM-0001', { marca: 'Tecfil' });

  assert.equal(item.marca, 'Tecfil');
  assert.equal(item.equivalencia, 'PH346');
});
