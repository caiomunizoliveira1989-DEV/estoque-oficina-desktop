'use strict';

/*************************************************************
 * IMPORTAR ESTOQUE — carrega abas, itens e quantidades do .xlsx
 * Arquivo: scripts/importar-estoque.js
 *
 * Uso:
 *   node scripts/importar-estoque.js "ESTOQUE.xlsx"
 *
 * O arquivo pode ser passado pelo nome (procura em Desktop,
 * Downloads e Documentos) ou pelo caminho completo.
 * Rode com o app fechado. Reexecutar nao duplica nada.
 *************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const { abrirRepositorio } = require('../src/main/db/repositorio');

function parar(mensagem) {
  console.error('');
  console.error(mensagem);
  console.error('');
  process.exit(1);
}

function texto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/\s+/g, ' ').trim();
}

function inteiro(valor) {
  const bruto = texto(valor).replace(',', '.');
  if (!bruto) return NaN;
  const numero = Number(bruto);
  return Number.isFinite(numero) ? Math.trunc(numero) : NaN;
}

function localizarPlanilha(entrada) {
  const direto = path.resolve(entrada);
  if (fs.existsSync(direto)) return direto;

  const casa = process.env.USERPROFILE || '';
  const bases = [
    path.join(casa, 'Desktop'),
    path.join(casa, 'Downloads'),
    path.join(casa, 'Documents')
  ];

  for (const base of bases) {
    const tentativa = path.join(base, entrada);
    if (fs.existsSync(tentativa)) return tentativa;
  }

  return null;
}

function localizarBanco() {
  const base = process.env.APPDATA || '';
  const candidatos = [];

  if (base) {
    candidatos.push(path.join(base, 'estoque-desktop', 'estoque.db'));
    candidatos.push(path.join(base, 'Estoque Desktop', 'estoque.db'));
    candidatos.push(path.join(base, 'estoque-oficina', 'estoque.db'));

    try {
      for (const nome of fs.readdirSync(base)) {
        candidatos.push(path.join(base, nome, 'estoque.db'));
      }
    } catch (_) {
      /* sem permissao */
    }
  }

  const vistos = new Set();

  for (const candidato of candidatos) {
    const absoluto = path.resolve(candidato);
    if (vistos.has(absoluto)) continue;
    vistos.add(absoluto);
    if (fs.existsSync(absoluto)) return absoluto;
  }

  return null;
}

function mapaColunas(cabecalho) {
  const mapa = { item: 0, quantidade: 1, marca: 2, uso: 3 };

  (cabecalho || []).forEach(function (celula, indice) {
    const nome = texto(celula).toUpperCase();

    if (nome === 'ITEM' || nome.indexOf('ITEM') === 0) mapa.item = indice;
    else if (nome.indexOf('QUANTIDADE') === 0) mapa.quantidade = indice;
    else if (nome.indexOf('MARCA') === 0) mapa.marca = indice;
    else if (nome.indexOf('USO') === 0) mapa.uso = indice;
  });

  return mapa;
}

function garantirColunaMarca(repo) {
  const colunas = repo.db.prepare('PRAGMA table_info(itens)').all();
  const existe = colunas.some(function (coluna) {
    return String(coluna.name).toLowerCase() === 'marca';
  });

  if (existe) return false;

  repo.db.exec('ALTER TABLE itens ADD COLUMN marca TEXT');
  return true;
}

function principal() {
  const entrada = process.argv[2];

  if (!entrada) {
    parar('Informe a planilha. Exemplo:\n\n  node scripts/importar-estoque.js "ESTOQUE.xlsx"');
  }

  const arquivo = localizarPlanilha(entrada);
  if (!arquivo) {
    parar('Nao encontrei a planilha "' + entrada + '".\nProcurei no caminho informado, no Desktop, em Downloads e em Documentos.');
  }

  let XLSX;
  try {
    XLSX = require('xlsx');
  } catch (_) {
    parar('Falta a biblioteca xlsx. Rode primeiro:\n\n  npm i xlsx');
  }

  const caminhoBanco = localizarBanco();
  if (!caminhoBanco) {
    parar('Nao encontrei o estoque.db em %APPDATA%.\nAbra o app uma vez para o banco ser criado e rode de novo.');
  }

  console.log('');
  console.log('planilha: ' + arquivo);
  console.log('banco   : ' + caminhoBanco);
  console.log('');

  const livro = XLSX.readFile(arquivo);
  const repo = abrirRepositorio(caminhoBanco);

  const colunaCriada = garantirColunaMarca(repo);
  if (colunaCriada) console.log('[schema] coluna "marca" adicionada em itens');
  console.log('');

  const resumo = [];
  let totalItens = 0;
  let totalPecas = 0;
  let totalRepetidos = 0;

  for (const nomeAba of livro.SheetNames) {
    const categoria = texto(nomeAba).toUpperCase();
    if (!categoria) continue;

    const matriz = XLSX.utils.sheet_to_json(livro.Sheets[nomeAba], {
      header: 1,
      blankrows: false,
      defval: ''
    });

    if (!matriz.length) continue;

    const mapa = mapaColunas(matriz[0]);
    const itens = new Map();

    for (let i = 1; i < matriz.length; i += 1) {
      const linha = matriz[i] || [];
      const codigo = texto(linha[mapa.item]).toUpperCase();

      /* Rodape de total das abas pequenas: tem quantidade, mas nao tem codigo. */
      if (!codigo) continue;

      const quantidade = inteiro(linha[mapa.quantidade]);
      const uso = texto(linha[mapa.uso]);
      const marca = texto(linha[mapa.marca]);

      const atual = itens.get(codigo) || { codigo: codigo, quantidade: 0, uso: '', marca: '' };

      if (!atual.uso && uso) atual.uso = uso;
      if (!atual.marca && marca) atual.marca = marca;
      atual.quantidade += Number.isFinite(quantidade) ? quantidade : 0;

      itens.set(codigo, atual);
    }

    if (!itens.size) continue;

    try {
      repo.criarCategoria(categoria);
    } catch (erro) {
      if (erro.codigo !== 'CATEGORIA_DUPLICADA') throw erro;
    }

    let criados = 0;
    let pecas = 0;
    let repetidos = 0;

    for (const item of itens.values()) {
      const base = item.uso || 'Aplicacao nao informada';
      const tentativas = [base, base + ' (' + item.codigo + ')'];

      let criado = false;

      for (const descricao of tentativas) {
        try {
          repo.criarItem({
            id: item.codigo,
            categoria: categoria,
            descricao: descricao,
            unidade: 'UN',
            estoqueMinimo: 0
          });

          criado = true;
          break;
        } catch (erro) {
          if (erro.codigo === 'DUPLICADO') continue;
          throw erro;
        }
      }

      if (!criado) {
        repetidos += 1;
        continue;
      }

      if (item.marca) {
        repo.db
          .prepare('UPDATE itens SET marca = ? WHERE UPPER(id) = ?')
          .run(item.marca, item.codigo);
      }

      if (item.quantidade > 0) {
        repo.inserirMovimento({
          idItem: item.codigo,
          tipo: 'ENTRADA',
          quantidade: item.quantidade,
          motivo: 'Carga inicial da planilha'
        });
      }

      criados += 1;
      pecas += item.quantidade;
    }

    totalItens += criados;
    totalPecas += pecas;
    totalRepetidos += repetidos;

    resumo.push({ categoria: categoria, itens: criados, pecas: pecas, repetidos: repetidos });
  }

  repo.fechar();

  console.log('ABA'.padEnd(30) + 'ITENS'.padStart(7) + 'PECAS'.padStart(8) + 'JA EXISTIAM'.padStart(13));
  console.log('-'.repeat(58));

  for (const linha of resumo) {
    console.log(
      linha.categoria.padEnd(30) +
      String(linha.itens).padStart(7) +
      String(linha.pecas).padStart(8) +
      String(linha.repetidos).padStart(13)
    );
  }

  console.log('-'.repeat(58));
  console.log(
    'TOTAL'.padEnd(30) +
    String(totalItens).padStart(7) +
    String(totalPecas).padStart(8) +
    String(totalRepetidos).padStart(13)
  );

  console.log('');
  console.log('Importacao concluida. Abra o app para ver as abas.');
  console.log('');
}

principal();