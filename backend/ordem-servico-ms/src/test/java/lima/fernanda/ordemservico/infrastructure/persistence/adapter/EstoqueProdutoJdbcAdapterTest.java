package lima.fernanda.ordemservico.infrastructure.persistence.adapter;

import lima.fernanda.ordemservico.domain.exception.EstoqueInsuficienteException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class EstoqueProdutoJdbcAdapterTest {

    private JdbcTemplate jdbcTemplate;
    private TransactionTemplate transaction;
    private EstoqueProdutoJdbcAdapter adapter;

    @BeforeEach
    void setUp() {
        var dataSource = new DriverManagerDataSource(
                "jdbc:h2:mem:estoque" + UUID.randomUUID().toString().replace("-", "")
                        + ";MODE=MySQL;DB_CLOSE_DELAY=-1",
                "sa",
                "");
        dataSource.setDriverClassName("org.h2.Driver");
        jdbcTemplate = new JdbcTemplate(dataSource);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        adapter = new EstoqueProdutoJdbcAdapter(jdbcTemplate);

        jdbcTemplate.execute("""
                CREATE TABLE servico_produto (
                    id_produto_servico INT PRIMARY KEY,
                    fk_usuario INT NOT NULL,
                    produto BOOLEAN NOT NULL,
                    estoque INT NOT NULL
                )
                """);
        jdbcTemplate.execute("""
                CREATE TABLE ordem_servico_consumo_estoque (
                    ordem_servico_id INT NOT NULL,
                    usuario_id BIGINT NOT NULL,
                    produto_id INT NOT NULL,
                    quantidade INT NOT NULL,
                    registrada_em TIMESTAMP NOT NULL,
                    PRIMARY KEY (ordem_servico_id, produto_id)
                )
                """);
        jdbcTemplate.update("INSERT INTO servico_produto VALUES (7, 1, TRUE, 10)");
        jdbcTemplate.update("INSERT INTO servico_produto VALUES (8, 1, TRUE, 1)");
        jdbcTemplate.update("INSERT INTO servico_produto VALUES (9, 1, FALSE, 10)");
    }

    @Test
    void deveAtualizarEstoqueERegistrarConsumo() {
        transaction.executeWithoutResult(status -> adapter.baixarEstoque(101, 1, Map.of(7, 4)));

        assertEquals(6, estoque(7));
        assertEquals(4, jdbcTemplate.queryForObject("""
                SELECT quantidade FROM ordem_servico_consumo_estoque
                WHERE ordem_servico_id = 101 AND produto_id = 7
                """, Integer.class));
    }

    @Test
    void deveReverterTodosOsDebitosSeUmProdutoNaoTiverSaldo() {
        assertThrows(EstoqueInsuficienteException.class,
                () -> transaction.executeWithoutResult(
                        status -> adapter.baixarEstoque(101, 1, Map.of(7, 3, 8, 2))));

        assertEquals(10, estoque(7));
        assertEquals(1, estoque(8));
        assertEquals(0, jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM ordem_servico_consumo_estoque", Integer.class));
    }

    @Test
    void naoDeveBaixarEstoqueDeUmServico() {
        assertThrows(EstoqueInsuficienteException.class,
                () -> transaction.executeWithoutResult(
                        status -> adapter.baixarEstoque(101, 1, Map.of(9, 1))));

        assertEquals(10, estoque(9));
    }

    private int estoque(int produtoId) {
        return jdbcTemplate.queryForObject("""
                SELECT estoque FROM servico_produto
                WHERE id_produto_servico = ?
                """, Integer.class, produtoId);
    }
}
