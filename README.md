# Dashboard Financeiro

Aplicativo web de finanças pessoais, em português, que roda no seu próprio computador. Junta contas, cartões, parcelas, dívidas e metas num lugar só e mostra quanto deve sobrar no fim do mês.

Os dados ficam em um banco SQLite na sua máquina. Não há conta para criar, nem servidor de terceiros, nem rastreamento.

> Todos os nomes e valores deste repositório são fictícios. Na primeira abertura o app mostra uma pessoa de exemplo; troque pelos seus dados nas telas.

![Tela inicial com dados fictícios](docs/inicio.png)

## O que ele faz

| Tela | Conteúdo |
| --- | --- |
| **Início** | Quanto deve sobrar nas contas no fim do mês, faturas abertas, patrimônio, próximos vencimentos e alertas |
| **Extrato** | Tudo o que entrou e saiu, com filtros, busca, nome personalizado, categoria (com o motivo da sugestão), reembolsos e gastos atípicos |
| **Cartões** | Fatura de cada cartão (fechada, aberta e futuras), composição, limites e parcelamentos |
| **Gastos** | Consumo por categoria e estabelecimento, comparação com o mesmo ponto do mês passado, cobranças recorrentes e orçamento |
| **Dívidas** | Financiamentos e empréstimos, quando cada um termina e simulador de antecipação |
| **Patrimônio** | O que você tem menos o que deve, projeção, independência financeira e nota de saúde financeira |
| **Planejamento** | Fluxo de caixa dos próximos meses, cenários, metas, simulador de imóvel, PLR, 13º e FGTS |
| **Assistente** | Perguntas em linguagem natural, respondidas com os cálculos do app e, se você quiser, uma IA que roda no seu PC |

Também funciona no celular pela rede de casa (PWA), tem tema claro e escuro, modo para ocultar valores e exportação em Excel, PDF, CSV e JSON.

![Dívidas, com a ordem para quitar](docs/dividas.png)

## Como rodar

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

**Windows:** dê dois cliques em `Abrir-Financeiro.cmd`. Na primeira vez ele instala as dependências; depois abre o app em `http://localhost:3200`. Para parar, feche a janela.

**Qualquer sistema:**

```bash
cd server
npm install
npm start
```

**Só para olhar, sem servidor:** abra o `index.html` no navegador. Os dados ficam no próprio navegador.

## De onde vêm os dados

Tudo pode ser lançado à mão. As integrações abaixo são opcionais.

### Open Finance (Pluggy)

Traz lançamentos, faturas, parcelas e saldos dos bancos que você conectar no [Meu Pluggy](https://meu.pluggy.ai), gratuito para uso pessoal.

1. Crie uma aplicação em [dashboard.pluggy.ai](https://dashboard.pluggy.ai) e conecte seus bancos.
2. Copie o `.env.example` para a pasta de dados (veja abaixo) com o nome `.env` e preencha.
3. Confira a conexão, sem mostrar valores: `node server/scripts/check_pluggy.js`

O servidor sincroniza ao abrir e a cada 6 horas, só com leitura (`POST /auth` e `GET`). As notas da API estão em [docs/pluggy-notas.md](docs/pluggy-notas.md).

### Cartão Porto Seguro

Para quem não tem este cartão no Open Finance: importe o PDF da fatura em **Conexões**. Com a fatura ainda aberta, dá para enviar prints da lista de compras; a leitura usa o OCR do Windows, no seu PC.

### CSV

Extrato no formato do Nubank (data, título, valor) e arquivos parecidos.

### IA local (opcional)

Com o [Ollama](https://ollama.com) aberto, o Assistente conversa livremente sobre os seus números sem que eles saiam do computador. Baixe o modelo com `ollama pull qwen3.5:4b`. Sem o Ollama, ele usa respostas prontas.

## Onde ficam os dados

| O quê | Onde |
| --- | --- |
| Base do app | `dashboard-financeiro-dados/financeiro.db`, na pasta do seu usuário |
| Cópia do Open Finance | `dashboard-financeiro-dados/pluggy.db` |
| Credenciais da Pluggy | `dashboard-financeiro-dados/.env` |

A pasta fica fora do projeto de propósito: nada disso entra no Git. O servidor guarda os 30 últimos estados como backup, e em **Configurações** dá para baixar e restaurar um arquivo `.json`.

## Segurança

- **Não há login.** Quem estiver na mesma rede e souber o endereço vê os seus dados. Use numa rede em que você confia.
- **Não publique este servidor na internet.** A API recusa acesso por domínio público e pedidos de outros sites, mas isso não substitui autenticação.
- O Client Secret da Pluggy dá acesso total aos seus dados pela API. Ele só deve existir no `.env` da pasta de dados.
- Da Pluggy, o app guarda os 4 últimos dígitos da conta e o nome da contraparte, nunca CPF ou CNPJ. Do PDF da fatura, descarta nome, CPF e endereço.

## Configuração

| Variável | Para quê | Padrão |
| --- | --- | --- |
| `PORT` | Porta do servidor | `3200` |
| `FINANCEIRO_DADOS` | Pasta dos dados | `~/dashboard-financeiro-dados` |
| `FINANCEIRO_ORIGENS` | Outras origens que podem chamar a API, separadas por vírgula | nenhuma |
| `PLUGGY_AUTO` | `0` desliga a sincronização automática | ligada |
| `OLLAMA_MODELO` | Modelo do Assistente | `qwen3.5:4b` |

## Estrutura

```
index.html, service-worker.js     frontend (sem build)
assets/js/
  data.js                         estado, dados de exemplo e sincronização
  finance.js                      motor financeiro: faturas, parcelas, dívidas e projeções
  categorias.js, classificacao.js, recorrencia.js, nomes.js, features.js
  import*.js                      CSV, Open Finance e fatura Porto
  ia-local.js, ai.js              assistente
  pages/                          uma tela por arquivo
server/
  src/                            Express, SQLite, Pluggy, leitura de PDF e OCR, Ollama
  scripts/                        verificação e sincronização da Pluggy
  test/                           testes com dados sintéticos
installer/                        atalho para o modo offline no Windows
```

## Testes

```bash
node server/test/rodar.mjs
```

Usam só dados inventados e pastas temporárias: não tocam nos seus dados nem chamam a Pluggy. O teste de OCR roda apenas no Windows.

## Tecnologias

JavaScript puro no frontend e Node.js, Express 5 e SQLite (`better-sqlite3`) no servidor. As bibliotecas do frontend vão junto para o app funcionar sem internet: [Chart.js](https://www.chartjs.org) (MIT), [jsPDF](https://github.com/parallax/jsPDF) e [AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) (MIT) e [SheetJS](https://sheetjs.com) (Apache 2.0).

## Aviso

Ferramenta de organização e simulação. As projeções usam premissas que você pode editar e não são recomendação de investimento. Projeto pessoal, sem vínculo com os bancos ou serviços citados.
