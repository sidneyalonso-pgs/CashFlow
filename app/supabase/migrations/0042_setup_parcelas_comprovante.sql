-- Comprovante do Pix anexado pelo comercial depois do envio do contrato (por parcela).
-- Rodar DEPOIS da 0041.
alter table setup_parcelas add column if not exists comprovante_paths jsonb;
alter table setup_parcelas add column if not exists comprovante_em timestamptz;
