package lima.fernanda.esteticaFernandaLima.observabilidade.dto;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Contrato de leitura do painel de observabilidade.
 *
 * Tudo aqui e somente leitura e vem de fontes que ja existem no servico:
 * MXBeans da JVM, MeterRegistry do Actuator (http.server.requests), pool do
 * HikariCP e as tabelas de nota fiscal, mensagens e logs. Nenhum valor e
 * estimado: quando a fonte nao esta disponivel o campo vem nulo e a tela
 * mostra "sem dado".
 */
public final class ObservabilidadeContrato {

    private ObservabilidadeContrato() {
    }

    public record Resumo(
            String servico,
            String instancia,
            Instant geradoEm,
            int janelaHoras,
            Servidor servidor,
            Jvm jvm,
            Http http,
            Banco banco,
            NotaFiscal notaFiscal,
            Mensageria mensageria,
            List<LinhaLog> logs,
            Map<String, Long> contadoresLog,
            List<Alerta> alertas) {
    }

    /** Dados do host (EC2) lidos do OperatingSystemMXBean e do sistema de arquivos. */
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

    /**
     * Sinais de ouro do trafego HTTP.
     * requisicoes/erros sao acumulados desde a subida do servico;
     * latenciaP95Ms e latenciaMaxMs vem da janela movel do Micrometer (5 min).
     */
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

    public record NotaFiscal(
            long processando,
            long emRevisao,
            long confirmadasJanela,
            long falhasJanela,
            long descartadasJanela,
            Instant ultimaConfirmacao,
            Instant ultimaFalha,
            long jobsPendentes,
            long jobsPresos,
            long itensJanela,
            long itensRejeitadosJanela,
            Map<String, Long> falhasPorCodigo,
            long imagensNaoRemovidas,
            boolean extracaoIaConfigurada) {
    }

    public record Mensageria(
            long geradasJanela,
            long enviadasJanela,
            long falhasJanela,
            long lembretesPendentes,
            LocalDateTime ultimoEnvio,
            String ultimoErroProvedor,
            boolean iaHabilitada,
            String provedorEnvio) {
    }

    public record LinhaLog(
            LocalDateTime dataCriacao,
            String nivel,
            String classe,
            String mensagem,
            String usuario) {
    }

    /** severidade: ALTO | MEDIO | BAIXO. */
    public record Alerta(
            String severidade,
            String titulo,
            String detalhe,
            String origem) {
    }
}
