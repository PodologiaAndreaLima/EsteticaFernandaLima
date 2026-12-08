// Configurações do painel de observabilidade.
// Os dois serviços expõem o mesmo contrato (/observabilidade/resumo); o que muda
// é a URL base e o fato de o backend principal exigir token de ADMIN.

import API_CONFIG from "./apiConfig";
import API_CONFIG_MS from "./apiConfigMs";

const env = import.meta.env || {};

const OBSERVABILIDADE_CONFIG = {
  SERVICOS: [
    {
      id: "principal",
      nome: "API principal",
      detalhe: "Clientes, funcionários, catálogo, financeiro, nota fiscal e mensagens",
      baseUrl: API_CONFIG.BASE_URL,
      caminhoResumo: env.VITE_OBSERVABILIDADE_PATH || "/observabilidade/resumo",
      enviarToken: true,
    },
    {
      id: "ordens",
      nome: "Ordens de Serviço (MS)",
      // Em produção com nginx na mesma origem, apontar para /ms-observabilidade/resumo
      // (regra de proxy já configurada no nginx.conf do frontend).
      detalhe: "Ordens de serviço, dashboard detalhada e consumo da fila",
      baseUrl: API_CONFIG_MS.BASE_URL,
      caminhoResumo: env.VITE_MS_OBSERVABILIDADE_PATH || "/observabilidade/resumo",
      enviarToken: false,
    },
  ],

  // Leitura do painel é barata, mas não deve travar a tela se um serviço cair.
  TIMEOUT_MS: Number(env.VITE_OBSERVABILIDADE_TIMEOUT_MS || 8000),

  INTERVALOS: [
    { rotulo: "15s", ms: 15000 },
    { rotulo: "30s", ms: 30000 },
    { rotulo: "1min", ms: 60000 },
    { rotulo: "Pausado", ms: 0 },
  ],
  INTERVALO_PADRAO_MS: 30000,

  // Janela dos contadores de negócio (nota fiscal, mensagens e logs).
  JANELAS: [
    { rotulo: "1h", horas: 1 },
    { rotulo: "24h", horas: 24 },
    { rotulo: "7d", horas: 168 },
  ],
  JANELA_PADRAO_HORAS: 24,

  // Quantos pontos os gráficos guardam (série montada durante a sessão).
  PONTOS_SERIE: 40,

  LIMITES: {
    latenciaP95Ms: 800,
    taxaErroPercentual: 2,
    cpuPercentual: 85,
    heapPercentual: 85,
    memoriaPercentual: 90,
    discoPercentual: 85,
  },
};

export default OBSERVABILIDADE_CONFIG;
