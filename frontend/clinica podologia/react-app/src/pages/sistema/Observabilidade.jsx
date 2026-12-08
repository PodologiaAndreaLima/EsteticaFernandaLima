import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Chart from "chart.js/auto";
import "../../styles/Observabilidade.css";
import observabilidadeService from "../../services/observabilidadeService";
import OBSERVABILIDADE_CONFIG from "../../config/observabilidadeConfig";

const { INTERVALOS, INTERVALO_PADRAO_MS, JANELAS, JANELA_PADRAO_HORAS, PONTOS_SERIE, LIMITES } =
  OBSERVABILIDADE_CONFIG;

const CHAVE_TEMA = "observabilidade-tema";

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
  const [tema, setTema] = useState(
    () => localStorage.getItem(CHAVE_TEMA) || "claro"
  );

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

  useEffect(() => {
    localStorage.setItem(CHAVE_TEMA, tema);
  }, [tema]);

  useEffect(() => () => observabilidadeService.limparHistorico(), []);

  const servicos = painel?.servicos || [];
  const servicoPrincipal = servicos.find((servico) => servico.id === "principal");
  const servicoOrdens = servicos.find((servico) => servico.id === "ordens");
  const notaFiscal = servicoPrincipal?.resumo?.notaFiscal;
  const mensageria = servicoPrincipal?.resumo?.mensageria;
  const filas = servicoOrdens?.resumo?.filas;

  const escuro = tema === "escuro";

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

    const eixo = escuro ? "#9a93b8" : "#6f5b78";
    const grade = escuro ? "rgba(255,255,255,0.08)" : "rgba(90,47,115,0.08)";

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
  }, [serie, servicos, escuro]);

  // ---- Gráfico de tráfego ----
  useEffect(() => {
    if (!trafegoRef.current || serie.length === 0) return undefined;

    const eixo = escuro ? "#9a93b8" : "#6f5b78";
    const grade = escuro ? "rgba(255,255,255,0.08)" : "rgba(90,47,115,0.08)";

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
  }, [serie, escuro]);

  if (carregandoPrimeiraVez) {
    return (
      <div className={`obs-container ${escuro ? "obs-container--escuro" : ""}`}>
        <div className="obs-conteudo obs-carregando">Coletando sinais dos serviços...</div>
      </div>
    );
  }

  const janelaRotulo =
    JANELAS.find((janela) => janela.horas === janelaHoras)?.rotulo || `${janelaHoras}h`;

  return (
    <div className={`obs-container ${escuro ? "obs-container--escuro" : ""}`}>
      <div className="obs-conteudo">
        {/* ============ CABEÇALHO ============ */}
        {/* div, e nao <header>: o CSS do site institucional aplica
            position: fixed na tag header e ela vazaria para esta tela. */}
        <div className="obs-cabecalho">
          <div>
            <div className="obs-sobretitulo">Fernanda Lima Beauty Care · Observabilidade</div>
            <h1>Saúde do sistema — web e backend</h1>
            <div className="obs-subtitulo">
              AWS EC2 · Spring Boot (API principal + ordem-servico-ms) · MySQL · RabbitMQ ·
              Gemini (nota fiscal) · OpenAI (mensagens)
            </div>
          </div>

          <div className="obs-controles">
            <div className="obs-grupo-botoes" role="group" aria-label="Janela dos contadores">
              {JANELAS.map((janela) => (
                <button
                  key={janela.horas}
                  type="button"
                  className={janelaHoras === janela.horas ? "ativo" : ""}
                  onClick={() => setJanelaHoras(janela.horas)}
                >
                  {janela.rotulo}
                </button>
              ))}
            </div>

            <div className="obs-grupo-botoes" role="group" aria-label="Intervalo de atualização">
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

            <button type="button" className="obs-botao" onClick={carregar} disabled={atualizando}>
              {atualizando ? "Lendo..." : "Atualizar"}
            </button>

            <button
              type="button"
              className="obs-botao obs-botao--tema"
              onClick={() => setTema(escuro ? "claro" : "escuro")}
            >
              {escuro ? "Tema claro" : "Tema escuro"}
            </button>

            <div className="obs-atualizado">
              Lido às <strong>{formatarHora(painel?.lidoEm)}</strong>
              <br />
              contadores de negócio: últimas {janelaRotulo}
            </div>
          </div>
        </div>

        {erro && <div className="obs-aviso-erro">{erro}</div>}

        {/* ============ KPIs ============ */}
        <section className="obs-kpis">
          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">Status geral</span>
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
            <span className="obs-kpi__rotulo">Serviços no ar</span>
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
            <span className="obs-kpi__rotulo">Latência p95 (pior serviço)</span>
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
            <span className="obs-kpi__rotulo">Taxa de erro (5xx)</span>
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
            <span className="obs-kpi__rotulo">Requisições/min</span>
            <strong className="obs-kpi__valor">{formatarDecimal(kpis.reqPorMinuto, 1)}</strong>
            <span className="obs-kpi__nota">
              {kpis.basePorIntervalo
                ? "medido entre as duas últimas leituras"
                : "média desde a subida dos serviços"}
            </span>
          </article>

          <article className="obs-cartao obs-kpi">
            <span className="obs-kpi__rotulo">Última nota confirmada</span>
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
            <h2>Serviços e módulos — os sinais de ouro</h2>
            <span className="obs-fonte">
              Fonte: Micrometer (http.server.requests) agregado por módulo no próprio serviço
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
                    <span>
                      instância <strong>{servico.resumo?.instancia || SEM_DADO}</strong>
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
              <h2>Latência p95 por serviço</h2>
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
              <h2>Requisições por intervalo</h2>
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
              <h2>Servidor (EC2)</h2>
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
              Em produção os dois serviços rodam no mesmo host; o painel mostra a leitura do
              primeiro serviço que respondeu.
            </p>
          </article>

          {/* JVM */}
          <article className="obs-cartao">
            <div className="obs-cartao__cabecalho">
              <h2>JVM dos serviços</h2>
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
              <h2>Banco MySQL</h2>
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
              <h2>Fila RabbitMQ</h2>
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
              <h2>Nota fiscal (ETL + Gemini)</h2>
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
              <h2>Mensagens & IA (OpenAI)</h2>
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
              <h2>Alertas ativos</h2>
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
              <h2>Logs recentes</h2>
              <span className="obs-fonte">Tabela logs · níveis WARN e ERROR</span>
            </div>
            {servicoPrincipal?.resumo?.logs?.length ? (
              <div className="obs-logs">
                {servicoPrincipal.resumo.logs.map((linha, indice) => (
                  <div key={`${linha.dataCriacao}-${indice}`} className="obs-logs__linha">
                    <span className="obs-logs__hora">{formatarDataHora(linha.dataCriacao)}</span>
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
                Nenhuma linha WARN/ERROR registrada. O backend principal grava logs de serviço via
                LoggingAspect.
              </p>
            )}
            {servicoPrincipal?.resumo?.contadoresLog && (
              <p className="obs-rodape-nota">
                Nas últimas {janelaRotulo}:{" "}
                {Object.entries(servicoPrincipal.resumo.contadoresLog)
                  .map(([nivel, total]) => `${nivel} ${total}`)
                  .join(" · ")}
              </p>
            )}
            <p className="obs-rodape-nota">
              O microserviço escreve log apenas no stdout do container (sem tabela): use
              <code> docker logs ordem-servico-ms</code> para o detalhe.
            </p>
          </article>
        </section>

        <div className="obs-rodape">
          Fontes: MXBeans da JVM, Micrometer/Actuator, HikariCP, RabbitAdmin e as tabelas de nota
          fiscal, mensagens e logs. Nenhum valor é estimado: onde a fonte não existe, o painel
          mostra {SEM_DADO}.
        </div>
      </div>
    </div>
  );
};

export default Observabilidade;
