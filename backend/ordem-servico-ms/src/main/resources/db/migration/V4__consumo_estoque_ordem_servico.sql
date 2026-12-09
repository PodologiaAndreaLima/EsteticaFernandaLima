CREATE TABLE ordem_servico_consumo_estoque (
    ordem_servico_id INT NOT NULL,
    usuario_id BIGINT NOT NULL,
    produto_id INT NOT NULL,
    quantidade INT NOT NULL,
    registrada_em DATETIME(6) NOT NULL,
    PRIMARY KEY (ordem_servico_id, produto_id),
    KEY ix_consumo_estoque_produto (produto_id),
    CONSTRAINT ck_consumo_estoque_quantidade CHECK (quantidade > 0)
);
