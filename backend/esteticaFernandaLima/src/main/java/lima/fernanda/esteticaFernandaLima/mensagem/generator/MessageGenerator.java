
package lima.fernanda.esteticaFernandaLima.mensagem.generator;

import lima.fernanda.esteticaFernandaLima.mensagem.model.Lembrete;

public interface MessageGenerator {

    String generate(Lembrete lembrete);

    default String generate(Lembrete lembrete, MessageGenerationContext context) {
        return generate(lembrete);
    }

    default String generateDashboardSuggestions(String dadosDashboard) {
        throw new UnsupportedOperationException(
                "A geração de sugestões do dashboard não está disponível."
        );
    }
}
