package lima.fernanda.esteticaFernandaLima.observabilidade;

import lima.fernanda.esteticaFernandaLima.dto.nota.NotaContrato.EstadoNota;
import lima.fernanda.esteticaFernandaLima.integration.gemini.ExtracaoNotaClient;
import lima.fernanda.esteticaFernandaLima.mensagem.model.StatusLembrete;
import lima.fernanda.esteticaFernandaLima.mensagem.model.StatusMensagem;
import lima.fernanda.esteticaFernandaLima.mensagem.repository.LembreteRepository;
import lima.fernanda.esteticaFernandaLima.mensagem.repository.MensagemRepository;
import lima.fernanda.esteticaFernandaLima.model.Log;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Alerta;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Banco;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Http;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.LinhaLog;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Mensageria;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.NotaFiscal;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Resumo;
import lima.fernanda.esteticaFernandaLima.repository.LogRepository;
import lima.fernanda.esteticaFernandaLima.repository.NotaFiscalImportacaoRepository;
import lima.fernanda.esteticaFernandaLima.repository.NotaFiscalItemRepository;
import lima.fernanda.esteticaFernandaLima.repository.NotaFiscalJobRepository;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Monta o resumo do painel de observabilidade do backend principal.
 *
 * Infraestrutura vem do {@link ObservabilidadeMetricasService}; os sinais de
 * negocio (ETL de nota, mensagens/lembretes e logs) vem das tabelas que esses
 * fluxos ja gravam. Os alertas sao derivados desses numeros por regras fixas,
 * declaradas em {@link #montarAlertas}.
 *
 * Nao fica no pacote {@code service} porque o LoggingAspect intercepta
 * {@code service.*} e gravaria duas linhas de log por leitura do painel.
 */
@Component
public class ObservabilidadeService {

    private static final String NOME_SERVICO = "esteticaFernandaLima";
    private static final List<String> NIVEIS_RELEVANTES = List.of("ERROR", "WARN", "FATAL");
    private static final int LIMITE_LINHAS_LOG = 12;
    private static final DateTimeFormatter HORA = DateTimeFormatter.ofPattern("dd/MM HH:mm");

    private final ObservabilidadeMetricasService metricas;
    private final NotaFiscalImportacaoRepository notaRepository;
    private final NotaFiscalItemRepository itemRepository;
    private final NotaFiscalJobRepository jobRepository;
    private final MensagemRepository mensagemRepository;
    private final LembreteRepository lembreteRepository;
    private final LogRepository logRepository;
    private final ObjectProvider<ExtracaoNotaClient> extracaoNotaClient;

    @Value("${mensagens.ai.enabled:false}")
    private boolean iaMensagensHabilitada;

    @Value("${mensagens.provider:whatsapp-link}")
    private String provedorMensagens;

    public ObservabilidadeService(ObservabilidadeMetricasService metricas,
                                  NotaFiscalImportacaoRepository notaRepository,
                                  NotaFiscalItemRepository itemRepository,
                                  NotaFiscalJobRepository jobRepository,
                                  MensagemRepository mensagemRepository,
                                  LembreteRepository lembreteRepository,
                                  LogRepository logRepository,
                                  ObjectProvider<ExtracaoNotaClient> extracaoNotaClient) {
        this.metricas = metricas;
        this.notaRepository = notaRepository;
        this.itemRepository = itemRepository;
        this.jobRepository = jobRepository;
        this.mensagemRepository = mensagemRepository;
        this.lembreteRepository = lembreteRepository;
        this.logRepository = logRepository;
        this.extracaoNotaClient = extracaoNotaClient;
    }

    @Transactional(readOnly = true)
    public Resumo resumo(int janelaHoras) {
        Instant agora = Instant.now();
        Instant desdeInstant = agora.minus(janelaHoras, ChronoUnit.HOURS);
        LocalDateTime desdeLocal = LocalDateTime.now().minusHours(janelaHoras);

        Http http = metricas.http();
        Banco banco = metricas.banco();
        NotaFiscal notaFiscal = montarNotaFiscal(agora, desdeInstant);
        Mensageria mensageria = montarMensageria(desdeLocal);
        Map<String, Long> contadoresLog = contarLogs(desdeLocal);
        List<LinhaLog> logs = ultimosLogs();

        return new Resumo(
                NOME_SERVICO,
                metricas.instancia(),
                agora,
                janelaHoras,
                metricas.servidor(),
                metricas.jvm(),
                http,
                banco,
                notaFiscal,
                mensageria,
                logs,
                contadoresLog,
                montarAlertas(janelaHoras, notaFiscal, mensageria, banco, contadoresLog));
    }

    private NotaFiscal montarNotaFiscal(Instant agora, Instant desde) {
        Map<String, Long> falhasPorCodigo = new LinkedHashMap<>();
        for (Object[] linha : notaRepository.contarFalhasPorCodigoDesde(desde)) {
            falhasPorCodigo.put(String.valueOf(linha[0]), ((Number) linha[1]).longValue());
        }

        return new NotaFiscal(
                notaRepository.countByStatus(EstadoNota.PROCESSANDO),
                notaRepository.countByStatus(EstadoNota.EM_REVISAO),
                notaRepository.countByStatusAndFinalizadaEmAfter(EstadoNota.CONFIRMADA, desde),
                notaRepository.countByStatusAndFinalizadaEmAfter(EstadoNota.FALHA, desde),
                notaRepository.countByStatusAndFinalizadaEmAfter(EstadoNota.DESCARTADA, desde),
                notaRepository.ultimaFinalizacaoPorStatus(EstadoNota.CONFIRMADA),
                notaRepository.ultimaFinalizacaoPorStatus(EstadoNota.FALHA),
                jobRepository.contarJobsPendentes(),
                jobRepository.contarJobsComLeaseVencido(agora),
                itemRepository.contarItensDesde(desde),
                itemRepository.contarItensRejeitadosDesde(desde),
                falhasPorCodigo,
                notaRepository.contarLimpezasEsgotadas(),
                extracaoNotaClient.getIfAvailable() != null);
    }

    private Mensageria montarMensageria(LocalDateTime desde) {
        List<String> errosRecentes = mensagemRepository.errosDeProvedorRecentes(PageRequest.of(0, 1));

        return new Mensageria(
                mensagemRepository.countByStatusAndCriadoEmAfter(StatusMensagem.GERADA, desde),
                mensagemRepository.countByStatusAndCriadoEmAfter(StatusMensagem.ENVIADA, desde),
                mensagemRepository.countByStatusAndCriadoEmAfter(StatusMensagem.FALHA, desde),
                lembreteRepository.countByStatus(StatusLembrete.PENDENTE),
                mensagemRepository.ultimoEnvio(),
                errosRecentes.isEmpty() ? null : errosRecentes.get(0),
                iaMensagensHabilitada,
                provedorMensagens);
    }

    private Map<String, Long> contarLogs(LocalDateTime desde) {
        Map<String, Long> contadores = new LinkedHashMap<>();
        NIVEIS_RELEVANTES.forEach(nivel -> contadores.put(nivel, 0L));
        for (Object[] linha : logRepository.contarPorNivelDesde(NIVEIS_RELEVANTES, desde)) {
            contadores.put(String.valueOf(linha[0]), ((Number) linha[1]).longValue());
        }
        return contadores;
    }

    private List<LinhaLog> ultimosLogs() {
        return logRepository.buscarPorNiveis(NIVEIS_RELEVANTES, PageRequest.of(0, LIMITE_LINHAS_LOG))
                .stream()
                .map(this::paraLinhaLog)
                .toList();
    }

    private LinhaLog paraLinhaLog(Log registro) {
        return new LinhaLog(
                registro.getDataCriacao(),
                registro.getNivel(),
                registro.getClasse(),
                registro.getMensagem(),
                registro.getUsuario());
    }

    /**
     * Regras de alerta do backend principal. Cada uma aponta para um numero que
     * esta no proprio resumo, para que a tela possa ser conferida.
     */
    private List<Alerta> montarAlertas(int janelaHoras, NotaFiscal nota, Mensageria mensagens,
                                       Banco banco, Map<String, Long> contadoresLog) {
        List<Alerta> alertas = new ArrayList<>();

        if (nota.jobsPresos() > 0) {
            alertas.add(new Alerta("ALTO", "ETL de nota fiscal com job travado",
                    nota.jobsPresos() + " job(s) em execucao com lease vencido. O worker caiu no meio do "
                            + "processamento; a nota fica em PROCESSANDO ate a proxima tentativa (limite de 3).",
                    "Nota fiscal"));
        }

        long provedorIndisponivel = nota.falhasPorCodigo().getOrDefault("PROVEDOR_INDISPONIVEL", 0L);
        if (provedorIndisponivel > 0) {
            alertas.add(new Alerta("ALTO", "Provedor de extracao de nota indisponivel",
                    provedorIndisponivel + " nota(s) falharam com PROVEDOR_INDISPONIVEL nas ultimas "
                            + janelaHoras + "h. Conferir a chave e a cota do Gemini.",
                    "Nota fiscal"));
        }

        if (!nota.extracaoIaConfigurada()) {
            alertas.add(new Alerta("MEDIO", "Extracao de nota por IA desligada",
                    "GEMINI_API_KEY ausente no ambiente: o upload de nota responde 503 e nenhuma imagem "
                            + "e processada.",
                    "Nota fiscal"));
        }

        if (nota.imagensNaoRemovidas() > 0) {
            alertas.add(new Alerta("MEDIO", "Imagens de nota sem remocao confirmada",
                    nota.imagensNaoRemovidas() + " nota(s) esgotaram as 3 tentativas de limpeza da imagem. "
                            + "Exige acao manual (a imagem nao deve ficar retida).",
                    "Nota fiscal"));
        }

        if (nota.jobsPendentes() > 5) {
            alertas.add(new Alerta("BAIXO", "Fila do ETL de nota acumulando",
                    nota.jobsPendentes() + " job(s) aguardando o worker (concorrencia padrao: 2).",
                    "Nota fiscal"));
        }

        if (mensagens.falhasJanela() > 0) {
            String detalhe = mensagens.falhasJanela() + " mensagem(ns) com falha nas ultimas " + janelaHoras + "h.";
            if (mensagens.ultimoErroProvedor() != null) {
                detalhe += " Ultimo erro do provedor: " + mensagens.ultimoErroProvedor();
            }
            alertas.add(new Alerta("MEDIO", "Falha no envio de mensagens", detalhe, "Mensagens & IA"));
        }

        long erros = contadoresLog.getOrDefault("ERROR", 0L) + contadoresLog.getOrDefault("FATAL", 0L);
        if (erros > 0) {
            alertas.add(new Alerta(erros > 10 ? "ALTO" : "MEDIO", "Erros registrados nos logs",
                    erros + " linha(s) ERROR/FATAL nas ultimas " + janelaHoras + "h (tabela logs).",
                    "Logs"));
        }

        if (!"OK".equals(banco.status())) {
            alertas.add(new Alerta("ALTO", "Banco de dados inacessivel",
                    banco.detalhe() == null ? "O teste de conexao nao passou." : banco.detalhe(),
                    "MySQL"));
        } else if (banco.aguardando() != null && banco.aguardando() > 0) {
            alertas.add(new Alerta("MEDIO", "Requisicoes esperando conexao no pool",
                    banco.aguardando() + " thread(s) na fila do HikariCP (maximo do pool: "
                            + banco.conexoesMaximas() + ").",
                    "MySQL"));
        }

        if (nota.emRevisao() > 0) {
            alertas.add(new Alerta("BAIXO", "Notas aguardando revisao",
                    nota.emRevisao() + " nota(s) em EM_REVISAO esperando confirmacao da usuaria.",
                    "Nota fiscal"));
        }

        if (mensagens.lembretesPendentes() > 0 && mensagens.ultimoEnvio() != null
                && Duration.between(mensagens.ultimoEnvio(), LocalDateTime.now()).toHours() >= 24) {
            alertas.add(new Alerta("BAIXO", "Lembretes pendentes sem envio recente",
                    mensagens.lembretesPendentes() + " lembrete(s) pendentes e nenhum envio desde "
                            + mensagens.ultimoEnvio().format(HORA) + ".",
                    "Mensagens & IA"));
        }

        alertas.sort(Comparator.comparingInt(alerta -> switch (alerta.severidade()) {
            case "ALTO" -> 0;
            case "MEDIO" -> 1;
            default -> 2;
        }));
        return alertas;
    }
}
