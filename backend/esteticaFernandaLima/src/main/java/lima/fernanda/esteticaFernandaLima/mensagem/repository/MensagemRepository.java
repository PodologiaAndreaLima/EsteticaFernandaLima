package lima.fernanda.esteticaFernandaLima.mensagem.repository;

import lima.fernanda.esteticaFernandaLima.mensagem.model.Mensagem;
import lima.fernanda.esteticaFernandaLima.mensagem.model.StatusMensagem;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface MensagemRepository extends JpaRepository<Mensagem, Long> {
    Page<Mensagem> findByClinicaId(String clinicaId, Pageable pageable);
    Page<Mensagem> findByClinicaIdAndLembreteId(String clinicaId, Long lembreteId, Pageable pageable);

    // ---- Observabilidade (somente leitura) ----

    long countByStatusAndCriadoEmAfter(StatusMensagem status, LocalDateTime desde);

    @Query("select max(m.enviadoEm) from Mensagem m")
    LocalDateTime ultimoEnvio();

    @Query("select m.erroProvedor from Mensagem m where m.status = 'FALHA' " +
            "and m.erroProvedor is not null order by m.criadoEm desc")
    List<String> errosDeProvedorRecentes(Pageable pagina);
}
