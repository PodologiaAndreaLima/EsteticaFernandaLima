
package lima.fernanda.esteticaFernandaLima.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import lima.fernanda.esteticaFernandaLima.dto.assistenteia.DadosDashboardIARequest;
import lima.fernanda.esteticaFernandaLima.dto.assistenteia.DadosDashboardIAResponse;
import lima.fernanda.esteticaFernandaLima.dto.assistenteia.SugestaoIAResponse;

import lima.fernanda.esteticaFernandaLima.integration.ordemservico.OrdemServicoMsClient;
import lima.fernanda.esteticaFernandaLima.integration.ordemservico.dto.OrdemServicoMsResponse;

import lima.fernanda.esteticaFernandaLima.mensagem.generator.MessageGenerator;

import lima.fernanda.esteticaFernandaLima.model.Combo;
import lima.fernanda.esteticaFernandaLima.repository.ComboRepository;
import lima.fernanda.esteticaFernandaLima.repository.ServicoProdutoRepository;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.TemporalAdjusters;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

@Service
public class AssistenteIAService {

    private final ServicoProdutoRepository servicoProdutoRepository;
    private final ComboRepository comboRepository;
    private final OrdemServicoMsClient ordemServicoMsClient;
    private final MessageGenerator messageGenerator;
    private final ObjectMapper objectMapper;

    public AssistenteIAService(
            OrdemServicoMsClient ordemServicoMsClient,
            MessageGenerator messageGenerator,
            ObjectMapper objectMapper,
            ServicoProdutoRepository servicoProdutoRepository,
            ComboRepository comboRepository
    ) {
        this.ordemServicoMsClient = ordemServicoMsClient;
        this.messageGenerator = messageGenerator;
        this.objectMapper = objectMapper;
        this.servicoProdutoRepository = servicoProdutoRepository;
        this.comboRepository = comboRepository;
    }

    // =====================================================
    // BUSCAR DADOS REAIS DO DASHBOARD
    // =====================================================

    public DadosDashboardIAResponse buscarDados(
            DadosDashboardIARequest request
    ) {

        String periodo = request == null || request.periodo() == null
                ? "mes"
                : request.periodo().toLowerCase(Locale.ROOT);

        LocalDate hoje = LocalDate.now();

        LocalDate inicio = switch (periodo) {
            case "hoje" -> hoje;

            case "semana" -> hoje.with(
                    TemporalAdjusters.previousOrSame(DayOfWeek.SUNDAY)
            );

            case "mes" -> hoje.withDayOfMonth(1);

            case "ano" -> hoje.withDayOfYear(1);

            default -> throw new IllegalArgumentException(
                    "Período inválido. Utilize hoje, semana, mes ou ano."
            );
        };

        List<OrdemServicoMsResponse> ordensConcluidas =
                ordemServicoMsClient.listarTodas().stream()

                        .filter(ordem ->
                                "CONCLUIDA".equalsIgnoreCase(ordem.status())
                        )

                        .filter(ordem -> {
                            LocalDate data = obterDataAtendimento(ordem);

                            return data != null
                                    && !data.isBefore(inicio)
                                    && !data.isAfter(hoje);
                        })

                        .toList();

        // Faturamento
        double faturamento = ordensConcluidas.stream()
                .map(OrdemServicoMsResponse::valorFinal)
                .filter(Objects::nonNull)
                .mapToDouble(Float::doubleValue)
                .sum();

        // Total de atendimentos
        long totalAtendimentos = ordensConcluidas.size();

        // Ticket médio
        double ticketMedio = totalAtendimentos > 0
                ? faturamento / totalAtendimentos
                : 0;

        // Clientes distintos atendidos
        long totalClientesAtendidos = ordensConcluidas.stream()
                .map(OrdemServicoMsResponse::clienteId)
                .filter(Objects::nonNull)
                .distinct()
                .count();

        // Ranking de serviços e combos por quantidade
        Map<String, Long> ranking = new HashMap<>();
        Map<Integer, String> cacheServicos = new HashMap<>();
        Map<Integer, String> cacheCombos = new HashMap<>();

        for (OrdemServicoMsResponse ordem : ordensConcluidas) {

            if (ordem.itens() == null) {
                continue;
            }

            ordem.itens().forEach(item -> {

                if (item == null
                        || (item.servicoProdutoId() == null
                        && item.comboId() == null)) {
                    return;
                }

                String chave;

                if (item.comboId() != null) {
                    chave = cacheCombos.computeIfAbsent(item.comboId(), id ->
                            comboRepository.findById(id)
                                    .map(Combo::getNome)
                                    .filter(n -> !n.isBlank())
                                    .map(n -> "Combo " + n)
                                    .orElse("Combo #" + id));
                } else {
                    chave = cacheServicos.computeIfAbsent(item.servicoProdutoId(), id ->
                            servicoProdutoRepository.findById(id)
                                    .map(sp -> (Boolean.TRUE.equals(sp.getProduto()) ? "Produto: " : "Serviço: ") + sp.getNome())
                                    .orElse("Serviço/Produto #" + id));
                }

                long quantidade = item.quantidade() == null
                        ? 1
                        : item.quantidade();

                ranking.merge(chave, quantidade, Long::sum);
            });
        }

        List<DadosDashboardIAResponse.ServicoIAResponse> servicos =
                ranking.entrySet().stream()

                        .sorted(
                                Map.Entry.<String, Long>comparingByValue()
                                        .reversed()
                        )

                        .limit(10)

                        .map(entry ->
                                new DadosDashboardIAResponse.ServicoIAResponse(
                                        entry.getKey(),
                                        entry.getValue()
                                )
                        )

                        .toList();

        return new DadosDashboardIAResponse(
                periodo,
                faturamento,
                ticketMedio,
                totalAtendimentos,
                totalClientesAtendidos,
                servicos
        );
    }

    // =====================================================
    // GERAR SUGESTÕES UTILIZANDO INTELIGÊNCIA ARTIFICIAL
    // =====================================================

    public List<SugestaoIAResponse> gerarSugestoes(
            DadosDashboardIARequest request
    ) {

        try {

            // 1. Busca os dados reais do dashboard
            DadosDashboardIAResponse dados = buscarDados(request);

            // 2. Converte os dados para JSON
            String dadosJson = objectMapper.writeValueAsString(dados);

            // 3. Envia os dados para a IA
            String respostaIA =
                    messageGenerator.generateDashboardSuggestions(dadosJson);

            if (respostaIA == null || respostaIA.isBlank()) {
                throw new IllegalStateException(
                        "A inteligência artificial retornou uma resposta vazia."
                );
            }

            // 4. Remove possíveis marcações Markdown
            respostaIA = respostaIA
                    .replace("```json", "")
                    .replace("```", "")
                    .trim();

            // 5. Converte a resposta em JSON
            JsonNode raiz = objectMapper.readTree(respostaIA);

            JsonNode sugestoesJson = raiz.get("sugestoes");

            if (sugestoesJson == null || !sugestoesJson.isArray()) {
                throw new IllegalStateException(
                        "A resposta da IA não contém uma lista válida de sugestões."
                );
            }

            // 6. Converte as sugestões para DTO
            List<SugestaoIAResponse> sugestoes = new ArrayList<>();

            for (JsonNode item : sugestoesJson) {

                if (sugestoes.size() >= 5) {
                    break;
                }

                SugestaoIAResponse sugestao =
                        objectMapper.treeToValue(
                                item,
                                SugestaoIAResponse.class
                        );

                sugestoes.add(sugestao);
            }

            return sugestoes;

        } catch (JsonProcessingException e) {

            throw new IllegalStateException(
                    "Erro ao interpretar os dados retornados pela IA.",
                    e
            );
        }
    }

    // =====================================================
    // OBTER DATA DO ATENDIMENTO
    // =====================================================

    private LocalDate obterDataAtendimento(
            OrdemServicoMsResponse ordem
    ) {

        LocalDateTime dataHora = ordem.dtHora();

        if (dataHora != null) {
            return dataHora.toLocalDate();
        }

        return ordem.dataCriacao();
    }
}
