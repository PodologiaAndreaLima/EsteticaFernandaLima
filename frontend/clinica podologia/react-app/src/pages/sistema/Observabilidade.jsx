import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Chart from "chart.js/auto";
import "../../styles/Observabilidade.css";
import observabilidadeService from "../../services/observabilidadeService";
import OBSERVABILIDADE_CONFIG from "../../config/observabilidadeConfig";

const { INTERVALOS, INTERVALO_PADRAO_MS, JANELAS, JANELA_PADRAO_HORAS, PONTOS_SERIE, LIMITES } =
  OBSERVABILIDADE_CONFIG;

const CORES = {
  principal: "#6c63ff",
  ordens: "#b388ff",
  erro: "#e53935",
  limite: "#ff7ab6",
};

// ============ FORMATADORES ============

const SEM_DADO = "—";

const temValor = (valor) => valor !== null && valor !== undefined && !Number.isNaN(valor);

const formatarMs = (valor) => {
  if (!temValor(valor)) return SEM_DADO;
  if (valor >= 1000) return `${(valor / 1000).toFixed(1).replace(".", ",")} s`;
  return `${Math.round(valor)} ms`;
};

const formatarPercentual = (valor, casas = 0) =>
  temValor(valor) ? `${valor.toFixed(casas).replace(".", ",")}%` : SEM_DADO;

const formatarNumero = (valor) =>
  temValor(valor) ? new Intl.NumberFormat("pt-BR").format(valor) : SEM_DADO;

const formatarDecimal = (valor, casas = 1) =>
  temValor(valor) ? valor.toFixed(casas).replace(".", ",") : SEM_DADO;

const formatarBytes = (valor) => {
  if (!temValor(valor)) return SEM_DADO;
  const giga = valor / 1024 ** 3;
  if (giga >= 1) return `${giga.toFixed(1).replace(".", ",")} GB`;
  return `${(valor / 1024 ** 2).toFixed(0)} MB`;
};

const formatarHora = (valor) => {
  if (!valor) return SEM_DADO;
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return SEM_DADO;
  return data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
};

const formatarDataHora = (valor) => {
  if (!valor) return SEM_DADO;
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return SEM_DADO;
  return data.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatarDuracao = (segundos) => {
  if (!temValor(segundos) || segundos <= 0) return SEM_DADO;
  const dias = Math.floor(segundos / 86400);
  const horas = Math.floor((segundos % 86400) / 3600);
  const minutos = Math.floor((segundos % 3600) / 60);
  if (dias > 0) return `${dias}d ${horas}h`;
  if (horas > 0) return `${horas}h ${minutos}min`;
  return `${minutos}min`;
};

const proporcao = (parte, total) =>
  temValor(parte) && total > 0 ? (parte / total) * 100 : null;

const ROTULOS_STATUS = {
  OK: "Operacional",
  ATENCAO: "Atenção",
  CRITICO: "Crítico",
  FORA: "Serviço fora",
};

// ============ COMPONENTES AUXILIARES ============

const Marcador = ({ status }) => (
  <span className={`obs-marcador obs-marcador--${(status || "ok").toLowerCase()}`}>
    <i />
    {ROTULOS_STATUS[status] || status}
  </span>
);

const Barra = ({ rotulo, valor, textoValor, nivel }) => (
  <div className="obs-barra">
    <div className="obs-barra__topo">
      <span>{rotulo}</span>
      <strong>{textoValor}</strong>
    </div>
    <div className="obs-barra__trilha">
      <div
        className={`obs-barra__preenchimento obs-barra__preenchimento--${nivel || "normal"}`}
        style={{ width: `${Math.min(Math.max(valor || 0, 0), 100)}%` }}
      />
    </div>
  </div>
);

const Linha = ({ rotulo, valor, destaque }) => (
  <div className="obs-linha">
    <span>{rotulo}</span>
    <strong className={destaque ? `obs-valor--${destaque}` : undefined}>{valor}</strong>
  </div>
);

/**
 * Ícone "i" com explicação. Abre ao passar o mouse ou ao focar pelo teclado (Tab),
 * então funciona sem clique e é lido por leitor de tela via aria-label.
 */
const Ajuda = ({ texto, alinhar = "esquerda" }) => (
  <span className={`obs-ajuda obs-ajuda--${alinhar}`} tabIndex={0} aria-label={texto} role="note">
    <span className="obs-ajuda__icone" aria-hidden="true">i</span>
    <span className="obs-ajuda__balao" aria-hidden="true">{texto}</span>
  </span>
);

// Textos das explicações, num lugar só para facilitar revisão.
const AJUDA = {
  periodo:
    "Recorta só os números de negócio: notas fiscais, mensagens e contagem de logs. Latência, requisições e erros HTTP não mudam com este filtro.",
  intervalo:
    "De quanto em quanto tempo a tela busca dados novos nos dois backends. Em \"Pausado\" ela só atualiza quando você clicar em \"Atualizar agora\".",
  statusGeral:
    "Resumo de tudo: OK quando não há alertas, Atenção com alertas médios/baixos, Crítico com algum alerta alto e Fora quando algum backend não respondeu.",
  servicosNoAr:
    "Quantos backends responderam à última leitura: a API principal (porta 8080) e o microserviço de ordens de serviço (porta 8081).",
  p95:
    "Tempo de resposta em que 95% das requisições ficaram abaixo, nos últimos 5 minutos. Mostra o pior dos dois serviços. Acima do limite, os usuários começam a sentir lentidão.",
  taxaErro:
    "Porcentagem de requisições que falharam por erro do servidor (HTTP 5xx), ou seja, bug ou serviço quebrado. Erros 4xx (dados inválidos, sem permissão) não entram aqui.",
  reqMin:
    "Quantas chamadas os backends estão recebendo por minuto. Na primeira leitura é a média desde que os serviços subiram; depois, é medido entre uma leitura e outra.",
  ultimaNota:
    "Quando foi confirmada a última importação de nota fiscal, e quantas notas estão sendo lidas pela IA ou esperando revisão agora.",
  modulos:
    "Cada linha é uma parte da API (clientes, ordens, assistente IA...). p95 = tempo de resposta de 95% das chamadas; média = tempo médio; 4xx = erro de quem chamou; 5xx = erro do servidor. Requisições e erros contam desde que o serviço subiu.",
  graficoLatencia:
    "Como o p95 de cada serviço varia a cada leitura enquanto esta tela fica aberta. A linha tracejada é o limite aceitável. Ao recarregar a página o gráfico recomeça.",
  graficoTrafego:
    "Quantas requisições chegaram entre uma leitura e a seguinte; a parte vermelha são os erros 5xx. Precisa de pelo menos duas leituras para aparecer.",
  maquina:
    "Uso de CPU, memória e disco do computador onde os backends estão rodando. Como ele também roda navegador e IDE, os números são só referência e não geram alerta.",
  jvm:
    "Memória (heap) e threads de cada processo Java. Heap perto de 100% deixa o serviço lento e pode derrubá-lo por falta de memória.",
  mysql:
    "Conexões que cada serviço está usando do banco. Threads aguardando conexão indicam que o banco virou gargalo; o tempo de resposta mede um teste rápido de conexão.",
  rabbit:
    "Fila de eventos das ordens de serviço. Mensagens acumulando ou fila sem consumidor indicam que a dashboard detalhada vai ficar desatualizada. A dead letter guarda eventos que falharam.",
  notaFiscal:
    "Importação de notas fiscais por foto: a IA (Gemini) lê a nota, o usuário revisa e confirma. Jobs travados ou falhas indicam problema na leitura ou na chave da IA.",
  mensagens:
    "Lembretes e mensagens de WhatsApp: quantas mensagens a IA gerou, quantas foram enviadas e quantas falharam, além de quantos lembretes ainda aguardam envio.",
  alertas:
    "Problemas detectados agora, do mais grave para o menos grave. ALTO: resolver no mesmo dia. MÉDIO: entra na fila da semana. BAIXO: só acompanhar.",
  logs:
    "Últimos avisos (WARN) e erros (ERROR) das duas APIs, misturados por horário; a etiqueta mostra de qual serviço veio. É o primeiro lugar para olhar quando algo falha, como as recomendações da IA. Os logs do microserviço ficam em memória e zeram quando ele reinicia.",
};

const nivelPorLimite = (valor, limite) => {
  if (!temValor(valor)) return "normal";
  if (valor >= limite) return "critico";
  if (valor >= limite * 0.8) return "atencao";
  return "normal";
};

// ============ PÁGINA ============

const Observabilidade = () => {
  const [painel, setPainel] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregandoPrimeiraVez, setCarregandoPrimeiraVez] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [janelaHoras, setJanelaHoras] = useState(JANELA_PADRAO_HORAS);
  const [intervaloMs, setIntervaloMs] = useState(INTERVALO_PADRAO_MS);
  const [serie, setSerie] = useState([]);

  const latenciaRef = useRef(null);
  const trafegoRef = useRef(null);

  const carregar = useCallback(async () => {
    setAtualizando(true);
    const resultado = await observabilidadeService.carregarPainel(janelaHoras);

    if (resultado.success) {
      setPainel(resultado.data);
      setErro(null);
      setSerie((anterior) => {
        const ponto = {
          hora: formatarHora(resultado.data.lidoEm),
          latencias: {},
          requisicoes: 0,
          erros: 0,
        };
        resultado.data.servicos.forEach((servico) => {
          ponto.latencias[servico.id] = servico.resumo?.http?.latenciaP95Ms ?? null;
          if (servico.taxas?.base === "intervalo") {
            ponto.requisicoes += servico.taxas.requisicoesJanela || 0;
            ponto.erros += servico.taxas.erros5xxJanela || 0;
          }
        });
        return [...anterior, ponto].slice(-PONTOS_SERIE);
      });
    } else {
      setErro(resultado.error);
    }

    setAtualizando(false);
    setCarregandoPrimeiraVez(false);
  }, [janelaHoras]);

  // A janela muda o recorte dos contadores; a série de latência continua válida.
  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (!intervaloMs) return undefined;
    const timer = setInterval(carregar, intervaloMs);
    return () => clearInterval(timer);
  }, [carregar, intervaloMs]);

  useEffect(() => () => observabilidadeService.limparHistorico(), []);

  const servicos = painel?.servicos || [];
  const servicoPrincipal = servicos.find((servico) => servico.id === "principal");
  const servicoOrdens = servicos.find((servico) => servico.id === "ordens");
  const notaFiscal = servicoPrincipal?.resumo?.notaFiscal;
  const mensageria = servicoPrincipal?.resumo?.mensageria;
  const filas = servicoOrdens?.resumo?.filas;

  // ---- KPIs do topo ----
  const kpis = useMemo(() => {
    const disponiveis = servicos.filter((servico) => servico.disponivel);
    const p95 = disponiveis
      .map((servico) => servico.resumo?.http?.latenciaP95Ms)
      .filter(temValor);
    const requisicoes = disponiveis.reduce(
      (total, servico) => total + (servico.taxas?.requisicoesJanela || 0),
      0
    );
    const erros = disponiveis.reduce(
      (total, servico) => total + (servico.taxas?.erros5xxJanela || 0),
      0
    );
    const reqPorMinuto = disponiveis
      .map((servico) => servico.taxas?.reqPorMinuto)
      .filter(temValor)
      .reduce((total, valor) => total + valor, 0);
    const basePorIntervalo = disponiveis.some(
      (servico) => servico.taxas?.base === "intervalo"
    );

    return {
      p95Pior: p95.length ? Math.max(...p95) : null,
      taxaErro: requisicoes > 0 ? (erros / requisicoes) * 100 : requisicoes === 0 ? null : 0,
      requisicoes,
      erros,
      reqPorMinuto: disponiveis.length ? reqPorMinuto : null,
      basePorIntervalo,
    };
  }, [servicos]);

  const contagemAlertas = useMemo(() => {
    const alertas = painel?.alertas || [];
    return {
      alto: alertas.filter((alerta) => alerta.severidade === "ALTO").length,
      medio: alertas.filter((alerta) => alerta.severidade === "MEDIO").length,
      baixo: alertas.filter((alerta) => alerta.severidade === "BAIXO").length,
    };
  }, [painel]);

  // Logs das duas APIs numa lista só, do mais recente para o mais antigo.
  const logs = useMemo(
    () =>
      servicos
        .flatMap((servico) =>
          (servico.resumo?.logs || []).map((linha) => ({
            ...linha,
            servicoId: servico.id,
            servico: servico.id === "principal" ? "API principal" : "Ordens (MS)",
          }))
        )
        .sort((a, b) => String(b.dataCriacao).localeCompare(String(a.dataCriacao)))
        .slice(0, 40),
    [servicos]
  );

  const rotas = useMemo(
    () =>
      servicos.flatMap((servico) =>
        (servico.rotas || []).map((rota) => ({ ...rota, servico: servico.nome }))
      ),
    [servicos]
  );

  // ---- Gráfico de latência ----
  useEffect(() => {
    if (!latenciaRef.current || serie.length === 0) return undefined;

    const eixo = "#6f5b78";
    const grade = "rgba(90,47,115,0.08)";

    const grafico = new Chart(latenciaRef.current, {
      type: "line",
      data: {
        labels: serie.map((ponto) => ponto.hora),
        datasets: [
          ...servicos.map((servico) => ({
            label: servico.nome,
            data: serie.map((ponto) => ponto.latencias[servico.id] ?? null),
            borderColor: CORES[servico.id] || CORES.principal,
            backgroundColor: "transparent",
            tension: 0.35,
            borderWidth: 2,
            pointRadius: 2,
            spanGaps: true,
          })),
          {
            label: `Limite (${LIMITES.latenciaP95Ms} ms)`,
            data: serie.map(() => LIMITES.latenciaP95Ms),
            borderColor: CORES.limite,
            borderDash: [6, 6],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { labels: { color: eixo, boxWidth: 12, usePointStyle: true } },
          tooltip: {
            callbacks: {
              label: (contexto) =>
                `${contexto.dataset.label}: ${formatarMs(contexto.parsed.y)}`,
            },
          },
        },
        scales: {
          x: { ticks: { color: eixo }, grid: { color: grade } },
          y: {
            beginAtZero: true,
            ticks: { color: eixo, callback: (valor) => `${valor} ms` },
            grid: { color: grade },
          },
        },
      },
    });

    return () => grafico.destroy();
  }, [serie, servicos]);

  // ---- Gráfico de tráfego ----
  useEffect(() => {
    if (!trafegoRef.current || serie.length === 0) return undefined;

    const eixo = "#6f5b78";
    const grade = "rgba(90,47,115,0.08)";

    const grafico = new Chart(trafegoRef.current, {
      type: "bar",
      data: {
        labels: serie.map((ponto) => ponto.hora),
        datasets: [
          {
            label: "Requisições",
            data: serie.map((ponto) => ponto.requisicoes),
            backgroundColor: CORES.principal,
            borderRadius: 4,
            stack: "trafego",
          },
          {
            label: "Erros 5xx",
            data: serie.map((ponto) => ponto.erros),
            backgroundColor: CORES.erro,
            borderRadius: 4,
            stack: "trafego",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: eixo, boxWidth: 12, usePointStyle: true } },
        },
        scales: {
          x: { stacked: true, ticks: { color: eixo }, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { color: eixo, precision: 0 },
            grid: { color: grade },
          },
        },
      },
    });

    return () => grafico.destroy();
  }, [serie]);

  if (carregandoPrimeiraVez) {
    return (
      <div className="obs-container">
        <div className="obs-conteudo obs-carregando">Coletando sinais dos serviços...</div>
      </div>
    );
  }

  const janelaRotulo =
    JANELAS.find((janela) => janela.horas === janelaHoras)?.rotulo || `${janelaHoras}h`;

  return (
    <div className="obs-container">
      <div className="obs-conteudo">
        {/* ============ CABEÇALHO ============ */}
        {/* div, e nao <header>: o CSS do site institucional aplica
            position: fixed na tag header e ela vazaria para esta tela. */}
        <div className="obs-cabecalho">
          <div>
            <div className="obs-sobretitulo">Fernanda Lima Beauty Care · Observabilidade</div>
            <h1>Saúde do sistema — web e backend</h1>
            <div className="obs-subtitulo">
              Ambiente local · Spring Boot (API principal + ordem-servico-ms) · MySQL ·
              RabbitMQ · Gemini (nota fiscal) · OpenAI (mensagens e assistente)
            </div>
          </div>

          <div className="obs-controles">
            {/* Período: só recorta os contadores de negócio (nota fiscal, mensagens e logs).
                Latência, requisições e erros HTTP não dependem dele. */}
            <div className="obs-controle">
              <span className="obs-controle__rotulo">
                Período dos contadores <Ajuda texto={AJUDA.periodo} alinhar="direita" />
              </span>
              <div className="obs-grupo-botoes" role="group" aria-label="Período dos contadores">
                {JANELAS.map((janela) => (
                  <button
                    key={janela.horas}
                    type="button"
                    className={janelaHoras === janela.horas ? "ativo" : ""}
                    onClick={() => setJanelaHoras(janela.horas)}
                    title={`Notas, mensagens e logs das últimas ${janela.rotulo}`}
                  >
                    {janela.rotulo}
                  </button>
                ))}
              </div>
            </div>

            <div className="obs-controle">
              <span className="obs-controle__rotulo">
                Atualizar a cada <Ajuda texto={AJUDA.intervalo} alinhar="direita" />
              </span>
              <div className="obs-grupo-botoes" role="group" aria-label="Atualizar a cada">
                {INTERVALOS.map((intervalo) => (
                  <button
                    key={intervalo.rotulo}
                    type="button"
                    className={intervaloMs === intervalo.ms ? "ativo" : ""}
                    onClick={() => setIntervaloMs(intervalo.ms)}
                  >
                    {intervalo.rotulo}
                  </button>
                ))}
              </div>
            </div>

            <button type="button" className="obs-botao" onClick={carregar} disabled={atualizando}>
              {atualizando ? "Lendo..." : "Atualizar agora"}
            </button>

            <div className="obs-atualizado">
              Última leitura às <strong>{formatarHora(painel?.lidoEm)}</strong>
            </div>
          </div>
        </div>

        {erro && <div className="obs-aviso-erro">{erro}</div>}

        {/* ============ KPIs ============ */}
        <section className="obs-kpis">
          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Status geral <Ajuda texto={AJUDA.statusGeral} />
            </span>
            <strong
              className={`obs-kpi__valor obs-valor--${(painel?.statusGeral || "ok").toLowerCase()}`}
            >
              {ROTULOS_STATUS[painel?.statusGeral] || SEM_DADO}
            </strong>
            <span className="obs-kpi__nota">
              {contagemAlertas.alto} alto · {contagemAlertas.medio} médio ·{" "}
              {contagemAlertas.baixo} baixo
            </span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Serviços no ar <Ajuda texto={AJUDA.servicosNoAr} />
            </span>
            <strong className="obs-kpi__valor">
              {painel?.servicosNoAr}/{painel?.servicosTotal}
            </strong>
            <span className="obs-kpi__nota">
              {servicos
                .map((servico) => `${servico.nome}: ${servico.disponivel ? "no ar" : "fora"}`)
                .join(" · ")}
            </span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Latência p95 (pior serviço) <Ajuda texto={AJUDA.p95} />
            </span>
            <strong
              className={`obs-kpi__valor obs-valor--${nivelPorLimite(
                kpis.p95Pior,
                LIMITES.latenciaP95Ms
              )}`}
            >
              {formatarMs(kpis.p95Pior)}
            </strong>
            <span className="obs-kpi__nota">limite: {LIMITES.latenciaP95Ms} ms · janela de 5 min</span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Taxa de erro (5xx) <Ajuda texto={AJUDA.taxaErro} />
            </span>
            <strong
              className={`obs-kpi__valor obs-valor--${nivelPorLimite(
                kpis.taxaErro,
                LIMITES.taxaErroPercentual
              )}`}
            >
              {formatarPercentual(kpis.taxaErro, 1)}
            </strong>
            <span className="obs-kpi__nota">
              limite: {LIMITES.taxaErroPercentual}% · {formatarNumero(kpis.erros)} de{" "}
              {formatarNumero(kpis.requisicoes)} requisições
            </span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Requisições/min <Ajuda texto={AJUDA.reqMin} />
            </span>
            <strong className="obs-kpi__valor">{formatarDecimal(kpis.reqPorMinuto, 1)}</strong>
            <span className="obs-kpi__nota">
              {kpis.basePorIntervalo
                ? "medido entre as duas últimas leituras"
                : "média desde a subida dos serviços"}
            </span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">
              Última nota confirmada <Ajuda texto={AJUDA.ultimaNota} alinhar="direita" />
            </span>
            <strong className="obs-kpi__valor obs-kpi__valor--texto">
              {notaFiscal ? formatarDataHora(notaFiscal.ultimaConfirmacao) : SEM_DADO}
            </strong>
            <span className="obs-kpi__nota">
              {notaFiscal
                ? `${notaFiscal.processando} em processamento · ${notaFiscal.emRevisao} em revisão`
                : "resumo do backend principal indisponível"}
            </span>
          </article>
        </section>

        {/* ============ SERVIÇOS E MÓDULOS ============ */}
        <section className="obs-cartao">
          <div className="obs-cartao__cabecalho">
            <h2>
                Serviços e módulos <Ajuda texto={AJUDA.modulos} />
              </h2>
            <span className="obs-fonte">
              Onde a API está lenta ou falhando, parte por parte
            </span>
          </div>

          <div className="obs-servicos-resumo">
            {servicos.map((servico) => (
              <div key={servico.id} className="obs-servico">
                <div className="obs-servico__topo">
                  <strong>{servico.nome}</strong>
                  <Marcador status={servico.status} />
                </div>
                <span className="obs-servico__detalhe">{servico.detalhe}</span>
                {servico.disponivel ? (
                  <div className="obs-servico__numeros">
                    <span>
                      p95 <strong>{formatarMs(servico.resumo?.http?.latenciaP95Ms)}</strong>
                    </span>
                    <span>
                      média <strong>{formatarMs(servico.resumo?.http?.latenciaMediaMs)}</strong>
                    </span>
                    <span>
                      req/min <strong>{formatarDecimal(servico.taxas?.reqPorMinuto, 1)}</strong>
                    </span>
                    <span>
                      5xx <strong>{formatarNumero(servico.taxas?.erros5xxJanela)}</strong>
                    </span>
                    <span>
                      no ar há <strong>{formatarDuracao(servico.resumo?.jvm?.uptimeSegundos)}</strong>
                    </span>
                  </div>
                ) : (
                  <div className="obs-servico__falha">{servico.erro}</div>
                )}
              </div>
            ))}
          </div>

          <div className="obs-tabela-envolvente">
            <table className="obs-tabela">
              <thead>
                <tr>
                  <th>Módulo</th>
                  <th>Serviço</th>
                  <th>Latência p95</th>
                  <th>Latência média</th>
                  <th>Req/min</th>
                  <th>Requisições</th>
                  <th>Erros 4xx</th>
                  <th>Erros 5xx</th>
                </tr>
              </thead>
              <tbody>
                {rotas.length === 0 && (
                  <tr>
                    <td colSpan={8} className="obs-tabela__vazio">
                      Nenhuma requisição registrada desde a subida dos serviços. Use o sistema e o
                      painel começa a preencher.
                    </td>
                  </tr>
                )}
                {rotas.map((rota) => (
                  <tr key={`${rota.servico}-${rota.grupo}`}>
                    <td>{rota.grupo}</td>
                    <td className="obs-tabela__secundario">{rota.servico}</td>
                    <td
                      className={`obs-tabela__numero obs-valor--${nivelPorLimite(
                        rota.latenciaP95Ms,
                        LIMITES.latenciaP95Ms
                      )}`}
                    >
                      {formatarMs(rota.latenciaP95Ms)}
                    </td>
                    <td className="obs-tabela__numero">{formatarMs(rota.latenciaMediaMs)}</td>
                    <td className="obs-tabela__numero">
                      {formatarDecimal(rota.taxas?.reqPorMinuto, 1)}
                    </td>
                    <td className="obs-tabela__numero">{formatarNumero(rota.requisicoes)}</td>
                    <td className="obs-tabela__numero">{formatarNumero(rota.erros4xx)}</td>
                    <td
                      className={`obs-tabela__numero ${
                        rota.erros5xx > 0 ? "obs-valor--critico" : ""
                      }`}
                    >
                      {formatarNumero(rota.erros5xx)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="obs-rodape-nota">
            Requisições e erros são acumulados desde a subida de cada serviço. p95 e latência máxima
            vêm da janela móvel de 5 minutos do Micrometer; o p95 do módulo é o maior p95 entre as
            rotas que ele agrupa.
          </p>
        </section>

        {/* ============ GRÁFICOS ============ */}
        <section className="obs-graficos">
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Latência p95 por serviço <Ajuda texto={AJUDA.graficoLatencia} />
              </h2>
              <span className="obs-fonte">
                Série montada a cada leitura · linha tracejada = limite de {LIMITES.latenciaP95Ms} ms
              </span>
            </div>
            <div className="obs-grafico">
              <canvas ref={latenciaRef} />
            </div>
          </article>

          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Requisições por intervalo <Ajuda texto={AJUDA.graficoTrafego} />
              </h2>
              <span className="obs-fonte">
                Diferença entre leituras consecutivas · erros 5xx empilhados
              </span>
            </div>
            <div className="obs-grafico">
              <canvas ref={trafegoRef} />
            </div>
            {serie.length < 2 && (
              <p className="obs-rodape-nota">
                A primeira leitura serve de referência: as barras aparecem a partir da segunda
                coleta.
              </p>
            )}
          </article>
        </section>

        {/* ============ INFRAESTRUTURA ============ */}
        <section className="obs-infra">
          {/* Servidor */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Máquina local <Ajuda texto={AJUDA.maquina} />
              </h2>
              <Marcador
                status={
                  servicoPrincipal?.disponivel || servicoOrdens?.disponivel ? "OK" : "FORA"
                }
              />
            </div>
            {(() => {
              const servidor =
                servicoPrincipal?.resumo?.servidor || servicoOrdens?.resumo?.servidor;
              if (!servidor) {
                return <p className="obs-rodape-nota">Sem leitura disponível.</p>;
              }
              const memoria = proporcao(servidor.memoriaUsadaBytes, servidor.memoriaTotalBytes);
              const discoUsado =
                servidor.discoTotalBytes > 0
                  ? servidor.discoTotalBytes - servidor.discoLivreBytes
                  : null;
              const disco = proporcao(discoUsado, servidor.discoTotalBytes);
              return (
                <>
                  <Barra
                    rotulo="CPU do host"
                    valor={servidor.cpuPercentual}
                    textoValor={formatarPercentual(servidor.cpuPercentual)}
                    nivel={nivelPorLimite(servidor.cpuPercentual, LIMITES.cpuPercentual)}
                  />
                  <Barra
                    rotulo="Memória do host"
                    valor={memoria}
                    textoValor={
                      temValor(memoria)
                        ? `${formatarPercentual(memoria)} · ${formatarBytes(
                            servidor.memoriaUsadaBytes
                          )} de ${formatarBytes(servidor.memoriaTotalBytes)}`
                        : SEM_DADO
                    }
                    nivel={nivelPorLimite(memoria, LIMITES.memoriaPercentual)}
                  />
                  <Barra
                    rotulo="Disco"
                    valor={disco}
                    textoValor={
                      temValor(disco)
                        ? `${formatarPercentual(disco)} · livre ${formatarBytes(
                            servidor.discoLivreBytes
                          )}`
                        : SEM_DADO
                    }
                    nivel={nivelPorLimite(disco, LIMITES.discoPercentual)}
                  />
                  <Linha rotulo="Processadores" valor={formatarNumero(servidor.processadores)} />
                </>
              );
            })()}
            <p className="obs-rodape-nota">
              Uso da máquina onde os backends estão rodando (o seu computador). Como ela também
              roda navegador, IDE e banco, os números servem de referência e não geram alerta.
            </p>
          </article>

          {/* JVM */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                JVM dos serviços <Ajuda texto={AJUDA.jvm} />
              </h2>
              <span className="obs-fonte">MemoryMXBean / ThreadMXBean</span>
            </div>
            {servicos.map((servico) => {
              const jvm = servico.resumo?.jvm;
              const heap = proporcao(jvm?.heapUsadoBytes, jvm?.heapMaximoBytes);
              return (
                <div key={servico.id} className="obs-bloco">
                  <div className="obs-bloco__titulo">{servico.nome}</div>
                  {jvm ? (
                    <>
                      <Barra
                        rotulo="Heap"
                        valor={heap}
                        textoValor={
                          temValor(heap)
                            ? `${formatarPercentual(heap)} · ${formatarBytes(
                                jvm.heapUsadoBytes
                              )} de ${formatarBytes(jvm.heapMaximoBytes)}`
                            : SEM_DADO
                        }
                        nivel={nivelPorLimite(heap, LIMITES.heapPercentual)}
                      />
                      <Linha
                        rotulo="Threads (atual / pico)"
                        valor={`${formatarNumero(jvm.threadsVivas)} / ${formatarNumero(
                          jvm.threadsPico
                        )}`}
                      />
                      <Linha
                        rotulo="CPU do processo"
                        valor={formatarPercentual(jvm.cpuProcessoPercentual, 1)}
                      />
                      <Linha
                        rotulo="No ar desde"
                        valor={`${formatarDataHora(jvm.iniciadoEm)} (${formatarDuracao(
                          jvm.uptimeSegundos
                        )})`}
                      />
                    </>
                  ) : (
                    <p className="obs-rodape-nota">{servico.erro || "Sem leitura."}</p>
                  )}
                </div>
              );
            })}
          </article>

          {/* MySQL */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Banco MySQL <Ajuda texto={AJUDA.mysql} />
              </h2>
              <span className="obs-fonte">Pool HikariCP de cada serviço</span>
            </div>
            {servicos.map((servico) => {
              const banco = servico.resumo?.banco;
              const uso = proporcao(banco?.conexoesAtivas, banco?.conexoesMaximas);
              return (
                <div key={servico.id} className="obs-bloco">
                  <div className="obs-bloco__titulo">
                    {servico.nome}
                    {banco && <Marcador status={banco.status === "OK" ? "OK" : "FORA"} />}
                  </div>
                  {banco ? (
                    <>
                      <Barra
                        rotulo="Conexões ativas"
                        valor={uso}
                        textoValor={`${formatarNumero(banco.conexoesAtivas)} / ${formatarNumero(
                          banco.conexoesMaximas
                        )}`}
                        nivel={nivelPorLimite(uso, 90)}
                      />
                      <Linha
                        rotulo="Tempo de resposta do teste"
                        valor={temValor(banco.latenciaMs) ? `${banco.latenciaMs} ms` : SEM_DADO}
                      />
                      <Linha
                        rotulo="Threads aguardando conexão"
                        valor={formatarNumero(banco.aguardando)}
                        destaque={banco.aguardando > 0 ? "critico" : undefined}
                      />
                      <Linha rotulo="Servidor" valor={banco.produto || SEM_DADO} />
                      {banco.detalhe && <p className="obs-rodape-nota">{banco.detalhe}</p>}
                    </>
                  ) : (
                    <p className="obs-rodape-nota">{servico.erro || "Sem leitura."}</p>
                  )}
                </div>
              );
            })}
          </article>

          {/* RabbitMQ */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Fila RabbitMQ <Ajuda texto={AJUDA.rabbit} />
              </h2>
              {filas && (
                <Marcador
                  status={
                    filas.status === "OK"
                      ? "OK"
                      : filas.status === "ATENCAO"
                      ? "ATENCAO"
                      : "FORA"
                  }
                />
              )}
            </div>
            {filas ? (
              <>
                <Linha rotulo="Exchange" valor={filas.exchange || SEM_DADO} />
                {filas.filas.map((fila) => (
                  <div key={fila.nome} className="obs-bloco">
                    <div className="obs-bloco__titulo">
                      {fila.nome}
                      <span className="obs-etiqueta">{fila.papel}</span>
                    </div>
                    <Linha
                      rotulo="Mensagens na fila"
                      valor={formatarNumero(fila.mensagens)}
                      destaque={
                        fila.papel === "dead letter" && fila.mensagens > 0 ? "critico" : undefined
                      }
                    />
                    <Linha rotulo="Consumidores ativos" valor={formatarNumero(fila.consumidores)} />
                  </div>
                ))}
                {filas.detalhe && <p className="obs-rodape-nota">{filas.detalhe}</p>}
                <p className="obs-rodape-nota">
                  Profundidade lida direto do broker (RabbitAdmin). A fila alimenta a dashboard
                  detalhada das ordens de serviço.
                </p>
              </>
            ) : (
              <p className="obs-rodape-nota">
                {servicoOrdens?.erro || "Resumo do microserviço indisponível."}
              </p>
            )}
          </article>

          {/* Nota fiscal */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Nota fiscal (ETL + Gemini) <Ajuda texto={AJUDA.notaFiscal} />
              </h2>
              {notaFiscal && (
                <Marcador
                  status={
                    notaFiscal.jobsPresos > 0 || !notaFiscal.extracaoIaConfigurada
                      ? "ATENCAO"
                      : "OK"
                  }
                />
              )}
            </div>
            {notaFiscal ? (
              <>
                <Linha rotulo="Em processamento agora" valor={formatarNumero(notaFiscal.processando)} />
                <Linha rotulo="Aguardando revisão" valor={formatarNumero(notaFiscal.emRevisao)} />
                <Linha
                  rotulo={`Confirmadas (${janelaRotulo})`}
                  valor={formatarNumero(notaFiscal.confirmadasJanela)}
                />
                <Linha
                  rotulo={`Falhas (${janelaRotulo})`}
                  valor={formatarNumero(notaFiscal.falhasJanela)}
                  destaque={notaFiscal.falhasJanela > 0 ? "critico" : undefined}
                />
                <Linha
                  rotulo={`Itens rejeitados na validação (${janelaRotulo})`}
                  valor={`${formatarNumero(notaFiscal.itensRejeitadosJanela)} de ${formatarNumero(
                    notaFiscal.itensJanela
                  )}`}
                />
                <Linha
                  rotulo="Jobs pendentes / travados"
                  valor={`${formatarNumero(notaFiscal.jobsPendentes)} / ${formatarNumero(
                    notaFiscal.jobsPresos
                  )}`}
                  destaque={notaFiscal.jobsPresos > 0 ? "critico" : undefined}
                />
                <Linha
                  rotulo="Extração por IA (Gemini)"
                  valor={notaFiscal.extracaoIaConfigurada ? "configurada" : "sem chave (503)"}
                  destaque={notaFiscal.extracaoIaConfigurada ? undefined : "atencao"}
                />
                {Object.keys(notaFiscal.falhasPorCodigo || {}).length > 0 && (
                  <p className="obs-rodape-nota">
                    Falhas por código:{" "}
                    {Object.entries(notaFiscal.falhasPorCodigo)
                      .map(([codigo, total]) => `${codigo} (${total})`)
                      .join(", ")}
                  </p>
                )}
              </>
            ) : (
              <p className="obs-rodape-nota">
                {servicoPrincipal?.erro || "Resumo do backend principal indisponível."}
              </p>
            )}
          </article>

          {/* Mensagens & IA */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Mensagens & IA (OpenAI) <Ajuda texto={AJUDA.mensagens} />
              </h2>
              {mensageria && (
                <Marcador status={mensageria.falhasJanela > 0 ? "ATENCAO" : "OK"} />
              )}
            </div>
            {mensageria ? (
              <>
                <Linha
                  rotulo={`Geradas (${janelaRotulo})`}
                  valor={formatarNumero(mensageria.geradasJanela)}
                />
                <Linha
                  rotulo={`Enviadas (${janelaRotulo})`}
                  valor={formatarNumero(mensageria.enviadasJanela)}
                />
                <Linha
                  rotulo={`Falhas (${janelaRotulo})`}
                  valor={formatarNumero(mensageria.falhasJanela)}
                  destaque={mensageria.falhasJanela > 0 ? "critico" : undefined}
                />
                <Linha
                  rotulo="Lembretes pendentes"
                  valor={formatarNumero(mensageria.lembretesPendentes)}
                />
                <Linha rotulo="Último envio" valor={formatarDataHora(mensageria.ultimoEnvio)} />
                <Linha rotulo="Provedor de envio" valor={mensageria.provedorEnvio || SEM_DADO} />
                <Linha
                  rotulo="Geração por IA"
                  valor={mensageria.iaHabilitada ? "habilitada" : "desligada (texto padrão)"}
                />
                {mensageria.ultimoErroProvedor && (
                  <p className="obs-rodape-nota">
                    Último erro do provedor: {mensageria.ultimoErroProvedor}
                  </p>
                )}
              </>
            ) : (
              <p className="obs-rodape-nota">
                {servicoPrincipal?.erro || "Resumo do backend principal indisponível."}
              </p>
            )}
          </article>
        </section>

        {/* ============ ALERTAS E LOGS ============ */}
        <section className="obs-graficos">
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Alertas ativos <Ajuda texto={AJUDA.alertas} />
              </h2>
              <span className="obs-fonte">Regras de negócio no backend + limites desta tela</span>
            </div>
            {(painel?.alertas || []).length === 0 ? (
              <p className="obs-rodape-nota">Nenhum alerta ativo nesta leitura.</p>
            ) : (
              <ul className="obs-alertas">
                {painel.alertas.map((alerta, indice) => (
                  <li key={`${alerta.titulo}-${indice}`}>
                    <span
                      className={`obs-severidade obs-severidade--${alerta.severidade.toLowerCase()}`}
                    >
                      {alerta.severidade}
                    </span>
                    <div>
                      <strong>{alerta.titulo}</strong>
                      <p>{alerta.detalhe}</p>
                      <span className="obs-alertas__origem">
                        {alerta.servico}
                        {alerta.origem && alerta.origem !== alerta.servico
                          ? ` · ${alerta.origem}`
                          : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="obs-rodape-nota">
              Severidade sugerida: ALTO exige ação no mesmo dia, MÉDIO entra na fila da semana,
              BAIXO é acompanhamento.
            </p>
          </article>

          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>
                Logs recentes <Ajuda texto={AJUDA.logs} />
              </h2>
              <span className="obs-fonte">API principal + Ordens (MS) · WARN e ERROR</span>
            </div>
            {logs.length ? (
              <div className="obs-logs">
                {logs.map((linha, indice) => (
                  <div
                    key={`${linha.servicoId}-${linha.dataCriacao}-${indice}`}
                    className="obs-logs__linha"
                  >
                    <span className="obs-logs__hora">{formatarDataHora(linha.dataCriacao)}</span>
                    <span className={`obs-logs__servico obs-logs__servico--${linha.servicoId}`}>
                      {linha.servico}
                    </span>
                    <span className={`obs-logs__nivel obs-logs__nivel--${linha.nivel.toLowerCase()}`}>
                      {linha.nivel}
                    </span>
                    <span className="obs-logs__classe">{linha.classe}</span>
                    <span className="obs-logs__mensagem">{linha.mensagem}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="obs-rodape-nota">
                Nenhum aviso (WARN) ou erro (ERROR) registrado nas duas APIs.
              </p>
            )}
            {servicos.some((servico) => servico.resumo?.contadoresLog) && (
              <p className="obs-rodape-nota">
                Nas últimas {janelaRotulo}:{" "}
                {servicos
                  .filter((servico) => servico.resumo?.contadoresLog)
                  .map((servico) => {
                    const contagem = Object.entries(servico.resumo.contadoresLog)
                      .map(([nivel, total]) => `${nivel} ${total}`)
                      .join(" · ");
                    const nome = servico.id === "principal" ? "API principal" : "Ordens (MS)";
                    return `${nome}: ${contagem || "nenhum registro"}`;
                  })
                  .join("  |  ")}
              </p>
            )}
            <p className="obs-rodape-nota">
              API principal: tabela de logs no banco. Ordens (MS): guardados em memória, zeram
              quando o serviço reinicia.
            </p>
          </article>
        </section>

        <div className="obs-rodape">
          Fontes: MXBeans da JVM, Micrometer/Actuator, HikariCP, RabbitAdmin e as tabelas de nota
          fiscal, mensagens e logs (o microserviço guarda os seus em memória). Nenhum valor é estimado: onde a fonte não existe, o painel
          mostra {SEM_DADO}.
        </div>
      </div>
    </div>
  );
};

export default Observabilidade;
