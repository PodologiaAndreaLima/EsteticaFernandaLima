package lima.fernanda.ordemservico.application.service;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Alerta;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Banco;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Fila;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Filas;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Http;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Jvm;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Resumo;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Rota;
import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Servidor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.QueueInformation;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.io.File;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryMXBean;
import java.lang.management.OperatingSystemMXBean;
import java.lang.management.RuntimeMXBean;
import java.lang.management.ThreadMXBean;
import java.net.InetAddress;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Reune os sinais de saude do microservico em uma unica leitura: host, JVM,
 * trafego HTTP (MeterRegistry do Actuator), pool do HikariCP e o estado real
 * das filas do RabbitMQ (profundidade e consumidores via RabbitAdmin).
 */
@Service
public class ObservabilidadeApplicationService {

    private static final Logger log = LoggerFactory.getLogger(ObservabilidadeApplicationService.class);

    private static final String NOME_SERVICO = "ordem-servico-ms";
    private static final String METRICA_HTTP = "http.server.requests";
    private static final String JANELA_HTTP = "acumulado desde a subida do servico (p95/max: janela de 5 min)";
    private static final List<String> PREFIXOS_IGNORADOS = List.of("/observabilidade", "/actuator");

    private static final Map<String, String> GRUPOS_POR_PREFIXO = new LinkedHashMap<>();

    static {
        GRUPOS_POR_PREFIXO.put("/ordens-servico", "Ordens de servico");
        GRUPOS_POR_PREFIXO.put("/dashboard", "Dashboard detalhada");
    }

    private final ObjectProvider<MeterRegistry> registryProvider;
    private final ObjectProvider<RabbitAdmin> rabbitAdminProvider;
    private final DataSource dataSource;

    @Value("${rabbitmq.queue.ordem-servico:ordem-servico.queue}")
    private String nomeFilaPrincipal;

    @Value("${rabbitmq.queue.ordem-servico-dlq:ordem-servico.dlq}")
    private String nomeFilaDlq;

    @Value("${rabbitmq.exchange.ordem-servico:ordem-servico.exchange}")
    private String nomeExchange;

    public ObservabilidadeApplicationService(ObjectProvider<MeterRegistry> registryProvider,
                                             ObjectProvider<RabbitAdmin> rabbitAdminProvider,
                                             DataSource dataSource) {
        this.registryProvider = registryProvider;
        this.rabbitAdminProvider = rabbitAdminProvider;
        this.dataSource = dataSource;
    }

    public Resumo resumo() {
        Http http = http();
        Banco banco = banco();
        Filas filas = filas();

        return new Resumo(
                NOME_SERVICO,
                instancia(),
                Instant.now(),
                servidor(),
                jvm(),
                http,
                banco,
                filas,
                montarAlertas(banco, filas));
    }

    private String instancia() {
        try {
            return InetAddress.getLocalHost().getHostName();
        } catch (Exception ex) {
            return "desconhecida";
        }
    }

    private Servidor servidor() {
        OperatingSystemMXBean os = ManagementFactory.getOperatingSystemMXBean();
        Double cpu = null;
        Long memoriaTotal = null;
        Long memoriaUsada = null;

        if (os instanceof com.sun.management.OperatingSystemMXBean estendido) {
            cpu = percentual(estendido.getCpuLoad());
            long total = estendido.getTotalMemorySize();
            long livre = estendido.getFreeMemorySize();
            if (total > 0) {
                memoriaTotal = total;
                memoriaUsada = total - livre;
            }
        }

        File raiz = new File(".");
        long discoTotal = raiz.getTotalSpace();

        return new Servidor(
                cpu,
                os.getAvailableProcessors(),
                memoriaUsada,
                memoriaTotal,
                discoTotal > 0 ? raiz.getUsableSpace() : null,
                discoTotal > 0 ? discoTotal : null);
    }

    private Jvm jvm() {
        RuntimeMXBean runtime = ManagementFactory.getRuntimeMXBean();
        MemoryMXBean memoria = ManagementFactory.getMemoryMXBean();
        ThreadMXBean threads = ManagementFactory.getThreadMXBean();
        OperatingSystemMXBean os = ManagementFactory.getOperatingSystemMXBean();

        Double cpuProcesso = null;
        if (os instanceof com.sun.management.OperatingSystemMXBean estendido) {
            cpuProcesso = percentual(estendido.getProcessCpuLoad());
        }

        return new Jvm(
                runtime.getUptime() / 1000,
                Instant.ofEpochMilli(runtime.getStartTime()),
                cpuProcesso,
                memoria.getHeapMemoryUsage().getUsed(),
                memoria.getHeapMemoryUsage().getMax(),
                memoria.getNonHeapMemoryUsage().getUsed(),
                threads.getThreadCount(),
                threads.getPeakThreadCount());
    }

    private Http http() {
        MeterRegistry registry = registryProvider.getIfAvailable();
        if (registry == null) {
            return new Http(JANELA_HTTP, 0, 0, 0, null, null, null, List.of());
        }

        Map<String, Acumulador> porGrupo = new LinkedHashMap<>();
        GRUPOS_POR_PREFIXO.values().forEach(grupo -> porGrupo.putIfAbsent(grupo, new Acumulador()));
        Acumulador total = new Acumulador();

        for (Timer timer : registry.find(METRICA_HTTP).timers()) {
            String uri = timer.getId().getTag("uri");
            if (uri == null || PREFIXOS_IGNORADOS.stream().anyMatch(uri::startsWith)) {
                continue;
            }
            porGrupo.computeIfAbsent(grupoDe(uri), chave -> new Acumulador()).somar(timer);
            total.somar(timer);
        }

        List<Rota> rotas = new ArrayList<>();
        porGrupo.forEach((grupo, acumulador) -> {
            if (acumulador.requisicoes > 0) {
                rotas.add(acumulador.paraRota(grupo));
            }
        });
        rotas.sort(Comparator.comparingLong(Rota::requisicoes).reversed());

        return new Http(JANELA_HTTP, total.requisicoes, total.erros4xx, total.erros5xx,
                total.latenciaMediaMs(), total.latenciaP95Ms(), total.latenciaMaxMs(), rotas);
    }

    private Banco banco() {
        String status = "FORA";
        String detalhe = null;
        Long latenciaMs = null;
        String produto = null;

        long inicio = System.nanoTime();
        try (Connection conexao = dataSource.getConnection()) {
            boolean valida = conexao.isValid(2);
            latenciaMs = (System.nanoTime() - inicio) / 1_000_000;
            status = valida ? "OK" : "FORA";
            DatabaseMetaData meta = conexao.getMetaData();
            produto = meta.getDatabaseProductName() + " " + meta.getDatabaseProductVersion();
            if (!valida) {
                detalhe = "A conexao obtida do pool nao respondeu ao teste de validade.";
            }
        } catch (Exception ex) {
            detalhe = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            log.warn("Observabilidade: falha ao consultar o banco - {}", detalhe);
        }

        Integer ativas = null;
        Integer idle = null;
        Integer totais = null;
        Integer maximas = null;
        Integer aguardando = null;

        if (dataSource instanceof HikariDataSource hikari) {
            maximas = hikari.getMaximumPoolSize();
            HikariPoolMXBean pool = hikari.getHikariPoolMXBean();
            if (pool != null) {
                ativas = pool.getActiveConnections();
                idle = pool.getIdleConnections();
                totais = pool.getTotalConnections();
                aguardando = pool.getThreadsAwaitingConnection();
            }
        }

        return new Banco(status, detalhe, latenciaMs, produto, ativas, idle, totais, maximas, aguardando);
    }

    /** Profundidade e consumidores das filas, direto do broker. */
    private Filas filas() {
        RabbitAdmin admin = rabbitAdminProvider.getIfAvailable();
        if (admin == null) {
            return new Filas("DESLIGADO", "RabbitAdmin indisponivel: a integracao com RabbitMQ nao subiu.",
                    nomeExchange, List.of());
        }

        List<Fila> filas = new ArrayList<>();
        try {
            filas.add(consultarFila(admin, nomeFilaPrincipal, "principal"));
            filas.add(consultarFila(admin, nomeFilaDlq, "dead letter"));
        } catch (Exception ex) {
            String detalhe = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            log.warn("Observabilidade: falha ao consultar o RabbitMQ - {}", detalhe);
            return new Filas("FORA", detalhe, nomeExchange, List.of());
        }

        boolean semInformacao = filas.stream().anyMatch(fila -> fila.mensagens() == null);
        return new Filas(semInformacao ? "ATENCAO" : "OK",
                semInformacao ? "Alguma fila nao foi encontrada no broker." : null,
                nomeExchange, filas);
    }

    private Fila consultarFila(RabbitAdmin admin, String nome, String papel) {
        QueueInformation informacao = admin.getQueueInfo(nome);
        if (informacao == null) {
            return new Fila(nome, papel, null, null);
        }
        return new Fila(nome, papel, informacao.getMessageCount(), informacao.getConsumerCount());
    }

    private List<Alerta> montarAlertas(Banco banco, Filas filas) {
        List<Alerta> alertas = new ArrayList<>();

        if ("FORA".equals(filas.status()) || "DESLIGADO".equals(filas.status())) {
            alertas.add(new Alerta("ALTO", "RabbitMQ inacessivel",
                    filas.detalhe() == null ? "Nao foi possivel consultar as filas." : filas.detalhe(),
                    "RabbitMQ"));
        }

        for (Fila fila : filas.filas()) {
            if (fila.mensagens() == null) {
                alertas.add(new Alerta("MEDIO", "Fila nao encontrada no broker",
                        "A fila " + fila.nome() + " nao foi declarada ou foi removida.", "RabbitMQ"));
                continue;
            }
            if ("dead letter".equals(fila.papel()) && fila.mensagens() > 0) {
                alertas.add(new Alerta("ALTO", "Mensagens na dead letter queue",
                        fila.mensagens() + " evento(s) de ordem de servico nao foram processados e cairam em "
                                + fila.nome() + ". A dashboard detalhada fica defasada.", "RabbitMQ"));
            }
            if ("principal".equals(fila.papel())) {
                if (fila.consumidores() != null && fila.consumidores() == 0) {
                    alertas.add(new Alerta("ALTO", "Fila principal sem consumidor",
                            fila.nome() + " esta sem consumidor ativo: os eventos acumulam sem processamento.",
                            "RabbitMQ"));
                } else if (fila.mensagens() > 50) {
                    alertas.add(new Alerta("MEDIO", "Fila principal acumulando",
                            fila.mensagens() + " mensagem(ns) aguardando em " + fila.nome() + ".", "RabbitMQ"));
                }
            }
        }

        if (!"OK".equals(banco.status())) {
            alertas.add(new Alerta("ALTO", "Banco de dados inacessivel",
                    banco.detalhe() == null ? "O teste de conexao nao passou." : banco.detalhe(), "MySQL"));
        } else if (banco.aguardando() != null && banco.aguardando() > 0) {
            alertas.add(new Alerta("MEDIO", "Requisicoes esperando conexao no pool",
                    banco.aguardando() + " thread(s) na fila do HikariCP (maximo do pool: "
                            + banco.conexoesMaximas() + ").", "MySQL"));
        }

        alertas.sort(Comparator.comparingInt(alerta -> switch (alerta.severidade()) {
            case "ALTO" -> 0;
            case "MEDIO" -> 1;
            default -> 2;
        }));
        return alertas;
    }

    private String grupoDe(String uri) {
        return GRUPOS_POR_PREFIXO.entrySet().stream()
                .filter(entrada -> uri.equals(entrada.getKey()) || uri.startsWith(entrada.getKey() + "/"))
                .map(Map.Entry::getValue)
                .findFirst()
                .orElse("Outras rotas");
    }

    private static Double percentual(double valor) {
        if (Double.isNaN(valor) || valor < 0) {
            return null;
        }
        return arredondar(valor * 100);
    }

    private static Double arredondar(double valor) {
        return Math.round(valor * 10.0) / 10.0;
    }

    private static final class Acumulador {
        private long requisicoes;
        private long erros4xx;
        private long erros5xx;
        private double tempoTotalMs;
        private double maxMs;
        private double p95Ms;

        private void somar(Timer timer) {
            long contagem = timer.count();
            requisicoes += contagem;
            tempoTotalMs += timer.totalTime(TimeUnit.MILLISECONDS);
            maxMs = Math.max(maxMs, timer.max(TimeUnit.MILLISECONDS));

            String resultado = timer.getId().getTag("outcome");
            if ("SERVER_ERROR".equals(resultado)) {
                erros5xx += contagem;
            } else if ("CLIENT_ERROR".equals(resultado)) {
                erros4xx += contagem;
            }

            for (ValueAtPercentile percentil : timer.takeSnapshot().percentileValues()) {
                if (Math.abs(percentil.percentile() - 0.95) < 0.0001) {
                    p95Ms = Math.max(p95Ms, percentil.value(TimeUnit.MILLISECONDS));
                }
            }
        }

        private Double latenciaMediaMs() {
            return requisicoes > 0 ? arredondar(tempoTotalMs / requisicoes) : null;
        }

        private Double latenciaMaxMs() {
            return maxMs > 0 ? arredondar(maxMs) : null;
        }

        /**
         * Maior p95 entre as rotas do grupo: percentis de histogramas distintos
         * nao se somam. Limitado ao max porque o percentil interpolado pode
         * estourar o maior tempo realmente medido.
         */
        private Double latenciaP95Ms() {
            if (p95Ms <= 0) {
                return null;
            }
            return arredondar(maxMs > 0 ? Math.min(p95Ms, maxMs) : p95Ms);
        }

        private Rota paraRota(String grupo) {
            return new Rota(grupo, requisicoes, erros4xx, erros5xx,
                    latenciaMediaMs(), latenciaP95Ms(), latenciaMaxMs());
        }
    }
}
