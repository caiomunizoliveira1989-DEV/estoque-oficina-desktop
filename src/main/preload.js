'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('estoque', {
  caminhoBanco: () => ipcRenderer.invoke('banco:caminho'),

  listarCategorias: () => ipcRenderer.invoke('categorias:listar'),
  criarCategoria: (nome) => ipcRenderer.invoke('categorias:criar', nome),
  renomearCategoria: (atual, novo) => ipcRenderer.invoke('categorias:renomear', atual, novo),
  excluirCategoria: (nome) => ipcRenderer.invoke('categorias:excluir', nome),

  listarItens: (filtro) => ipcRenderer.invoke('itens:listar', filtro),
  criarItem: (dados) => ipcRenderer.invoke('itens:criar', dados),
  editarItem: (idItem, dados) => ipcRenderer.invoke('itens:editar', idItem, dados),
  excluirItem: (idItem, opcoes) => ipcRenderer.invoke('itens:excluir', idItem, opcoes),

  registrarMovimento: (plano) => ipcRenderer.invoke('movimentos:inserir', plano),
  movimentosDoItem: (idItem, opcoes) => ipcRenderer.invoke('movimentos:do-item', idItem, opcoes),

  exportarCsv: (categoria) => ipcRenderer.invoke('arquivo:exportar-csv', categoria),
  backupJson: () => ipcRenderer.invoke('arquivo:backup'),
  restaurarJson: () => ipcRenderer.invoke('arquivo:restaurar'),

  sair: () => ipcRenderer.invoke('app:sair')
});