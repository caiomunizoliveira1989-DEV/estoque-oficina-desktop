'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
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
function arquivoSetup() {
  return path.join(app.getPath('userData'), 'setup-inicial.json');
}
async function jaEscolheuSetup() {
  try {
    await fs.access(arquivoSetup());
    return true;
  } catch (_) {
    return false;
  }
}
async function gravarSetup(escolha) {
  try {
    await fs.writeFile(arquivoSetup(),
      JSON.stringify({ escolha, data: new Date().toISOString() }, null, 2), 'utf8');
  } catch (_) {}
}
async function escolherAbasIniciais() {
  const resposta = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Começar do zero', 'Incluir abas de exemplo (automotivo)'],
    defaultId: 0,
    cancelId: 0,
    title: 'Primeira execução',
    message: 'Como você quer começar?',
    detail: 'Você pode criar, renomear e excluir abas a qualquer momento pelo botão "Nova Aba".'
  });
  if (resposta.response !== 1) {
    await gravarSetup('vazio');
    console.log('[setup] escolha: comecar do zero');
    return;
  }
  for (const nome of CATEGORIAS_PADRAO) {
    try {
      repositorio.criarCategoria(nome);
    } catch (erro) {
      if (erro.codigo !== 'CATEGORIA_DUPLICADA') throw erro;
    }
  }
  await gravarSetup('exemplo');
  console.log('[setup] escolha: abas de exemplo');
}
async function abrirBanco() {
  caminhoBanco = path.join(app.getPath('userData'), 'estoque.db');
  repositorio = abrirRepositorio(caminhoBanco);
  if (repositorio.listarCategorias().length === 0) {
    if (!(await jaEscolheuSetup())) {
      await escolherAbasIniciais();
    }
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

/* ---------- adicionar itens da lista (mesclagem, nao substitui nada) ---------- */
const MOTIVO_MESCLAGEM = 'Entrada por importação (mesclagem)';
const COLUNAS_ACEITAS = {
  codigo: ['codigo', 'cod', 'codigo do item', 'codigo item', 'item', 'item codigo',
           'referencia', 'ref', 'sku', 'part number', 'partnumber', 'codigo original'],
  descricao: ['descricao', 'nome', 'produto', 'descricao do item', 'descricao item',
              'nome do item', 'descricao do produto'],
  marca: ['marca', 'fabricante'],
  equivalencia: ['equivalencia', 'equiv', 'equivalente', 'equivalencia tecnica'],
  uso: ['uso', 'aplicacao', 'uso aplicacao', 'aplicacao uso', 'veiculo', 'veiculos',
        'aplicacao veiculo'],
  unidade: ['unidade', 'un', 'und', 'unid'],
  quantidade: ['quantidade', 'qtd', 'qtde', 'qnt', 'quantidade entrada', 'saldo', 'estoque'],
  estoqueMinimo: ['estoque minimo', 'minimo', 'min', 'estoque min'],
  categoria: ['categoria', 'grupo', 'familia']
};
function normalizarCabecalho(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function chaveItem(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}
function lerTexto(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .replace(/\s+/g, ' ')
    .trim();
}
function lerQuantidade(valor) {
  if (valor === null || valor === undefined) return null;
  let texto = String(valor).replace(/\s/g, '');
  if (texto === '') return null;
  texto = texto.replace(/^R\$/i, '');
  const temVirgula = texto.indexOf(',') !== -1;
  const temPonto = texto.indexOf('.') !== -1;
  if (temVirgula && temPonto) {
    if (texto.lastIndexOf('.') > texto.lastIndexOf(',')) {
      texto = texto.replace(/,/g, '');
    } else {
      texto = texto.replace(/\./g, '').replace(',', '.');
    }
  } else if (temVirgula) {
    texto = texto.replace(',', '.');
  } else if (temPonto && /^-?\d{1,3}(\.\d{3})+$/.test(texto)) {
    texto = texto.replace(/\./g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(texto)) return null;
  const numero = Number(texto);
  if (!Number.isFinite(numero) || numero < 0) return null;
  return Math.trunc(numero);
}
function detectarSeparador(texto) {
  const linha = texto.split('\n')[0] || '';
  const candidatos = [';', ',', '\t'];
  let melhor = ';';
  let maior = -1;
  for (const candidato of candidatos) {
    const total = linha.split(candidato).length - 1;
    if (total > maior) {
      maior = total;
      melhor = candidato;
    }
  }
  return maior > 0 ? melhor : ';';
}
function dividirCsv(texto, separador) {
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const caractere = texto[i];
    if (aspas) {
      if (caractere === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          aspas = false;
        }
      } else {
        campo += caractere;
      }
    } else if (caractere === '"') {
      aspas = true;
    } else if (caractere === separador) {
      linha.push(campo);
      campo = '';
    } else if (caractere === '\n') {
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else if (caractere !== '\r') {
      campo += caractere;
    }
  }
  linha.push(campo);
  linhas.push(linha);
  return linhas.filter((colunas) => colunas.some((valor) => String(valor).trim() !== ''));
}
function mapearColunas(cabecalho) {
  const mapa = {};
  const usadas = new Set();
  const chaves = cabecalho.map(normalizarCabecalho);
  const ordem = ['codigo', 'descricao', 'quantidade', 'marca', 'equivalencia', 'uso',
                 'unidade', 'estoqueMinimo', 'categoria'];
  for (const campo of ordem) {
    const aceitas = COLUNAS_ACEITAS[campo];
    for (let i = 0; i < chaves.length; i++) {
      if (usadas.has(i)) continue;
      if (aceitas.indexOf(chaves[i]) !== -1) {
        mapa[campo] = i;
        usadas.add(i);
        break;
      }
    }
  }
  return mapa;
}
function linhasDeCsv(texto) {
  const conteudo = texto.replace(/^\uFEFF/, '');
  const linhas = dividirCsv(conteudo, detectarSeparador(conteudo));
  if (!linhas.length) return [];
  const mapa = mapearColunas(linhas[0]);
  if (mapa.codigo === undefined && mapa.descricao !== undefined) {
    mapa.codigo = mapa.descricao;
    mapa.descricao = undefined;
  }
  if (mapa.codigo === undefined) {
    throw new ErroNegocio('CABECALHO_INVALIDO',
      'A primeira linha do arquivo precisa ter o cabeçalho com a coluna do código do item ' +
      '(por exemplo "ITEM (CODIGO)"). Encontrei: ' + linhas[0].join(' | '));
  }
  if (mapa.quantidade === undefined) {
    throw new ErroNegocio('CABECALHO_INVALIDO',
      'A primeira linha do arquivo precisa ter a coluna QUANTIDADE. Encontrei: ' +
      linhas[0].join(' | '));
  }
  return linhas.slice(1).map((colunas) => ({
    codigo: lerTexto(colunas[mapa.codigo]),
    descricao: mapa.descricao === undefined ? '' : lerTexto(colunas[mapa.descricao]),
    marca: mapa.marca === undefined ? '' : lerTexto(colunas[mapa.marca]),
    equivalencia: mapa.equivalencia === undefined ? '' : lerTexto(colunas[mapa.equivalencia]),
    uso: mapa.uso === undefined ? '' : lerTexto(colunas[mapa.uso]),
    unidade: mapa.unidade === undefined ? '' : lerTexto(colunas[mapa.unidade]),
    quantidade: lerQuantidade(colunas[mapa.quantidade]),
    estoqueMinimo: mapa.estoqueMinimo === undefined
      ? 0
      : lerQuantidade(colunas[mapa.estoqueMinimo]),
    categoria: mapa.categoria === undefined ? '' : lerTexto(colunas[mapa.categoria])
  }));
}
function linhasDeJson(texto) {
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch (_) {
    throw new ErroNegocio('ARQUIVO_INVALIDO', 'O arquivo escolhido não é um JSON válido.');
  }
  const lista = Array.isArray(dados) ? dados : (Array.isArray(dados.itens) ? dados.itens : null);
  if (!lista) {
    throw new ErroNegocio('ARQUIVO_INVALIDO',
      'O JSON precisa ser uma lista de itens ou um backup com a chave "itens".');
  }
  return lista.map((item) => ({
    codigo: lerTexto(item.codigo || item['código'] || item.id),
    descricao: lerTexto(item.descricao || item['descrição'] || item.nome),
    marca: lerTexto(item.marca),
    equivalencia: lerTexto(item.equivalencia || item['equivalência']),
    uso: lerTexto(item.uso || item.aplicacao || item['aplicação']),
    unidade: lerTexto(item.unidade),
    quantidade: lerQuantidade(
      item.quantidade !== undefined ? item.quantidade
        : item.qtd !== undefined ? item.qtd
          : item.saldo
    ),
    estoqueMinimo: lerQuantidade(
      item.estoque_minimo !== undefined ? item.estoque_minimo : item.estoqueMinimo
    ),
    categoria: lerTexto(item.categoria)
  }));
}
async function lerLinhasDeItens(caminhoArquivo) {
  const extensao = path.extname(caminhoArquivo).toLowerCase();
  const texto = await fs.readFile(caminhoArquivo, 'utf8');
  return extensao === '.json' ? linhasDeJson(texto) : linhasDeCsv(texto);
}
function planejarMesclagem(linhas, itensAtuais) {
  const indice = new Map();
  for (const item of itensAtuais) {
    const chave = chaveItem(item.id);
    if (chave && !indice.has(chave)) indice.set(chave, item);
  }
  for (const item of itensAtuais) {
    const chave = chaveItem(item.descricao);
    if (chave && !indice.has(chave)) indice.set(chave, item);
  }
  const novos = new Map();
  const existentes = new Map();
  const invalidos = [];
  for (const linha of linhas) {
    const codigo = lerTexto(linha.codigo);
    const chave = chaveItem(codigo);
    if (!chave) {
      invalidos.push({ codigo: '', motivo: 'linha sem código' });
      continue;
    }
    if (linha.quantidade === null || linha.quantidade === undefined) {
      invalidos.push({ codigo, motivo: 'quantidade inválida ou vazia' });
      continue;
    }
    if (linha.quantidade <= 0) {
      invalidos.push({ codigo, motivo: 'quantidade zerada' });
      continue;
    }
    const atual = indice.get(chave);
    if (atual) {
      const referencia = String(atual.id);
      const registro = existentes.get(referencia) || {
        id: atual.id,
        codigo: atual.descricao || atual.id,
        quantidadeAtual: atual.saldo,
        incremento: 0
      };
      registro.incremento += linha.quantidade;
      existentes.set(referencia, registro);
    } else {
      const registro = novos.get(chave) || {
        id: codigo,
        descricao: linha.descricao || codigo,
        marca: linha.marca || '',
        equivalencia: linha.equivalencia || '',
        uso: linha.uso || '',
        unidade: linha.unidade || 'UN',
        estoqueMinimo: linha.estoqueMinimo === null ? 0 : linha.estoqueMinimo,
        categoria: linha.categoria || '',
        quantidade: 0
      };
      registro.quantidade += linha.quantidade;
      novos.set(chave, registro);
    }
  }
  return {
    novos: Array.from(novos.values()),
    existentes: Array.from(existentes.values()),
    invalidos
  };
}
async function gravarBackupAutomatico(rotulo) {
  const pasta = path.join(app.getPath('userData'), 'backups');
  await fs.mkdir(pasta, { recursive: true });
  const marca = new Date().toISOString().replace(/[:.]/g, '-');
  const destino = path.join(pasta, 'estoque-' + rotulo + '-' + marca + '.json');
  await fs.writeFile(destino, JSON.stringify(montarBackup(), null, 2), 'utf8');
  return destino;
}
function executarMesclagem(plano) {
  const categorias = repositorio.listarCategorias();
  const existentes = new Map();
  const catalogo = [];
  for (const categoria of categorias) {
    const nome = lerTexto(typeof categoria === 'string' ? categoria : categoria.nome);
    if (!nome) continue;
    catalogo.push(nome);
    const chave = chaveItem(nome);
    if (!existentes.has(chave)) existentes.set(chave, nome);
  }
  const padrao = existentes.get(chaveItem('Diversos')) || catalogo[0] || 'Diversos';
  function resolverCategoria(pedido) {
    const bruto = lerTexto(pedido);
    const chave = chaveItem(bruto);
    if (chave && existentes.has(chave)) return existentes.get(chave);
    if (!chave) return padrao;
    const nome = bruto;
    try {
      repositorio.criarCategoria(nome);
    } catch (erro) {
      if (erro.codigo !== 'CATEGORIA_DUPLICADA') throw erro;
    }
    existentes.set(chave, nome);
    return nome;
  }
  const resultado = {
    novos: 0,
    unidadesNovas: 0,
    somados: 0,
    unidadesSomadas: 0,
    ignorados: 0
  };
  const ignorados = [];
  for (const item of plano.novos) {
    const categoria = resolverCategoria(item.categoria);
    try {
      repositorio.criarItem({
        id: item.id,
        categoria,
        descricao: item.descricao,
        unidade: item.unidade,
        estoqueMinimo: item.estoqueMinimo,
        marca: item.marca,
        equivalencia: item.equivalencia,
        uso: item.uso
      });
    } catch (erro) {
      if (erro.codigo === 'DUPLICADO') {
        resultado.ignorados += 1;
        ignorados.push({ codigo: item.id, motivo: 'já cadastrado (não alterado)' });
        continue;
      }
      throw erro;
    }
    if (item.quantidade > 0) {
      repositorio.inserirMovimento({
        idItem: item.id,
        tipo: 'ENTRADA',
        quantidade: item.quantidade,
        motivo: MOTIVO_MESCLAGEM
      });
    }
    resultado.novos += 1;
    resultado.unidadesNovas += item.quantidade;
  }
  for (const registro of plano.existentes) {
    repositorio.inserirMovimento({
      idItem: registro.id,
      tipo: 'ENTRADA',
      quantidade: registro.incremento,
      motivo: MOTIVO_MESCLAGEM
    });
    resultado.somados += 1;
    resultado.unidadesSomadas += registro.incremento;
  }
  return { resultado, ignorados };
}
async function mesclarItensDeArquivo(arquivo, aplicar) {
  if (!arquivo) {
    throw new ErroNegocio('ARQUIVO_NAO_ESCOLHIDO', 'Escolha um arquivo de itens para continuar.');
  }
  const linhas = await lerLinhasDeItens(arquivo);
  if (!linhas.length) {
    throw new ErroNegocio('ARQUIVO_VAZIO', 'O arquivo não tem nenhuma linha de item.');
  }
  const itensAtuais = repositorio.listarItens({});
  const plano = planejarMesclagem(linhas, itensAtuais);
  const resumo = {
    arquivo: path.basename(arquivo),
    linhasLidas: linhas.length,
    itensNovos: plano.novos.length,
    itensExistentes: plano.existentes.length,
    linhasIgnoradas: plano.invalidos.length,
    unidadesNovas: plano.novos.reduce((total, item) => total + item.quantidade, 0),
    unidadesSomadas: plano.existentes.reduce((total, item) => total + item.incremento, 0),
    totalAntes: itensAtuais.length,
    amostraNovos: plano.novos.slice(0, 12).map((item) => ({
      codigo: item.id,
      descricao: item.descricao,
      quantidade: item.quantidade,
      categoria: item.categoria || '(padrão)'
    })),
    amostraExistentes: plano.existentes.slice(0, 12),
    amostraIgnoradas: plano.invalidos.slice(0, 12),
    alertaVolume: plano.novos.length > Math.max(100, itensAtuais.length)
  };
  if (!aplicar) {
    return { modo: 'previa', resumo };
  }
  if (!plano.novos.length && !plano.existentes.length) {
    return { modo: 'aplicado', resumo, nadaAFazer: true, resultado: null, ignorados: [] };
  }
  const arquivoBackup = await gravarBackupAutomatico('pre-mesclagem');
  const bd = repositorio.db;
  let saida;
  if (bd && typeof bd.transaction === 'function') {
    saida = bd.transaction(() => executarMesclagem(plano))();
  } else {
    saida = executarMesclagem(plano);
  }
  const detalhe = 'arquivo=' + resumo.arquivo +
    ' novos=' + saida.resultado.novos +
    ' unidades_novas=' + saida.resultado.unidadesNovas +
    ' somados=' + saida.resultado.somados +
    ' unidades_somadas=' + saida.resultado.unidadesSomadas +
    ' ignorados=' + (saida.resultado.ignorados + resumo.linhasIgnoradas);
  try {
    if (bd && typeof bd.prepare === 'function') {
      bd.prepare('INSERT INTO auditoria (data, tipo, detalhe) VALUES (?, ?, ?)')
        .run(new Date().toISOString(), 'IMPORTACAO_MESCLAGEM', detalhe);
    }
  } catch (_) {
    /* auditoria nao deve derrubar a importacao */
  }
  return {
    modo: 'aplicado',
    resumo,
    resultado: saida.resultado,
    ignorados: saida.ignorados.slice(0, 20),
    backup: arquivoBackup
  };
}
async function escolherArquivoDeItens() {
  const escolha = await dialog.showOpenDialog(janela, {
    title: 'Adicionar itens da lista (mesclar)',
    properties: ['openFile'],
    filters: [
      { name: 'Planilha (CSV)', extensions: ['csv', 'txt'] },
      { name: 'JSON', extensions: ['json'] }
    ]
  });
  if (escolha.canceled || !escolha.filePaths.length) return { escolhido: false };
  return {
    escolhido: true,
    caminho: escolha.filePaths[0],
    nome: path.basename(escolha.filePaths[0])
  };
}
function registrarIpc() {
/* ---------- auditoria ---------- */
/* ---------- auditoria: pdf e impressao ---------- */
ipcMain.handle('auditoria:pdf', async (evento) => {
  try {
    const data = new Date().toISOString().slice(0, 10);
    const escolha = await dialog.showSaveDialog({
      title: 'Salvar auditoria em PDF',
      defaultPath: 'auditoria-' + data + '.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (escolha.canceled || !escolha.filePath) {
      return { ok: true, dados: { salvo: false } };
    }
    const pdf = await evento.sender.printToPDF({
      landscape: true,
      pageSize: 'A4',
      printBackground: true,
      margins: { marginType: 'none' }
    });
    fsSync.writeFileSync(escolha.filePath, pdf);
    return { ok: true, dados: { salvo: true, caminho: escolha.filePath } };
  } catch (erro) {
    return { ok: false, erro: { codigo: 'PDF', mensagem: erro.message } };
  }
});
ipcMain.handle('auditoria:imprimir', async (evento) => {
  return new Promise(function (resolver) {
    evento.sender.print({
      silent: false,
      printBackground: true,
      landscape: true,
      pageSize: 'A4',
      margins: { marginType: 'none' }
    }, function (sucesso, motivo) {
      if (sucesso) {
        resolver({ ok: true, dados: { impresso: true } });
      } else {
        resolver({ ok: false, erro: { codigo: 'IMPRESSAO', mensagem: String(motivo || 'cancelada') } });
      }
    });
  });
});
ipcMain.handle('auditoria:listar', (evento, filtro) => {
  try {
    const f = filtro || {};
    const params = [];
    let sql = 'SELECT id, data, categoria, descricao, marca, equivalencia, uso, ' +
              'tipo, quantidade, motivo, responsavel, detalhe ' +
              'FROM auditoria WHERE 1 = 1';
    if (f.de) {
      sql += ' AND date(data) >= date(?)';
      params.push(String(f.de));
    }
    if (f.ate) {
      sql += ' AND date(data) <= date(?)';
      params.push(String(f.ate));
    }
    if (Array.isArray(f.tipos) && f.tipos.length) {
      sql += ' AND UPPER(tipo) IN (' + f.tipos.map(function () { return '?'; }).join(', ') + ')';
      for (const tipo of f.tipos) params.push(String(tipo).toUpperCase());
    }
    sql += ' ORDER BY data DESC, id DESC';
    const limite = Number(f.limite);
    if (Number.isFinite(limite) && limite > 0) {
      sql += ' LIMIT ' + Math.floor(limite);
    }
    const linhas = repositorio.db.prepare(sql).all(...params);
    return { ok: true, dados: linhas };
  } catch (erro) {
    return { ok: false, erro: { codigo: 'AUDITORIA', mensagem: erro.message } };
  }
});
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
  ipcMain.handle('itens:adicionar:escolher', responder(() => escolherArquivoDeItens()));
  ipcMain.handle('itens:adicionar:mesclar',
    responder((arquivo, aplicar) => mesclarItensDeArquivo(arquivo, aplicar)));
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
app.whenReady().then(async () => {
  await abrirBanco();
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