# Estoque Oficina

Sistema de controle de estoque offline para oficina, com banco local em SQLite.

## O problema

[Duas frases: como o estoque era controlado antes e o que doía nesse processo.]

## Como funciona

O saldo nunca é digitado: ele é sempre a soma dos movimentos registrados.
Entradas, consumos, ajustes de inventário e exclusões formam um histórico
imutável, e o saldo é derivado dele. Isso elimina a divergência entre o
número da tela e a realidade auditável.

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
- `src/main/` — processo principal, janela e acesso ao SQLite
- `src/renderer/` — interface
- `testes/` — testes das regras de negócio
- `referencia/` — versão original em Google Apps Script (material de consulta)

## Licença

[MIT, ou a que você escolher.]