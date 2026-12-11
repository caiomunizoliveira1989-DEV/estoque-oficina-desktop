'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirRepositorio } = require('../src/main/db/repositorio');

function preparado(saldoInicial = 10) {
  const r = abrirRepositorio(':memory:');
  r.criarCategoria('Ferramentas');
  r.criarItem({ categoria: 'Ferramentas', descricao: 'Alicate' });

  if (saldoInicial > 0) {
    r.registrarPlano({ idItem: 'ITM-0001', tipo: 'ENTRADA', quantidade: saldoInicial });
  }

  return r;
}

test('consumo maior que o saldo e recusado com SALDO_INSUFICIENTE', () => {
  const r = preparado(10);

  assert.throws(
    () => r.registrarPlano({ idItem: 'ITM-0001', tipo: 'CONSUMO', quantidade: 11 }),
    (e) => e.codigo === 'SALDO_INSUFICIENTE'
  );
});

test('consumo recusado nao deixa rastro no historico nem no saldo', () => {
  const r = preparado(10);
  const antes = r.movimentosDoItem('ITM-0001').length;

  assert.throws(() => r.registrarPlano({ idItem: 'ITM-0001', tipo: 'CONSUMO', quantidade: 11 }));

  assert.equal(r.movimentosDoItem('ITM-0001').length, antes);
  assert.equal(r.saldoDoItem('ITM-0001'), 10);
});

test('consumo do saldo exato e permitido e zera o item', () => {
  const r = preparado(10);

  r.registrarPlano({ idItem: 'ITM-0001', tipo: 'CONSUMO', quantidade: 10 });

  assert.equal(r.saldoDoItem('ITM-0001'), 0);
});

test('ajuste negativo maior que o saldo e recusado', () => {
  const r = preparado(10);

  assert.throws(
    () => r.registrarPlano({ idItem: 'ITM-0001', tipo: 'AJUSTE', quantidade: -11 }),
    (e) => e.codigo === 'SALDO_INSUFICIENTE'
  );
});

test('ajuste positivo passa pela guarda sem ser barrado', () => {
  const r = preparado(2);

  r.registrarPlano({ idItem: 'ITM-0001', tipo: 'AJUSTE', quantidade: 8 });

  assert.equal(r.saldoDoItem('ITM-0001'), 10);
});

test('inserirMovimento direto tambem e barrado pela guarda', () => {
  const r = preparado(10);

  assert.throws(
    () => r.inserirMovimento({ idItem: 'ITM-0001', tipo: 'CONSUMO', quantidade: 50 }),
    (e) => e.codigo === 'SALDO_INSUFICIENTE'
  );
});
