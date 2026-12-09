package lima.fernanda.esteticaFernandaLima.observabilidade;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lima.fernanda.esteticaFernandaLima.observabilidade.dto.ObservabilidadeContrato.Resumo;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Fonte unica do painel de observabilidade do backend principal.
 * Exposto apenas para ADMIN porque reune dados de infraestrutura e de logs.
 */
@RestController
@RequestMapping("/observabilidade")
@Tag(name = "Observabilidade", description = "Saude do backend principal: servidor, JVM, HTTP, MySQL, nota fiscal, mensagens e logs")
@SecurityRequirement(name = "Bearer")
@PreAuthorize("hasRole('ADMIN')")
public class ObservabilidadeController {

    private static final int JANELA_MINIMA_HORAS = 1;
    private static final int JANELA_MAXIMA_HORAS = 168;

    private final ObservabilidadeService service;

    public ObservabilidadeController(ObservabilidadeService service) {
        this.service = service;
    }

    @GetMapping("/resumo")
    @Operation(summary = "Resumo de saude do servico",
            description = "Retorna os sinais do servico em uma unica chamada. O parametro janelaHoras "
                    + "limita apenas os contadores de nota fiscal, mensagens e logs (1 a 168 horas).")
    @ApiResponse(responseCode = "200", description = "Resumo coletado")
    @ApiResponse(responseCode = "403", description = "Usuario sem perfil ADMIN")
    public ResponseEntity<Resumo> getResumo(@RequestParam(defaultValue = "24") int janelaHoras) {
        int janela = Math.min(Math.max(janelaHoras, JANELA_MINIMA_HORAS), JANELA_MAXIMA_HORAS);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(service.resumo(janela));
    }
}
