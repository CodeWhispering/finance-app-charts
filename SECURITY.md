# Segurança

> Revisão de código focada em segurança feita em dezembro de 2026. **Não é uma auditoria independente nem um teste de invasão (pentest).** Antes de usar com dados de clientes, faça uma avaliação profissional.

Projeto: **#93 Finanças pessoais com cartão, metas e patrimônio**.

## O que foi conferido e está certo

- Fora do seu computador, o servidor não sobe sem `API_KEY`, comparada em tempo constante.
- Valores em centavos; importação de CSV/OFX com leitor próprio; exportação protegida contra injeção de fórmula.
- Limite de requisições e cabeçalhos de segurança.

## O que a revisão encontrou e foi corrigido

Nenhum problema que precisasse de correção.

## Recomendações antes de usar em produção

- É um app pessoal de um usuário só: para uma família ou equipe, falta login por pessoa.
- Guarde backups do banco cifrados.

## Como avisar sobre uma falha

Não abra issue pública. Use **Security → Report a vulnerability** neste repositório (aviso privado), com o passo a passo para reproduzir.
