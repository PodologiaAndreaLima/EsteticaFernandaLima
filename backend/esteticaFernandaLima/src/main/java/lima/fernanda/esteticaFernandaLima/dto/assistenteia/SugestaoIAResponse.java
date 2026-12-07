package lima.fernanda.esteticaFernandaLima.dto.assistenteia;

public record SugestaoIAResponse(
        String id,
        String titulo,
        String tipo,
        String descricao,
        String acao,
        String prioridade
) {
}