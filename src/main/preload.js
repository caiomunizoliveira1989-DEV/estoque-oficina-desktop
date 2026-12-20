'use strict';

/*************************************************************
 * PRELOAD — PONTE ENTRE RENDERER E MAIN
 * Arquivo: src/main/preload.js
 *
 * Expoe window.estoque com API PLANA, exatamente como o app.js
 * chama: api.listarCategorias(), api.registrarMovimento(), ...
 *
 * CRITICO: NAO expor window.api. O app.js declara
 * "const api = window.estoque" no escopo global, e uma
 * propriedade global "api" criada pelo contextBridge faz o
 * JavaScript lancar "Identifier 'api' has already been declared",
 * descartando o arquivo inteiro antes de executar.
 *************************************************************/

const { contextBridge, ipcRenderer } = require('electron');

const chamar = (canal, ...args) => ipcRenderer.invoke(canal, ...args);

const estoque = {
  /* banco */
  caminhoBanco: () => chamar('banco:caminho'),

  /* categorias */
  listarCategorias: () => chamar('categorias:listar'),
  criarCategoria: (nome) => chamar('categorias:criar', nome),
  renomearCategoria: (atual, novo) => chamar('categorias:renomear', atual, novo),
  excluirCategoria: (nome) => chamar('categorias:excluir', nome),

  /* itens */
  listarItens: (filtro) => chamar('itens:listar', filtro),
  criarItem: (dados) => chamar('itens:criar', dados),
  editarItem: (idItem, dados) => chamar('itens:editar', idItem, dados),
  excluirItem: (idItem, opcoes) => chamar('itens:excluir', idItem, opcoes),

  /* adicionar itens da lista (mesclagem — nao substitui nada) */
  escolherArquivoItens: () => chamar('itens:adicionar:escolher'),
  adicionarItensMesclar: (arquivo, aplicar) => chamar('itens:adicionar:mesclar', arquivo, aplicar),

  /* equivalencia Tecfil */
  definirEquivalencia: (idItem, valor) => chamar('itens:equivalencia:definir', idItem, valor),
  pendentesDeEquivalencia: (filtro) => chamar('itens:equivalencia:pendentes', filtro),

  /* movimentos */
  registrarMovimento: (plano) => chamar('movimentos:inserir', plano),
  movimentosDoItem: (idItem, opcoes) => chamar('movimentos:do-item', idItem, opcoes),

  /* arquivos */
  exportarCsv: (categoria) => chamar('arquivo:exportar-csv', categoria),
  backupJson: () => chamar('arquivo:backup'),
  restaurarJson: () => chamar('arquivo:restaurar'),

  /* app */
  listarAuditoria: (filtro) => chamar('auditoria:listar', filtro),
  auditoriaPdf: () => chamar('auditoria:pdf'),
  auditoriaImprimir: () => chamar('auditoria:imprimir'),
  sair: () => chamar('app:sair')
};

contextBridge.exposeInMainWorld('estoque', estoque);