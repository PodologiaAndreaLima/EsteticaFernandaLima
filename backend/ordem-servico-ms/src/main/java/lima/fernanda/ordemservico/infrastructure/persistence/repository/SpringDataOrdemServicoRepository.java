package lima.fernanda.ordemservico.infrastructure.persistence.repository;

import lima.fernanda.ordemservico.infrastructure.persistence.entity.OrdemServicoEntity;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface SpringDataOrdemServicoRepository extends JpaRepository<OrdemServicoEntity, Integer> {

    @Override
    @EntityGraph(attributePaths = "itens")
    Page<OrdemServicoEntity> findAll(Pageable pageable);

    @Override
    @EntityGraph(attributePaths = "itens")
    Optional<OrdemServicoEntity> findById(Integer id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @EntityGraph(attributePaths = "itens")
    @Query("select o from OrdemServicoEntity o where o.id = :id")
    Optional<OrdemServicoEntity> findByIdForUpdate(@Param("id") Integer id);
}
