# Painel de observabilidade

Tela `/sistema/observabilidade` (somente perfil **ADMIN**) com a saúde dos dois backends,
do host, do MySQL, da fila do RabbitMQ, do ETL de nota fiscal e do envio de mensagens.

O painel foi desenhado a partir do protótipo de referência, mas **só exibe número que o
projeto realmente produz**. Onde a fonte não existe, a tela mostra `—` em vez de estimar.

## Como abrir

1. Suba os dois backends (`.\start-backends.ps1`) e o frontend (`npm run dev` em
   `frontend/clinica podologia/react-app`).
2. Entre no sistema com um usuário **ADMIN** e clique em **Observabilidade** no menu.

Controles da tela: janela dos contadores de negócio (1h / 24h / 7d), intervalo de
atualização (15s / 30s / 1min / pausado), botão de recarga manual e alternância de
tema claro/escuro (o tema fica salvo no navegador).

## Arquitetura

Cada backend expõe **um** endpoint de leitura que devolve o retrato completo do processo:

| Serviço | Endpoint | Acesso |
| --- | --- | --- |
| `esteticaFernandaLima` (8080) | `GET /observabilidade/resumo?janelaHoras=24` | JWT com `ROLE_ADMIN` |
| `ordem-servico-ms` (8081) | `GET /observabilidade/resumo` | aberto, como os demais endpoints do MS |

O frontend lê os dois em paralelo (`src/services/observabilidadeService.js`). Um serviço
fora do ar não impede a leitura do outro: ele aparece como **Serviço fora** com o motivo.
O painel distingue "não respondeu" (rede/porta/CORS) de "respondeu recusando" (401/403/404).

### Por que um endpoint próprio e não só o Actuator

`/actuator/health` do monólito responde apenas `{"status":"UP"}` (sem `show-details`) e
`/actuator/metrics` não entrega percentis. Como o `application.properties` real não é
versionado, qualquer solução baseada em configuração dependeria de ajuste manual em cada
ambiente. O endpoint próprio lê as mesmas fontes direto no processo e funciona sem
configuração extra. `/actuator/health` continua sendo o health check do deploy.

## De onde vem cada número

| Bloco do painel | Fonte |
| --- | --- |
| CPU, memória e disco do host | `OperatingSystemMXBean` e `File.getTotalSpace/getUsableSpace` |
| Heap, threads, uptime, CPU do processo | `MemoryMXBean`, `ThreadMXBean`, `RuntimeMXBean` |
| Latência, requisições e erros por módulo | `http.server.requests` do Micrometer, agrupado por prefixo de URI no próprio serviço |
| Banco MySQL | `Connection.isValid` cronometrado + `HikariPoolMXBean` (ativas, idle, total, fila) |
| Fila RabbitMQ (mensagens, consumidores, DLQ) | `RabbitAdmin.getQueueInfo` no microserviço |
| Nota fiscal (ETL) | tabelas `nota_fiscal_importacao`, `nota_fiscal_item`, `nota_fiscal_job` |
| Mensagens & IA | tabelas `mensagem` e `lembrete` + flags `mensagens.ai.enabled` e `mensagens.provider` |
| Logs recentes e contagem por nível | tabela `logs` (preenchida pelo `LoggingAspect`) |
| Extração por IA configurada | presença do bean `ExtracaoNotaClient` (criado só com `GEMINI_API_KEY`) |

O assistente de IA da dashboard (`/assistente-ia`) tem grupo próprio na tabela de módulos,
porque é o caminho mais lento da API: chama a OpenAI de forma síncrona com timeout de 10s.
As falhas dele aparecem sozinhas no painel sem instrumentação extra: o `AssistenteIAService`
está no pacote `service`, então o `LoggingAspect` grava cada exceção como `ERROR` na tabela
`logs`, que alimenta o card de logs, o contador por nível e o alerta de erros.

Detalhes que valem atenção ao ler a tela:

- **Requisições e erros são acumulados desde a subida do serviço.** O painel converte isso
  em requisições/min comparando duas leituras consecutivas; na primeira leitura usa a média
  desde a subida e diz qual base está usando.
- **p95 e latência máxima** vêm da janela móvel de 5 minutos do Micrometer, ligada em código
  (`ObservabilidadeMetricasConfig` / `MetricasObservabilidadeConfig`). O p95 de um módulo é o
  maior p95 entre as rotas que ele agrupa, limitado ao máximo medido — percentis de
  histogramas diferentes não se somam.
- **As rotas `/observabilidade` e `/actuator` são excluídas** dos contadores, para o painel
  não medir o próprio polling.
- **O serviço de observabilidade fica fora do pacote `service`** de propósito: o
  `LoggingAspect` intercepta `service.*` e gravaria duas linhas na tabela `logs` a cada
  leitura, poluindo o dado que a própria tela mostra.
- A entidade `Log` ganhou os índices `(nivel, data_criacao)` e `(data_criacao)`. Com
  `ddl-auto=update` eles são criados na subida; sem eles as consultas de log varrem a tabela
  inteira, que cresce rápido.

## Alertas

A lista de alertas tem duas origens, juntadas e ordenadas por severidade:

- **Backend** — regras de negócio e infraestrutura do próprio serviço: job de nota travado
  (lease vencido), falhas `PROVEDOR_INDISPONIVEL`, extração por IA desligada, imagens de nota
  sem remoção confirmada, falhas de envio de mensagem, linhas `ERROR` nos logs, banco
  inacessível, threads esperando conexão, DLQ com mensagens, fila sem consumidor.
- **Frontend** — limites de SLO em `src/config/observabilidadeConfig.js`: p95 acima de 800 ms,
  erro 5xx acima de 2%, CPU acima de 85%, heap acima de 85%, memória acima de 90%, disco
  acima de 85%, serviço fora do ar.

Severidade sugerida: **ALTO** exige ação no mesmo dia, **MÉDIO** entra na fila da semana,
**BAIXO** é acompanhamento.

## Produção

O `nginx.conf` do frontend ganhou duas regras: `/observabilidade` vai para o cluster do
backend principal e `/ms-observabilidade/` é reescrito para `/observabilidade/` no
microserviço (os dois serviços usam o mesmo caminho e colidiriam na mesma origem).

Variáveis opcionais do frontend:

| Variável | Padrão | Quando usar |
| --- | --- | --- |
| `VITE_OBSERVABILIDADE_PATH` | `/observabilidade/resumo` | mudar o caminho do backend principal |
| `VITE_MS_OBSERVABILIDADE_PATH` | `/observabilidade/resumo` | usar `/ms-observabilidade/resumo` quando frontend e MS estiverem na mesma origem |
| `VITE_OBSERVABILIDADE_TIMEOUT_MS` | `8000` | ajustar o tempo limite de cada leitura |

## Limites conhecidos

- **Sem histórico.** Os gráficos são montados durante a sessão da tela; ao recarregar a
  página a série começa de novo. Histórico de verdade exige
  `micrometer-registry-prometheus` + Prometheus (e Grafana para dashboards longos).
- **Sem p95 agregado exato** por serviço, pelo motivo descrito acima.
- **Logs do microserviço não aparecem.** Ele escreve só no stdout do container; use
  `docker logs ordem-servico-ms`. Centralizar exigiria Loki ou CloudWatch.
- **Sem tracing distribuído** entre o monólito e o MS (seria `micrometer-tracing` + Zipkin/Tempo).
- **Disponibilidade de 30 dias** não é exibida porque nada no projeto guarda esse histórico.
- O código de coleta de host/JVM/HTTP/banco está duplicado nos dois módulos Maven, que são
  independentes e não compartilham biblioteca.

## Pendências levantadas durante a construção do painel

São problemas do projeto que o painel expôs, não tarefas dele. Em ordem de prioridade:

1. **Volume da tabela `logs`.** O `LoggingAspect` grava duas linhas `INFO` por chamada de
   qualquer método de `service`, sem retenção, e essa tabela é a fonte do card de logs. O
   certo é parar de gravar `INFO` no banco (o stdout já tem) ou criar rotina de expurgo.
   Os índices adicionados em `Log` resolvem a leitura, não o crescimento.
2. **Rotas ausentes no proxy do nginx.** `/assistente-ia`, `/lembretes`, `/mensagens` e
   `/estoque/notas` não estão no regex que encaminha para o backend. Se o frontend em
   produção usa URL absoluta (`VITE_API_BASE_URL`), não há impacto; se usa a mesma origem,
   essas quatro features respondem `index.html` e falham em silêncio.
3. **`/assistente-ia` sem restrição de perfil.** Qualquer usuário autenticado, inclusive
   `USER`, dispara chamada paga à OpenAI. Comparar com `/observabilidade`, que é ADMIN-only.
4. **Suíte de testes vermelha e invisível.** 27 testes falham na `main` (Cliente, Combo e
   Serviço/Produto, desatualizados em relação a mudanças de regra) e os workflows rodam com
   `-DskipTests`, então ninguém vê.
5. **Consumo de token da IA não é medido.** A resposta da OpenAI traz `usage`
   (prompt/completion/total tokens) e o código descarta. Só vale instrumentar com
   persistência: counter do Micrometer zera a cada deploy e não serve para controle de custo.

## O que foi verificado

Com o backend principal rodando contra H2 (JDK 25, perfil temporário):

- contexto sobe com os novos beans e todas as consultas JPQL novas são validadas na subida;
- `GET /observabilidade/resumo` responde **200** com o payload completo (host, JVM, HTTP com
  p95 por módulo, pool do Hikari, nota fiscal, mensageria, logs, contadores e alertas);
- sem token responde **401**; `janelaHoras=9999` é limitado a **168**;
- o polling do painel não entra nos contadores de requisição.

Não foi possível executar o microserviço nesta máquina (ele exige Flyway, que não suporta
H2 com as dependências atuais, e não há MySQL nem RabbitMQ local). O código dele compila e
segue o mesmo padrão já exercitado no backend principal; o bloco de filas depende de um
broker acessível para ser exercitado de verdade. O frontend também não pôde ser compilado
aqui: o Vite 7 exige Node 20 e a máquina tem Node 16 — os arquivos novos foram validados
sintaticamente com esbuild.
