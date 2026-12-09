package lima.fernanda.esteticaFernandaLima.repository;

import lima.fernanda.esteticaFernandaLima.model.Log;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface LogRepository extends JpaRepository<Log, Long> {

    // ---- Observabilidade (somente leitura) ----
    // Os dois filtros usam o indice (nivel, data_criacao) declarado em Log.

    @Query("select l from Log l where l.nivel in :niveis order by l.dataCriacao desc")
    List<Log> buscarPorNiveis(@Param("niveis") List<String> niveis, Pageable pagina);

    @Query("select l.nivel, count(l) from Log l where l.nivel in :niveis " +
            "and l.dataCriacao >= :desde group by l.nivel")
    List<Object[]> contarPorNivelDesde(@Param("niveis") List<String> niveis,
                                       @Param("desde") LocalDateTime desde);
}
