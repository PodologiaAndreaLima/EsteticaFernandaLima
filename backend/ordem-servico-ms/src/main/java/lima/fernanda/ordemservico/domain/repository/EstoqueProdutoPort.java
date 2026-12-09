package lima.fernanda.ordemservico.domain.repository;

import java.util.Map;

public interface EstoqueProdutoPort {
    void baixarEstoque(Integer ordemServicoId, Integer usuarioId, Map<Integer, Integer> quantidades);
}
