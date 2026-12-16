# Notas da API da Pluggy para este projeto

Tiradas da documentação pública. Se estas notas e a documentação divergirem, vale a documentação (links no fim).

## Endpoints usados

| Endpoint | Parâmetros | Paginação | Para quê |
| --- | --- | --- | --- |
| `POST /auth` | corpo `{"clientId", "clientSecret"}` | não tem | devolve `apiKey`, válida por 2 horas |
| `GET /items/{id}` | | não tem | saúde da conexão |
| `GET /items/{id}/resources` | `status` (opcional) | `page` | o que o banco declarou no consentimento |
| `GET /accounts` | `itemId` | `page` | contas e cartões |
| `GET /v2/transactions` | `accountId` (obrigatório), `dateFrom`, `dateTo`, `createdAtFrom`, `ids` | cursor `next` | lançamentos de uma conta ou cartão |
| `GET /bills` | `accountId` do cartão, `page`, `pageSize` | `page` | faturas |
| `GET /investments` | `itemId`, `page`, `pageSize` | `page` | posições |
| `GET /investments/{id}/transactions` | | `page` | aplicações e resgates |
| `GET /loans` | `itemId` | `page` | contratos de crédito |

Paginação por cursor: a resposta traz `results` e `next`. `next` é a query string pronta da próxima página (`?accountId=...&after=...`); anexe ao caminho como veio e pare quando for `null`. Não monte nem decodifique `after`. Não existe `pageSize` em `/v2/transactions`: são sempre 500 por página.

Paginação por página: a resposta traz `total`, `totalPages`, `page` e `results`. Peça `page=1`, `2`... até `totalPages`. Onde `pageSize` existe, não passe mais que 500.

Erros vêm como `{"code", "codeDescription", "message"}`. `codeDescription`, quando presente, é o identificador estável para decidir o que fazer. A API só acrescenta campos às respostas, nunca remove: ignore os que não conhecer.

## Campos que importam

### Item

- Saudável é `status` `UPDATED` com `executionStatus` `SUCCESS`. Qualquer outra combinação merece aviso no dashboard.
- `lastUpdatedAt`: data da última coleta. É a "idade" do dado.
- `consentExpiresAt`: validade do consentimento, quando houver.
- `error`, `userAction`, `statusDetail` (situação e avisos por produto).
- `products` e `connector.products`: o que o item coleta e o que o conector suporta.
- `resourcesCollectedAt` e `hasResourcesPendingAuthorization`: ver "Recursos" abaixo.
- `nextAutoSyncAt` vem `null` nos items do conector MeuPluggy. Não é erro.

### Conta (`/accounts`)

- `type`: `BANK` ou `CREDIT`. `subtype`: `CHECKING_ACCOUNT`, `SAVINGS_ACCOUNT` ou `CREDIT_CARD`.
- `balance`: em `BANK` é o saldo disponível; em `CREDIT` é o valor devido (limite usado).
- `number`: número da conta, ou os 4 últimos dígitos do cartão.
- `bankData`: `closingBalance`, `automaticallyInvestedBalance`, limites de cheque especial.
- `creditData`: `balanceCloseDate`, `balanceDueDate`, `creditLimit`, `availableCreditLimit`, `minimumPayment`, `brand`, `level`.
- Caixinhas e cofrinhos: não está documentado onde aparecem para cada banco (podem vir em `/investments`, em `bankData` ou não vir). Confira na sua conexão.

### Transação (`/v2/transactions`)

- `id`, `accountId`, `date` (UTC), `description`, `descriptionRaw`, `amount`, `currencyCode`.
- Compra em moeda estrangeira (observado na prática, não aparece na documentação): `amount` vem na moeda original (`currencyCode` = `USD`) e `amountInAccountCurrency` traz o valor convertido para a moeda da conta (reais). Some com o `amount` direto e a fatura fica errada.
- `type`: `DEBIT` (saída) ou `CREDIT` (entrada). `status`: `PENDING` ou `POSTED`.
- Sinal em cartão: positivo é compra (aumenta a dívida), negativo é pagamento ou estorno.
- `operationType`: classificação do banco. Em conta: `PIX`, `TED`, `BOLETO`, `CARTAO`, `OPERACAO_CREDITO`, `RENDIMENTO_APLIC_FINANCEIRA`, entre outros. Em cartão: `PAGAMENTO_FATURA`, `ESTORNO`, `CASHBACK`, entre outros. Útil para achar pagamento de fatura e parcela de empréstimo sem depender da descrição.
- `creditCardMetadata`: `installmentNumber`, `totalInstallments`, `purchaseDate`, `billId` (liga a compra à fatura), `cardNumber`.
- `category`: pode vir nula. `merchant`: depende de plano pago.
- `providerId`: id da transação no banco, só em conexões de Open Finance. É o melhor identificador estável, quando vier.
- `paymentData`: pagador e recebedor de Pix e transferências, com nome e CPF/CNPJ.

### Fatura (`/bills`)

- `dueDate`, `billClosingDate`, `totalAmount`, `minimumPaymentAmount`, `financeCharges`, `payments`.

### Investimento (`/investments`)

- `type`: `FIXED_INCOME`, `SECURITY`, `MUTUAL_FUND`, `EQUITY`, `ETF` ou `COE`. `subtype` detalha (CDB, previdência, ação).
- `balance` é o valor líquido atual; `amount` é o bruto. Para patrimônio, use `balance`.
- `date` é a data de referência do valor. `dueDate`, `issuer`, `rate` e `rateType` descrevem o papel.

### Empréstimo (`/loans`)

- `kind`: `LOAN`, `FINANCING`, `INVOICE_FINANCING` ou `UNARRANGED_ACCOUNT_OVERDRAFT`.
- `payments.contractOutstandingBalance` é o saldo devedor. `contractAmount` é o valor contratado: não serve de substituto.
- `installments`: `paidInstallments`, `dueInstallments`, `totalNumberOfInstallments`.
- `productName`, `contractDate`, `dueDate`, `firstInstallmentDueDate`, `CET`, `interestRates`.

### Recursos (`/items/{id}/resources`)

Lista o que o banco declarou para o consentimento, sem misturar com o que a Pluggy coletou.

- `type`: `ACCOUNT`, `CREDIT_CARD_ACCOUNT`, os de crédito (`LOAN`, `FINANCING`, `INVOICE_FINANCING`, `UNARRANGED_ACCOUNT_OVERDRAFT`) e os de investimento (`BANK_FIXED_INCOME`, `CREDIT_FIXED_INCOME`, `VARIABLE_INCOME`, `TREASURE_TITLE`, `FUND`).
- `status`: `AVAILABLE` (o banco compartilha; se o dado não veio, é falha de coleta), `PENDING_AUTHORISATION` (falta o titular autorizar no app do banco), `UNAVAILABLE`, `TEMPORARILY_UNAVAILABLE`.
- Lista vazia só significa "o banco não compartilhou nada" quando `resourcesCollectedAt` do item está preenchido. Se estiver `null`, a lista nunca foi lida.

## Estratégia de sincronização recomendada

O volume de uma pessoa é pequeno (poucas páginas por conta), então a rotina diária pode ser simples e completa:

1. Leia `GET /items/{id}`. Se não estiver `UPDATED` com `SUCCESS`, registre o aviso e não altere os dados já gravados desse banco.
2. Se `lastUpdatedAt` for igual ao da execução anterior, não há dado novo: pule o resto.
3. Baixe todas as transações de cada conta e faça upsert pelo `id`.
4. Reconcilie: o que está na base para aquela conta, tem data dentro do período devolvido e não veio mais, marque como removido (com data), sem apagar. A Pluggy apaga e recria transações de cartão perto do fechamento da fatura, e uma exclusão pode ser revertida depois. Não faça isso se a resposta veio vazia.
5. Não apague o que for mais antigo que o período devolvido: é o histórico que a base local acumula além dos 12 meses.
6. Anotações manuais (categoria, observação) não podem depender do `id`. Use `providerId` quando existir; senão, `accountId` + `date` + `amount` + `description`.
7. Reconectar um banco cria um item novo, e as mesmas transações voltam com `id` novos. Case pelo `providerId` ou pelos atributos antes de inserir.

## Dados pessoais nos campos

`owner` e `taxNumber` (contas) e `paymentData` (nome e CPF/CNPJ de quem pagou ou recebeu) são dados pessoais, seus e de terceiros. Grave só o que o dashboard usa. O nome da contraparte costuma bastar; o documento, não.

## Diagnóstico com o MCP da Pluggy

O MCP de documentação (`https://mcp.pluggy.ai/mcp`) funciona sem login. Com login na conta do Dashboard, o mesmo servidor oferece ferramentas de diagnóstico da própria aplicação, como `debug_item` e `get_execution_reports` (o que cada sincronização trouxe por produto). É opcional.

## Suporte

Uso pessoal é atendido pela comunidade no Discord da Pluggy: https://discord.com/invite/EanrwJADby. Ao reportar, leve o id do item e, se for o caso, o `resourceId`.

## Fontes

- Uso pessoal com Meu Pluggy: https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use.md
- Regras do plano gratuito: https://www.pluggy.ai/meu-pluggy
- Item e conexões Meu Pluggy: https://docs.pluggy.ai/pt/docs/connections/item.md
- Recursos do item: https://docs.pluggy.ai/pt/docs/connections/resources.md
- Consentimentos: https://docs.pluggy.ai/pt/docs/connections/consents.md
- Autenticação: https://docs.pluggy.ai/pt/docs/authentication.md
- Conceitos básicos e paginação: https://docs.pluggy.ai/pt/docs/reference/basic-concepts.md
- Limites de requisição: https://docs.pluggy.ai/pt/docs/reference/rate-limits.md
- Contas: https://docs.pluggy.ai/pt/docs/products/accounts.md
- Transações: https://docs.pluggy.ai/pt/docs/products/transactions.md
- Ciclo da fatura e troca de `id`: https://docs.pluggy.ai/pt/docs/products/credit-card-statement-cycle.md
- Investimentos: https://docs.pluggy.ai/pt/docs/products/investments.md
- Empréstimos: https://docs.pluggy.ai/pt/docs/products/loans.md
- SDKs: https://docs.pluggy.ai/pt/docs/reference/server-sdks.md
- MCP: https://docs.pluggy.ai/en/docs/developer-tools/mcp
- Índice completo para agentes: https://docs.pluggy.ai/pt/llms.txt
