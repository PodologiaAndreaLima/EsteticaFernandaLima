package lima.fernanda.esteticaFernandaLima.repository;

import lima.fernanda.esteticaFernandaLima.model.NotaFiscalItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface NotaFiscalItemRepository extends JpaRepository<NotaFiscalItem, Long> {
    List<NotaFiscalItem> findByNotaIdAndNotaUsuarioIdOrderByOrdemAsc(Long notaId, Long usuarioId);

    Optional<NotaFiscalItem> findByIdAndNotaIdAndNotaUsuarioId(Long id, Long notaId, Long usuarioId);

    // ---- Observabilidade (somente leitura) ----

    @Query("select count(i) from NotaFiscalItem i where i.nota.criadaEm >= :desde")
    long contarItensDesde(@Param("desde") Instant desde);

    @Query("select count(i) from NotaFiscalItem i where i.nota.criadaEm >= :desde " +
            "and i.status in ('INVALIDO','REJEITADO')")
    long contarItensRejeitadosDesde(@Param("desde") Instant desde);
}
