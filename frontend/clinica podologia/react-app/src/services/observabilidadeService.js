import axios from "axios";
import OBSERVABILIDADE_CONFIG from "../config/observabilidadeConfig";

/**
 * Serviço do painel de observabilidade.
 *
 * Cada backend expõe /observabilidade/resumo com um retrato instantâneo do
 * processo (host, JVM, HTTP, MySQL, filas e os contadores de negócio). Aqui o
 * painel apenas: 1) lê os dois serviços em paralelo; 2) transforma os
 * contadores acumulados em taxas por minuto comparando com a leitura anterior;
 * 3) deriva os alertas de SLO que dependem dos limites da tela.
 *
 * Usa instâncias próprias do axios, e não api/apiMs, por dois motivos:
 * um 401 aqui não deve deslogar o usuário do sistema inteiro, e a falha de um
 * serviço precisa virar "fora do ar" no painel em vez de erro genérico.
 */

const { SERVICOS, TIMEOUT_MS, LIMITES } = OBSERVABILIDADE_CONFIG;

const clientes = new Map();

const clienteDe = (servico) => {
  if (!clientes.has(servico.id)) {
    clientes.set(
      servico.id,
      axios.create({ baseURL: servico.baseUrl, timeout: TIMEOUT_MS })
    );
  }
  return clientes.get(servico.id);
};

// Última leitura de contadores acumulados, por serviço e por rota.
const amostrasAnteriores = new Map();

const limparHistorico = () => {
  amostrasAnteriores.clear();
};

const mensagemDeFalha = (erro) => {
  if (erro.code === "ECONNABORTED") {
    return `Sem resposta em ${TIMEOUT_MS / 1000}s (tempo esgotado).`;
  }
  const status = erro.response?.status;
  if (status === 401) {
    return "Sessão sem token válido: faça login novamente.";
  }
  if (status === 403) {
    return "O endpoint de observabilidade é restrito ao perfil ADMIN.";
  }
  if (status === 404) {
    return "Endpoint /observabilidade/resumo não encontrado: backend ainda não atualizado.";
  }
  if (status) {
    return `O serviço respondeu HTTP ${status}.`;
  }
  return "Não foi possível conectar ao serviço (rede, porta ou CORS).";
};

/**
 * Converte contadores acumulados em taxas.
 * Na primeira leitura não há com o que comparar, então usamos a média desde a
 * subida do serviço (uptime) e marcamos a base como "acumulado".
 */
const calcularTaxas = (chave, atual) => {
  const anterior = amostrasAnteriores.get(chave);
  amostrasAnteriores.set(chave, atual);

  const reiniciou = anterior && atual.requisicoes < anterior.requisicoes;

  if (anterior && !reiniciou) {
    const segundos = (atual.momentoMs - anterior.momentoMs) / 1000;
    const deltaRequisicoes = atual.requisicoes - anterior.requisicoes;
    const deltaErros5xx = atual.erros5xx - anterior.erros5xx;
    const deltaErros4xx = atual.erros4xx - anterior.erros4xx;

    if (segundos >= 1) {
      return {
        base: "intervalo",
        segundos,
        requisicoesJanela: deltaRequisicoes,
        erros5xxJanela: deltaErros5xx,
        erros4xxJanela: deltaErros4xx,
        reqPorMinuto: (deltaRequisicoes / segundos) * 60,
        taxaErroPercentual:
          deltaRequisicoes > 0 ? (deltaErros5xx / deltaRequisicoes) * 100 : 0,
      };
    }
  }

  const minutosNoAr = atual.uptimeSegundos > 0 ? atual.uptimeSegundos / 60 : 0;
  return {
    base: "acumulado",
    segundos: atual.uptimeSegundos,
    requisicoesJanela: atual.requisicoes,
    erros5xxJanela: atual.erros5xx,
    erros4xxJanela: atual.erros4xx,
    reqPorMinuto: minutosNoAr > 0 ? atual.requisicoes / minutosNoAr : null,
    taxaErroPercentual:
      atual.requisicoes > 0 ? (atual.erros5xx / atual.requisicoes) * 100 : 0,
  };
};

const percentual = (usado, total) => {
  if (usado === null || usado === undefined || !total || total <= 0) return null;
  return (usado / total) * 100;
};

/** Alertas que dependem dos limites definidos na tela (os de negócio vêm do backend). */
const alertasDeSlo = (servico, resumo, taxas) => {
  const alertas = [];
  const p95 = resumo?.http?.latenciaP95Ms;
  const cpu = resumo?.servidor?.cpuPercentual;
  const heap = percentual(resumo?.jvm?.heapUsadoBytes, resumo?.jvm?.heapMaximoBytes);
  const memoria = percentual(
    resumo?.servidor?.memoriaUsadaBytes,
    resumo?.servidor?.memoriaTotalBytes
  );
  const disco =
    resumo?.servidor?.discoTotalBytes > 0
      ? ((resumo.servidor.discoTotalBytes - resumo.servidor.discoLivreBytes) /
          resumo.servidor.discoTotalBytes) *
        100
      : null;

  if (p95 !== null && p95 !== undefined && p95 > LIMITES.latenciaP95Ms) {
    alertas.push({
      severidade: "MEDIO",
      titulo: "Latência p95 acima do limite",
      detalhe: `${Math.round(p95)} ms contra o limite de ${LIMITES.latenciaP95Ms} ms (janela de 5 min).`,
      origem: servico.nome,
    });
  }

  if (
    taxas.requisicoesJanela > 0 &&
    taxas.taxaErroPercentual > LIMITES.taxaErroPercentual
  ) {
    alertas.push({
      severidade: "ALTO",
      titulo: "Taxa de erro 5xx acima do limite",
      detalhe: `${taxas.taxaErroPercentual.toFixed(1)}% das requisições (${taxas.erros5xxJanela} de ${taxas.requisicoesJanela}) contra o limite de ${LIMITES.taxaErroPercentual}%.`,
      origem: servico.nome,
    });
  }

  if (cpu !== null && cpu !== undefined && cpu > LIMITES.cpuPercentual) {
    alertas.push({
      severidade: "MEDIO",
      titulo: "CPU do servidor alta",
      detalhe: `${cpu.toFixed(0)}% de uso contra o limite de ${LIMITES.cpuPercentual}%.`,
      origem: servico.nome,
    });
  }

  if (heap !== null && heap > LIMITES.heapPercentual) {
    alertas.push({
      severidade: "MEDIO",
      titulo: "Heap da JVM próxima do máximo",
      detalhe: `${heap.toFixed(0)}% da heap em uso: risco de pausas longas de GC e OutOfMemoryError.`,
      origem: servico.nome,
    });
  }

  if (memoria !== null && memoria > LIMITES.memoriaPercentual) {
    alertas.push({
      severidade: "MEDIO",
      titulo: "Memória do servidor alta",
      detalhe: `${memoria.toFixed(0)}% da RAM do host em uso.`,
      origem: servico.nome,
    });
  }

  if (disco !== null && disco > LIMITES.discoPercentual) {
    alertas.push({
      severidade: "ALTO",
      titulo: "Disco do servidor acima do limite",
      detalhe: `${disco.toFixed(0)}% do disco ocupado: logs e imagens do Docker podem parar o serviço.`,
      origem: servico.nome,
    });
  }

  return alertas;
};

const statusDoServico = (disponivel, alertas) => {
  if (!disponivel) return "FORA";
  if (alertas.some((alerta) => alerta.severidade === "ALTO")) return "CRITICO";
  if (alertas.length > 0) return "ATENCAO";
  return "OK";
};

const normalizar = (servico, disponivel, statusHttp, resumo, erro) => {
  if (!disponivel) {
    return {
      ...servico,
      disponivel: false,
      // Respondeu com erro HTTP => processo no ar, endpoint recusado.
      noAr: Boolean(statusHttp),
      statusHttp,
      erro,
      status: "FORA",
      resumo: null,
      taxas: null,
      rotas: [],
      alertas: [
        {
          severidade: "ALTO",
          titulo: statusHttp
            ? `${servico.nome}: observabilidade indisponível`
            : `${servico.nome} não respondeu`,
          detalhe: erro,
          origem: servico.nome,
        },
      ],
    };
  }

  const momentoMs = Date.now();
  const uptimeSegundos = resumo?.jvm?.uptimeSegundos || 0;

  const taxas = calcularTaxas(`${servico.id}|total`, {
    requisicoes: resumo?.http?.requisicoes || 0,
    erros5xx: resumo?.http?.erros5xx || 0,
    erros4xx: resumo?.http?.erros4xx || 0,
    uptimeSegundos,
    momentoMs,
  });

  const rotas = (resumo?.http?.rotas || []).map((rota) => ({
    ...rota,
    taxas: calcularTaxas(`${servico.id}|${rota.grupo}`, {
      requisicoes: rota.requisicoes || 0,
      erros5xx: rota.erros5xx || 0,
      erros4xx: rota.erros4xx || 0,
      uptimeSegundos,
      momentoMs,
    }),
  }));

  const alertas = [
    ...alertasDeSlo(servico, resumo, taxas),
    ...(resumo?.alertas || []),
  ];

  return {
    ...servico,
    disponivel: true,
    noAr: true,
    statusHttp,
    erro: null,
    status: statusDoServico(true, alertas),
    resumo,
    taxas,
    rotas,
    alertas,
  };
};

const lerServico = async (servico, janelaHoras) => {
  try {
    const cabecalhos = {};
    if (servico.enviarToken) {
      const token = sessionStorage.getItem("token");
      if (token) {
        cabecalhos.Authorization = `Bearer ${token}`;
      }
    }

    const resposta = await clienteDe(servico).get(servico.caminhoResumo, {
      params: { janelaHoras },
      headers: cabecalhos,
    });

    return normalizar(servico, true, resposta.status, resposta.data, null);
  } catch (erro) {
    return normalizar(
      servico,
      false,
      erro.response?.status || null,
      null,
      mensagemDeFalha(erro)
    );
  }
};

const ordemSeveridade = { ALTO: 0, MEDIO: 1, BAIXO: 2 };

export const observabilidadeService = {
  limparHistorico,

  /**
   * Lê os dois serviços em paralelo. Um serviço fora do ar não impede a
   * leitura do outro: a resposta sempre traz a lista completa.
   */
  carregarPainel: async (janelaHoras = OBSERVABILIDADE_CONFIG.JANELA_PADRAO_HORAS) => {
    try {
      const servicos = await Promise.all(
        SERVICOS.map((servico) => lerServico(servico, janelaHoras))
      );

      const alertas = servicos
        .flatMap((servico) =>
          servico.alertas.map((alerta) => ({ ...alerta, servico: servico.nome }))
        )
        .sort(
          (a, b) =>
            (ordemSeveridade[a.severidade] ?? 3) -
            (ordemSeveridade[b.severidade] ?? 3)
        );

      const noAr = servicos.filter((servico) => servico.disponivel).length;
      const statusGeral = servicos.some((servico) => !servico.disponivel)
        ? "FORA"
        : alertas.some((alerta) => alerta.severidade === "ALTO")
        ? "CRITICO"
        : alertas.length > 0
        ? "ATENCAO"
        : "OK";

      return {
        success: true,
        data: {
          lidoEm: new Date(),
          janelaHoras,
          servicos,
          alertas,
          statusGeral,
          servicosNoAr: noAr,
          servicosTotal: servicos.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.message ||
          "Erro ao coletar os dados de observabilidade.",
      };
    }
  },
};

export default observabilidadeService;
