![Finanças pessoais com cartão, metas e patrimônio](.github/banner.png)

# Finanças pessoais com cartão, metas e patrimônio

[![Testes](https://github.com/CodeWhispering/finance-app-charts/actions/workflows/testes.yml/badge.svg)](https://github.com/CodeWhispering/finance-app-charts/actions/workflows/testes.yml)

App de finanças pessoais para quem tem mais de uma conta e usa cartão de crédito. O que ele faz:

- **várias contas**: corrente, poupança, dinheiro, investimentos e cartões, com transferências entre elas;
- **cartão de crédito de verdade**:
  - fatura com dia de fechamento e de vencimento;
  - compra parcelada que cai uma parcela em cada fatura;
  - limite comprometido;
  - pagamento da fatura;
- **orçamento por categoria**, com aviso quando passa, chega perto ou está no ritmo de passar;
- **contas fixas** (aluguel, salário, luz), que entram na **previsão do saldo até o fim do mês**;
- **metas** com previsão de quando você chega lá, pelo ritmo real dos aportes;
- **patrimônio ao longo do tempo**: o que você tem menos o que deve, mês a mês;
- **importação de extrato** OFX ou CSV, com categoria sugerida e sem duplicar.

O front é **React + TypeScript** (Vite), com gráficos em SVG feitos no projeto. O back é **Node.js** com SQLite embutido (`node:sqlite`), sem dependências de servidor. Todo valor é guardado em **centavos inteiros**.

![Visão geral: saldo do mês com a previsão tracejada até o fim do mês](screenshots/desktop.png)

> **As capturas usam dados inventados.** O `npm run demo` cria 13 meses de uma vida financeira fictícia: salário, aluguel, mercado, cartão, um notebook em 10× e metas. Tudo é criado pelas mesmas funções que a interface usa, então as regras de fatura, parcelas e previsão são as reais. A tela mostra uma faixa avisando que são dados de demonstração. Com `npm start`, o app começa vazio.

| Fatura do cartão | Metas com previsão |
|---|---|
| ![Fatura](screenshots/fatura.png) | ![Metas](screenshots/metas.png) |

| Patrimônio | Contas e cartões |
|---|---|
| ![Patrimônio](screenshots/patrimonio.png) | ![Contas](screenshots/contas.png) |

| Lançamentos | Celular |
|---|---|
| ![Lançamentos](screenshots/lancamentos.png) | ![Celular](screenshots/mobile.png) |

## Diferenças em relação ao painel de finanças (financial-dashboard)

O painel anterior, em Vue, parte do extrato do banco e mostra o mês. Este projeto reaproveita dele o leitor de OFX/CSV e as regras de categoria (`server/import/`, mesmo autor, MIT) e acrescenta:

| | financial-dashboard | Este projeto |
|---|---|---|
| Onde ficam os dados | Navegador (localStorage) | Servidor com SQLite |
| Contas | Lançamentos sem separação por conta | Várias, com transferências, arquivamento e saldo por data |
| Cartão de crédito | Linhas do extrato | Faturas, parcelas, limite e pagamento |
| Futuro | — | Contas fixas e previsão do saldo dia a dia até o fim do mês |
| Metas | — | Aportes, ritmo, data prevista e quanto falta por mês |
| Patrimônio | — | Mês a mês, por conta |

## As regras

| Regra | Como funciona |
|---|---|
| **Fechamento da fatura** | Compra **no dia do fechamento ou depois** vai para a próxima fatura. A fatura tem o nome do mês do vencimento. Se o vencimento é num dia menor que o fechamento (fecha 25, vence 5), ele cai no mês seguinte. Fechamento no dia 31 vira 28/29 em fevereiro. |
| **Parcelas que fecham** | R$ 1.000,00 em 3× dá 333,34 + 333,33 + 333,33. Cada parcela vai para uma fatura seguida. A despesa do mês conta **só a parcela do mês**, como na fatura que você recebe. |
| **Limite comprometido** | A compra parcelada ocupa o limite inteiro desde o dia da compra e libera a cada fatura paga. |
| **Situação da fatura** | Aberta (antes do fechamento), fechada, vencida, paga em parte ou paga. |
| **Pagamento da fatura** | É uma **transferência** da conta para o cartão, ligada à fatura. Não é despesa: a compra já contou no mês em que foi feita. Contar as duas vezes é o erro mais comum das planilhas. |
| **Transferência** | Duas pontas ligadas. Editar o valor muda as duas, e excluir uma exclui as duas. Não entra em receitas nem em despesas. |
| **Orçamento** | “Perto” a partir de 80%, “passou” acima de 100%. No mês corrente, também avisa “no ritmo de passar”: o gasto até hoje, projetado para o mês inteiro, passa do limite. A situação aparece com ícone e texto, nunca só pela cor. |
| **Previsão do mês** | O saldo de corrente, poupança e dinheiro é real até hoje. Daí em diante, entram as contas fixas ainda não lançadas e as faturas a pagar, cada uma no seu dia. O que já venceu e não foi lançado entra **amanhã**, e não some da previsão. O gráfico marca o dia de saldo mais baixo e avisa se ficar negativo. |
| **Contas fixas** | Ficam pendentes até você lançar. O botão “Lançar” aceita o valor do mês (a conta de luz nunca vem igual), e lançar duas vezes no mesmo mês é recusado. |
| **Metas** | O ritmo é a média dos aportes dos últimos 3 meses. Com ele vêm a data prevista, “quanto por mês para cumprir o prazo” (contando o mês atual) e a situação: no ritmo, atrasada, parada, concluída. Aporte com data futura e retirada maior que o guardado são recusados. |
| **Patrimônio** | Saldo de cada conta no fim do mês (hoje, no mês corrente). No cartão, a compra parcelada conta inteira como dívida desde o dia da compra, e pagar a fatura não muda o patrimônio. |
| **Importação** | OFX 1.x (SGML) e 2.x (XML), CSV com `;` ou `,`, vírgula decimal e acentos em Windows-1252. A prévia mostra a categoria sugerida, que pode ser trocada, e marca o que **já existe** pelo `FITID` ou por data + valor + descrição. Duas compras iguais no mesmo dia continuam sendo duas. |

## Como rodar

> **No Windows:** dois cliques em `iniciar.bat` instalam as dependências (só na primeira vez) e abrem o projeto com os dados de demonstração.

Requer **Node.js 22.13 ou mais novo**. Funciona no Windows, macOS e Linux.

```bash
npm install
npm run build && npm run demo  # demonstração em http://127.0.0.1:3063
cp .env.example .env           # para uso real
npm run dev                    # API na porta 3063 + Vite em http://localhost:5173
npm run build && npm start     # http://127.0.0.1:3063
```

Os dados ficam em `data/financas.db`, que está no `.gitignore`. O app foi pensado para rodar na sua máquina. Se `HOST` não for local, **`API_KEY` é obrigatória**: o servidor não sobe sem ela. `FUSO` define que dia é “hoje” para faturas, contas fixas e metas.

## API

Todas as rotas pedem `X-Api-Key` quando `API_KEY` está definida. Valores podem ir como texto (`"1.234,56"`) ou número em reais.

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/resumo?mes=AAAA-MM` | Totais, comparação com o mês anterior, orçamento, previsão, contas e 12 meses |
| GET | `/api/patrimonio?meses=12` | Tem, deve e patrimônio no fim de cada mês, por conta |
| GET · POST · PATCH · DELETE | `/api/contas[/:id]` | Contas e cartões (`arquivada: true` para arquivar) |
| GET | `/api/contas/:id/faturas[/:ref]` | Faturas do cartão / uma fatura com as compras |
| POST | `/api/contas/:id/faturas/:ref/pagar` | `{ de, valor?, data? }`. Sem valor, paga o que falta |
| POST | `/api/contas/:id/extrato/previa` · `/extrato` | Arquivo OFX/CSV cru (`application/octet-stream`) |
| GET · POST · PATCH · DELETE | `/api/lancamentos[/:id]` | `{ tipo, conta, valor, data, descricao, categoria, parcelas?, destino? }`. `?parcelas=todas` exclui a compra inteira |
| GET · POST · PATCH | `/api/categorias[/:key]` | Categorias e orçamento (`orcamento`) |
| GET · POST · DELETE | `/api/regras[/:id]` | Regras “contém X → categoria” da importação |
| GET · POST · PATCH · DELETE | `/api/fixas[/:id]` | Contas fixas; `POST /api/fixas/:id/lancar` lança no mês |
| GET · POST · PATCH · DELETE | `/api/metas[/:id]` | Metas; `POST /api/metas/:id/aportes` guarda ou retira (`retirada: true`) |

## Estrutura

```
server/
  calendar.js  datas como texto, meses sem "escorregar", parcelas e fatura (fechamento/vencimento)
  finance.js   banco e regras: contas, lançamentos, faturas, orçamento, fixas, metas, patrimônio, importação
  import/      leitor de OFX/CSV e categorias (do financial-dashboard)
  app.js       rotas da API e chave de acesso
scripts/
  demo.mjs     demonstração com 13 meses inventados (ou --vazio)
src/
  charts/      linha com previsão e alvo, barras de receitas × despesas, orçamento (SVG próprio)
  pages/       visão geral, lançamentos, contas, fatura, planejamento, metas, patrimônio
```

## Testes

```bash
npm test
```

São 32 testes:

- **calendário**: meses sem escorregar, parcelas que fecham, fechamento no dia 31 e vencimento no mês seguinte;
- **regras**, com relógio controlado:
  - validações;
  - compra parcelada e limite;
  - transferência;
  - ciclo da fatura até paga e o pagamento fora das despesas;
  - orçamento (perto, passou, ritmo);
  - previsão com conta fixa atrasada e fatura;
  - metas e patrimônio;
  - importação OFX em Windows-1252 e CSV sem duplicar;
- **API**: chave, erros por campo, fluxo do cartão e importação com o arquivo cru;
- **interface React** com Testing Library: chave, contas e cartão, compra parcelada, transferência, meta e visão geral.

## Projetos relacionados

Quatro projetos de finanças, cada um para um público:

- [#17 Dashboard financeiro](https://github.com/CodeWhispering/financial-dashboard): pessoa física, pelo extrato: importa OFX/CSV do banco e categoriza por regras.
- [#37 API financeira](https://github.com/CodeWhispering/finance-api): empresa, pelo caixa: contas a pagar e a receber, juros, fluxo projetado e conciliação.
- [#65 Controle de despesas empresariais](https://github.com/CodeWhispering/expense-tracker): empresa, pelas despesas da equipe: comprovantes, política, aprovação e reembolso.
- **#93 Finanças pessoais com cartão, metas e patrimônio (este):** pessoa física, pelo planejamento: cartão com fatura, orçamento, metas e patrimônio.

## Revisão de segurança

O que foi conferido, o que foi corrigido e o que falta antes de produção está em [SECURITY.md](SECURITY.md).

## Licença

MIT
