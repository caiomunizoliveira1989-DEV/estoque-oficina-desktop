'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirRepositorio } = require('../src/main/db/repositorio');

test('duplicidade bloqueia mesmo com maiúsculas e espaços', () => {
  const r = abrirRepositorio(':memory:');
  r.criarCategoria('Ferramentas');
  r.criarItem({ categoria: 'Ferramentas', descricao: 'Alicate' });

  assert.throws(
    () => r.criarItem({ categoria: 'FERRAMENTAS', descricao: '  ALICATE ' }),
    (e) => e.codigo === 'DUPLICADO'
  );
});
