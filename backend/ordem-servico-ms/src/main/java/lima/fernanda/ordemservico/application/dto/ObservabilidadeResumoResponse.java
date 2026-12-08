package lima.fernanda.ordemservico.application.dto;

import java.time.Instant;
import java.util.List;

/**
 * Contrato de leitura do painel de observabilidade do microservico.
 *
 * Mesma forma usada pelo backend principal, com dois blocos proprios do MS:
 * {@code filas} (RabbitMQ) e nenhum bloco de nota fiscal/mensagens.
 * Campo nulo significa "fonte indisponivel", nunca zero estimado.
 */
public final class ObservabilidadeResumoResponse {

    private ObservabilidadeResumoResponse() {
    }

    public record Resumo(
            String servico,
            String instancia,
            Instant geradoEm,
            Servidor servidor,
            Jvm jvm,
            Http http,
            Banco banco,
            Filas filas,
            List<Alerta> alertas) {
    }

    public record Servidor(
            Double cpuPercentual,
            Integer processadores,
            Long memoriaUsadaBytes,
            Long memoriaTotalBytes,
            Long discoLivreBytes,
            Long discoTotalBytes) {
    }

    public record Jvm(
            long uptimeSegundos,
            Instant iniciadoEm,
            Double cpuProcessoPercentual,
            long heapUsadoBytes,
            long heapMaximoBytes,
            long naoHeapUsadoBytes,
            int threadsVivas,
            int threadsPico) {
    }

    public record Http(
            String janela,
            long requisicoes,
            long erros4xx,
            long erros5xx,
            Double latenciaMediaMs,
            Double latenciaP95Ms,
            Double latenciaMaxMs,
            List<Rota> rotas) {
    }

    public record Rota(
            String grupo,
            long requisicoes,
            long erros4xx,
            long erros5xx,
            Double latenciaMediaMs,
            Double latenciaP95Ms,
            Double latenciaMaxMs) {
    }

    public record Banco(
            String status,
            String detalhe,
            Long latenciaMs,
            String produto,
            Integer conexoesAtivas,
            Integer conexoesIdle,
            Integer conexoesTotal,
            Integer conexoesMaximas,
            Integer aguardando) {
    }

    public record Filas(
            String status,
            String detalhe,
            String exchange,
            List<Fila> filas) {
    }

    public record Fila(
            String nome,
            String papel,
            Integer mensagens,
            Integer consumidores) {
    }

    /** severidade: ALTO | MEDIO | BAIXO. */
    public record Alerta(
            String severidade,
            String titulo,
            String detalhe,
            String origem) {
    }
}
