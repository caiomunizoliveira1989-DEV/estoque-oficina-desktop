'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { abrirRepositorio, ErroNegocio } = require('./db/repositorio');

const CATEGORIAS_PADRAO = [
  'Filtro de óleo',
  'Filtro de combustível',
  'Filtro de ar',
  'Filtro sedimentador',
  'Filtro de cabine',
  'Óleo lubrificante',
  'Correia dentada',
  'Palhetas',
  'Diversos'
];

let janela = null;
let repositorio = null;
let caminhoBanco = null;

function responder(fn) {
  return async (_evento, ...args) => {
    try {
      return { ok: true, dados: await fn(...args) };
    } catch (erro) {
      return {
        ok: false,
        erro: {
          codigo: erro.codigo || 'ERRO_INTERNO',
          mensagem: erro.message || 'Falha inesperada.'
        }
      };
    }
  };
}

function abrirBanco() {
  caminhoBanco = path.join(app.getPath('userData'), 'estoque.db');
  repositorio = abrirRepositorio(caminhoBanco);

  if (repositorio.listarCategorias().length === 0) {
    for (const nome of CATEGORIAS_PADRAO) repositorio.criarCategoria(nome);
  }

  console.log('[banco]', caminhoBanco);
}

function campoCsv(valor) {
  const bruto = valor === null || valor === undefined ? '' : String(valor);
  return /[";\r\n]/.test(bruto) ? '"' + bruto.replace(/"/g, '""') + '"' : bruto;
}

function montarCsv(categoria) {
  const itens = repositorio.listarItens(categoria ? { categoria } : {});
  const linhas = [['ITEM (CODIGO)', 'QUANTIDADE', 'MARCA', 'EQUIVALENCIA', 'USO / APLICACAO', 'UNIDADE', 'ESTOQUE MINIMO']];

  for (const item of itens) {
    linhas.push([
      item.descricao || item.id,
      item.saldo,
      item.marca || '',
      item.equivalencia || '',
      item.uso || '',
      item.unidade || '',
      item.estoque_minimo === undefined ? 0 : item.estoque_minimo
    ]);
  }

  return linhas.map((linha) => linha.map(campoCsv).join(';')).join('\r\n');
}

function montarBackup() {
  return {
    formato: 'estoque-desktop',
    versao: 3,
    geradoEm: new Date().toISOString(),
    categorias: repositorio.listarCategorias(),
    itens: repositorio.listarItens({ incluirInativos: true }),
    movimentos: repositorio.ultimosMovimentos({ limite: 1000000 })
  };
}

function nomeSeguro(valor) {
  const limpo = String(valor || 'estoque')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

  return limpo || 'estoque';
}

async function salvarArquivo(opcoes) {
  const escolha = await dialog.showSaveDialog(janela, {
    title: opcoes.titulo,
    defaultPath: path.join(app.getPath('documents'), opcoes.nomePadrao),
    filters: opcoes.filtros
  });

  if (escolha.canceled || !escolha.filePath) return { salvo: false };

  await fs.writeFile(escolha.filePath, opcoes.conteudo, 'utf8');
  return { salvo: true, caminho: escolha.filePath };
}

async function importarBackup() {
  const escolha = await dialog.showOpenDialog(janela, {
    title: 'Restaurar backup',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (escolha.canceled || !escolha.filePaths.length) return { restaurado: false };

  const bruto = await fs.readFile(escolha.filePaths[0], 'utf8');

  let dados;
  try {
    dados = JSON.parse(bruto);
  } catch (_) {
    throw new ErroNegocio('BACKUP_INVALIDO', 'O arquivo escolhido nao e um JSON valido.');
  }

  const categorias = Array.isArray(dados.categorias) ? dados.categorias : [];
  const itens = Array.isArray(dados.itens) ? dados.itens : [];

  if (!categorias.length && !itens.length) {
    throw new ErroNegocio('BACKUP_VAZIO', 'O backup nao tem categorias nem itens.');
  }

  let criadas = 0;
  let importados = 0;
  let ignorados = 0;

  function garantirCategoria(nome) {
    if (!nome) return;
    try {
      repositorio.criarCategoria(nome);
      criadas += 1;
    } catch (erro) {
      if (erro.codigo !== 'CATEGORIA_DUPLICADA') throw erro;
    }
  }

  for (const categoria of categorias) {
    garantirCategoria(typeof categoria === 'string' ? categoria : categoria.nome);
  }

  for (const item of itens) {
    if (!item.id || !item.categoria) {
      ignorados += 1;
      continue;
    }

    garantirCategoria(item.categoria);

    try {
      repositorio.criarItem({
        id: item.id,
        categoria: item.categoria,
        descricao: item.descricao || item.id,
        unidade: item.unidade,
        estoqueMinimo: item.estoque_minimo,
        marca: item.marca,
        equivalencia: item.equivalencia,
        uso: item.uso
      });
    } catch (erro) {
      if (erro.codigo === 'DUPLICADO') {
        ignorados += 1;
        continue;
      }
      throw erro;
    }

    const saldo = Number(item.saldo || 0);

    if (saldo > 0) {
      repositorio.inserirMovimento({
        idItem: item.id,
        tipo: 'ENTRADA',
        quantidade: saldo,
        motivo: 'Saldo restaurado do backup'
      });
    }

    importados += 1;
  }

  return { restaurado: true, criadas, importados, ignorados };
}

function registrarIpc() {
  ipcMain.handle('banco:caminho', responder(() => caminhoBanco));

  ipcMain.handle('categorias:listar', responder(() => repositorio.listarCategorias()));
  ipcMain.handle('categorias:criar', responder((nome) => repositorio.criarCategoria(nome)));
  ipcMain.handle('categorias:renomear', responder((atual, novo) => repositorio.renomearCategoria(atual, novo)));
  ipcMain.handle('categorias:excluir', responder((nome) => repositorio.excluirCategoria(nome)));

  ipcMain.handle('itens:listar', responder((filtro) => repositorio.listarItens(filtro || {})));
  ipcMain.handle('itens:criar', responder((dados) => repositorio.criarItem(dados || {})));
  ipcMain.handle('itens:editar', responder((idItem, dados) => repositorio.editarItem(idItem, dados || {})));
  ipcMain.handle('itens:excluir', responder((idItem, opcoes) => repositorio.excluirItem(idItem, opcoes || {})));

  ipcMain.handle('itens:equivalencia:definir',
    responder((idItem, valor) => repositorio.atualizarEquivalencia(idItem, valor)));
  ipcMain.handle('itens:equivalencia:pendentes',
    responder((filtro) => repositorio.pendentesDeEquivalencia(filtro || {})));

  ipcMain.handle('movimentos:inserir', responder((plano) => repositorio.registrarPlano(plano)));
  ipcMain.handle('movimentos:do-item', responder((idItem, opcoes) => repositorio.movimentosDoItem(idItem, opcoes || {})));

  ipcMain.handle('arquivo:exportar-csv', responder((categoria) => salvarArquivo({
    titulo: 'Exportar planilha',
    nomePadrao: 'estoque-' + nomeSeguro(categoria) + '.csv',
    filtros: [{ name: 'CSV', extensions: ['csv'] }],
    conteudo: '\uFEFF' + montarCsv(categoria)
  })));

  ipcMain.handle('arquivo:backup', responder(() => salvarArquivo({
    titulo: 'Salvar backup',
    nomePadrao: 'estoque-backup.json',
    filtros: [{ name: 'JSON', extensions: ['json'] }],
    conteudo: JSON.stringify(montarBackup(), null, 2)
  })));

  ipcMain.handle('arquivo:restaurar', responder(() => importarBackup()));

  ipcMain.handle('app:sair', responder(() => {
    setTimeout(() => app.quit(), 50);
    return true;
  }));
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#eef1f5',
    title: 'Controle de Estoque',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  janela.setMenuBarVisibility(false);
  janela.once('ready-to-show', () => janela.show());
  janela.on('closed', () => { janela = null; });
  janela.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  abrirBanco();
  registrarIpc();
  criarJanela();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) criarJanela();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (!repositorio) return;
  try { repositorio.fechar(); } catch (_) { /* ja fechado */ }
  repositorio = null;
});