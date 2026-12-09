package lima.fernanda.ordemservico.infrastructure.persistence.adapter;

import lima.fernanda.ordemservico.domain.exception.EstoqueInsuficienteException;
import lima.fernanda.ordemservico.domain.repository.EstoqueProdutoPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.TreeMap;

@Component
public class EstoqueProdutoJdbcAdapter implements EstoqueProdutoPort {

    private static final String BUSCAR_ESTOQUE = """
            SELECT produto, estoque
            FROM servico_produto
            WHERE id_produto_servico = ? AND fk_usuario = ?
            FOR UPDATE
            """;

    private final JdbcTemplate jdbcTemplate;

    public EstoqueProdutoJdbcAdapter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void baixarEstoque(Integer ordemServicoId, Integer usuarioId, Map<Integer, Integer> quantidades) {
        for (Map.Entry<Integer, Integer> entrada : new TreeMap<>(quantidades).entrySet()) {
            Integer produtoId = entrada.getKey();
            Integer quantidade = entrada.getValue();
            var produtos = jdbcTemplate.query(BUSCAR_ESTOQUE,
                    (rs, row) -> new Estoque(rs.getBoolean("produto"), rs.getInt("estoque")),
                    produtoId, usuarioId);

            if (produtos.isEmpty() || !produtos.get(0).produto()) {
                throw new EstoqueInsuficienteException(
                        "Produto " + produtoId + " não encontrado no estoque deste usuário.");
            }

            int estoqueAtual = produtos.get(0).quantidade();
            if (estoqueAtual < quantidade) {
                throw new EstoqueInsuficienteException(
                        "Estoque insuficiente para o produto " + produtoId
                                + ": disponível " + estoqueAtual + ", necessário " + quantidade + ".");
            }

            int atualizado = jdbcTemplate.update("""
                    UPDATE servico_produto
                    SET estoque = estoque - ?
                    WHERE id_produto_servico = ? AND fk_usuario = ? AND produto = TRUE AND estoque >= ?
                    """, quantidade, produtoId, usuarioId, quantidade);
            if (atualizado != 1) {
                throw new EstoqueInsuficienteException(
                        "Não foi possível atualizar o estoque do produto " + produtoId + ".");
            }

            jdbcTemplate.update("""
                    INSERT INTO ordem_servico_consumo_estoque
                        (ordem_servico_id, usuario_id, produto_id, quantidade, registrada_em)
                    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))
                    """, ordemServicoId, usuarioId, produtoId, quantidade);
        }
    }

    private record Estoque(boolean produto, int quantidade) {}
}
