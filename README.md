# Controle de Estoque

Sistema de controle de estoque **offline** e generalista, com banco local em SQLite.
As abas são livres: serve para peças de oficina, material de limpeza, almoxarifado,
material de consumo — qualquer setor.

## O problema

Antes, o estoque era controlado em planilha e caderno, com o saldo digitado à mão a
cada conferência. O número da tela e o que existia na prateleira divergiam com o
tempo, e não havia histórico confiável de quem alterou o quê.

## Como funciona

O saldo nunca é digitado: ele é sempre a soma dos movimentos registrados.
Entradas, consumos, ajustes de inventário e exclusões formam um histórico
imutável, e o saldo é derivado dele. Isso elimina a divergência entre o
número da tela e a realidade auditável.

## Capturas

![Tela principal](docs/tela-principal.png)

*Abas por categoria, indicadores da aba atual e a tabela de itens.*

![Auditoria de movimentações](docs/auditoria.png)

*Auditoria com filtro por ano, período e tipo, exportação em PDF e impressão.*

## Recursos

### Abas por categoria

- Criar, renomear e excluir abas livremente.
- Cada aba exibe o contador de itens no próprio rótulo.
- A exclusão é bloqueada quando existem itens ativos na aba. Itens já excluídos
  naquela aba são removidos definitivamente junto com seus movimentos, dentro de
  uma transação — a auditoria preserva o histórico de tudo.

### Itens

- Código, descrição, marca, uso/aplicação, unidade e estoque mínimo.
- Códigos automáticos no padrão `ITM-0001` quando não informados.
- Edição de qualquer campo.
- Exclusão com motivo e responsável obrigatórios; é lógica, não física — o item
  sai da lista, mas o registro permanece para o histórico.

### Movimentos

- Entrada, consumo, ajuste de inventário e exclusão.
- O saldo é sempre calculado a partir do histórico, nunca armazenado.
- Consulta de movimentos por item.

### Adicionar itens (mesclar)

- Importa uma lista em **CSV** ou **JSON** para a aba atual.
- Soma a quantidade dos itens que já existem e cadastra os que faltam.
  **Não apaga nada** e não sobrescreve saldo.
- Mostra uma **prévia** antes de aplicar: quantos itens serão criados, quantos
  serão somados e quantas linhas foram ignoradas (código vazio ou quantidade
  inválida).
- Reconhece as colunas pelo cabeçalho — código, descrição, quantidade, marca,
  uso, unidade, estoque mínimo e categoria —, com separador `;`, `,` ou
  tabulação detectado automaticamente. A ordem das colunas não importa.
- Grava um backup automático em `backups/` antes de aplicar e registra a
  importação na auditoria.

### Planilha e backup

- **Exportar CSV** da aba atual ou do estoque inteiro.
- **Backup JSON** completo, com categorias, itens e movimentos.
- **Restaurar JSON**: apenas acrescenta. Categorias e itens que já existem são
  mantidos, e o saldo do arquivo entra como movimentação de entrada.

### Auditoria

- Histórico de tudo que aconteceu no banco, com filtro por período e por tipo.
- Exportação em **PDF** e impressão direta.

### Busca e indicadores

- Busca por código ou uso.
- Cards de códigos na aba, saldo total em peças e itens zerados.

## Primeira execução

Na primeira abertura, o app pergunta como começar:

- **Começar do zero** — nenhuma aba. Você cria as suas pelo botão "Nova Aba".
- **Incluir abas de exemplo (automotivo)** — cria abas de filtros e óleos como
  ponto de partida.

A escolha fica registrada em `setup-inicial.json` e não é perguntada de novo.
Qualquer aba pode ser renomeada ou excluída depois.

## Dados de exemplo

O arquivo `estoque-exemplo.json` **não fica no repositório**, porque contém dados
reais de estoque. Ele é publicado na página de releases do projeto. Para usar:
**Restaurar JSON** e escolher o arquivo baixado.

## Onde ficam os dados

Em `%APPDATA%\Controle de Estoque\`:

- `estoque.db` — banco SQLite
- `setup-inicial.json` — registro da escolha da primeira execução
- `backups/` — backups automáticos gerados antes de cada mesclagem

Nada disso vai para o Git: o repositório contém apenas código, e cada instalação
começa sem nenhum dado.

O nome dessa pasta vem do campo `productName` no `package.json`. Se você mudar
esse nome, o app passa a procurar uma pasta diferente — copie o `estoque.db` para
a pasta nova antes de abrir.

## Stack

- Electron — aplicativo desktop
- SQLite (better-sqlite3) — banco local
- Node.js — runtime

## Rodar o projeto

    npm install
    npm start

## Rodar os testes

    npm test

## Estrutura

- `src/dominio/` — regras de negócio puras, sem dependência de banco ou tela
- `src/main/main.js` — processo principal, janela, IPC e diálogos
- `src/main/preload.js` — ponte segura entre a interface e o processo principal
- `src/main/db/repositorio.js` — acesso ao SQLite
- `src/renderer/` — interface
- `testes/` — testes das regras de negócio
- `referencia/` — versão original em Google Apps Script (material de consulta)

## Licença

MIT