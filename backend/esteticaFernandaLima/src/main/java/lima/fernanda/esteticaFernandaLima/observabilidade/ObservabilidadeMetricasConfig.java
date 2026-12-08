package lima.fernanda.esteticaFernandaLima.observabilidade;

import io.micrometer.core.instrument.Meter;
import io.micrometer.core.instrument.config.MeterFilter;
import io.micrometer.core.instrument.distribution.DistributionStatisticConfig;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

/**
 * Liga o calculo de percentis de {@code http.server.requests}.
 *
 * Feito em codigo (e nao em application.properties) porque o properties real
 * nao e versionado: assim o painel mostra p95 em qualquer ambiente, sem depender
 * de um ajuste manual de configuracao.
 */
@Configuration
public class ObservabilidadeMetricasConfig {

    private static final String METRICA_HTTP = "http.server.requests";

    @Bean
    public MeterFilter percentisRequisicoesHttp() {
        return new MeterFilter() {
            @Override
            public DistributionStatisticConfig configure(Meter.Id id, DistributionStatisticConfig config) {
                if (!METRICA_HTTP.equals(id.getName())) {
                    return config;
                }
                // Janela movel de 5 min para p95/max; count e totalTime seguem acumulados.
                return DistributionStatisticConfig.builder()
                        .percentiles(0.95, 0.99)
                        .expiry(Duration.ofMinutes(5))
                        .build()
                        .merge(config);
            }
        };
    }
}
