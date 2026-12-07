package lima.fernanda.esteticaFernandaLima.dto.assistenteia;

import java.util.List;

public record DadosDashboardIAResponse(
        String periodo,
        double faturamento,
        double ticketMedio,
        long totalAtendimentos,
        long totalClientesAtendidos,
        List<ServicoIAResponse> servicos
) {
    public record ServicoIAResponse(
            String nome,
            long quantidade
    ) {
    }
}