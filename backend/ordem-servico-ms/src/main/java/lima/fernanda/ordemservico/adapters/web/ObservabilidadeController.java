package lima.fernanda.ordemservico.adapters.web;

import lima.fernanda.ordemservico.application.dto.ObservabilidadeResumoResponse.Resumo;
import lima.fernanda.ordemservico.application.service.ObservabilidadeApplicationService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Fonte do painel de observabilidade para o microservico.
 * Responder 200 aqui ja e o sinal de que o servico esta no ar.
 */
@RestController
@RequestMapping("/observabilidade")
@CrossOrigin(origins = {
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:8080",
        "http://32.199.242.142"
}, allowCredentials = "true")
public class ObservabilidadeController {

    private final ObservabilidadeApplicationService observabilidadeService;

    public ObservabilidadeController(ObservabilidadeApplicationService observabilidadeService) {
        this.observabilidadeService = observabilidadeService;
    }

    @GetMapping("/resumo")
    public ResponseEntity<Resumo> getResumo() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(observabilidadeService.resumo());
    }
}
