
package lima.fernanda.esteticaFernandaLima.controller;

import lima.fernanda.esteticaFernandaLima.dto.assistenteia.DadosDashboardIARequest;
import lima.fernanda.esteticaFernandaLima.dto.assistenteia.DadosDashboardIAResponse;
import lima.fernanda.esteticaFernandaLima.dto.assistenteia.SugestaoIAResponse;

import lima.fernanda.esteticaFernandaLima.service.AssistenteIAService;

import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/assistente-ia")
public class AssistenteIAController {

    private final AssistenteIAService assistenteIAService;

    public AssistenteIAController(
            AssistenteIAService assistenteIAService
    ) {
        this.assistenteIAService = assistenteIAService;
    }

    // Buscar indicadores reais do dashboard
    @PostMapping("/dados")
    public DadosDashboardIAResponse buscarDados(
            @RequestBody DadosDashboardIARequest request
    ) {
        return assistenteIAService.buscarDados(request);
    }

    // Gerar sugestões utilizando inteligência artificial
    @PostMapping("/sugestoes")
    public List<SugestaoIAResponse> gerarSugestoes(
            @RequestBody DadosDashboardIARequest request
    ) {
        return assistenteIAService.gerarSugestoes(request);
    }
}
