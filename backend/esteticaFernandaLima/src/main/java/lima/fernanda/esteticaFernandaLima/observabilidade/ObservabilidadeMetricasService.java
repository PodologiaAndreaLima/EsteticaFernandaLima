package lima.fernanda.esteticaFernandaLima.observabilidade;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Banco;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Http;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Jvm;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Rota;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Servidor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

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
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Coleta os sinais de infraestrutura do proprio processo: host, JVM, trafego
 * HTTP (MeterRegistry do Actuator) e pool de conexoes do banco.
 *
 * Fica fora do pacote {@code service} de proposito: o LoggingAspect intercepta
 * {@code service.*} e gravaria duas linhas na tabela de logs a cada leitura do
 * painel, poluindo justamente o dado que o painel exibe.
 */
@Component
public class ObservabilidadeMetricasService {

    private static final Logger log = LoggerFactory.getLogger(ObservabilidadeMetricasService.class);

    private static final String METRICA_HTTP = "http.server.requests";
    private static final String JANELA_HTTP = "acumulado desde a subida do servico (p95/max: janela de 5 min)";

    /** Prefixo da URI -> nome do modulo exibido no painel. A ordem define a ordem da tabela. */
    private static final Map<String, String> GRUPOS_POR_PREFIXO = new LinkedHashMap<>();

    static {
        GRUPOS_POR_PREFIXO.put("/usuarios", "Usuarios & acesso");
        GRUPOS_POR_PREFIXO.put("/cliente", "Clientes");
        GRUPOS_POR_PREFIXO.put("/funcionarios", "Funcionarios");
        GRUPOS_POR_PREFIXO.put("/servico-produto", "Servicos & Produtos");
        GRUPOS_POR_PREFIXO.put("/combo", "Combos");
        GRUPOS_POR_PREFIXO.put("/custos-fixos", "Financeiro & Custos");
        GRUPOS_POR_PREFIXO.put("/custos-extras", "Financeiro & Custos");
        GRUPOS_POR_PREFIXO.put("/dash-simples", "Dashboards");
        GRUPOS_POR_PREFIXO.put("/dash-detalhada", "Dashboards");
        GRUPOS_POR_PREFIXO.put("/estoque/notas", "Nota fiscal (ETL)");
        GRUPOS_POR_PREFIXO.put("/lembretes", "Mensagens & IA");
        GRUPOS_POR_PREFIXO.put("/mensagens", "Mensagens & IA");
        // Caminho mais lento da API: chama a OpenAI de forma sincrona (timeout de 10s).
        // Fica em grupo proprio para nao diluir a latencia dele na media das outras rotas.
        GRUPOS_POR_PREFIXO.put("/assistente-ia", "Assistente de IA");
    }

    /** Rotas do proprio painel e do actuator nao entram na conta para nao medir o medidor. */
    private static final List<String> PREFIXOS_IGNORADOS = List.of("/observabilidade", "/actuator");

    private final ObjectProvider<MeterRegistry> registryProvider;
    private final DataSource dataSource;

    public ObservabilidadeMetricasService(ObjectProvider<MeterRegistry> registryProvider, DataSource dataSource) {
        this.registryProvider = registryProvider;
        this.dataSource = dataSource;
    }

    public String instancia() {
        try {
            return InetAddress.getLocalHost().getHostName();
        } catch (Exception ex) {
            return "desconhecida";
        }
    }

    public Servidor servidor() {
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
        long discoLivre = raiz.getUsableSpace();

        return new Servidor(
                cpu,
                os.getAvailableProcessors(),
                memoriaUsada,
                memoriaTotal,
                discoTotal > 0 ? discoLivre : null,
                discoTotal > 0 ? discoTotal : null);
    }

    public Jvm jvm() {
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

    /** Agrega {@code http.server.requests} por modulo da API. */
    public Http http() {
        MeterRegistry registry = registryProvider.getIfAvailable();
        if (registry == null) {
            return new Http(JANELA_HTTP, 0, 0, 0, null, null, null, List.of());
        }

        Collection<Timer> timers = registry.find(METRICA_HTTP).timers();
        Map<String, Acumulador> porGrupo = new LinkedHashMap<>();
        GRUPOS_POR_PREFIXO.values().forEach(grupo -> porGrupo.putIfAbsent(grupo, new Acumulador()));
        Acumulador total = new Acumulador();

        for (Timer timer : timers) {
            String uri = timer.getId().getTag("uri");
            if (uri == null || ignorada(uri)) {
                continue;
            }
            Acumulador acumulador = porGrupo.computeIfAbsent(grupoDe(uri), chave -> new Acumulador());
            acumulador.somar(timer);
            total.somar(timer);
        }

        List<Rota> rotas = new ArrayList<>();
        porGrupo.forEach((grupo, acumulador) -> {
            if (acumulador.requisicoes > 0) {
                rotas.add(acumulador.paraRota(grupo));
            }
        });
        rotas.sort(Comparator.comparingLong(Rota::requisicoes).reversed());

        return new Http(
                JANELA_HTTP,
                total.requisicoes,
                total.erros4xx,
                total.erros5xx,
                total.latenciaMediaMs(),
                total.latenciaP95Ms(),
                total.latenciaMaxMs(),
                rotas);
    }

    public Banco banco() {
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

    private boolean ignorada(String uri) {
        return PREFIXOS_IGNORADOS.stream().anyMatch(uri::startsWith);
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

    /** Soma de varios timers do mesmo modulo. */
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
         * p95 do modulo = maior p95 entre as rotas do modulo. Percentis de
         * histogramas diferentes nao se somam, entao usamos a pior rota como
         * representante (aproximacao conservadora, documentada no painel).
         *
         * O percentil vem interpolado do ring buffer e pode estourar o maior
         * tempo realmente medido; limitamos ao max para o painel nao exibir
         * p95 maior que a latencia maxima.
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
