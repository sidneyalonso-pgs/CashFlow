-- Dados comerciais do contrato BaaS informados pelo comercial (iguais em todas as parcelas do contrato):
-- início da cobrança, mensalidades por faixa de meses (Master e subcontas), taxa de abertura,
-- introducer e % por produto. O PDF do contrato fica no bucket privado "contratos-baas".
-- Rodar DEPOIS da 0039.
alter table setup_parcelas add column if not exists contrato_dados jsonb;
alter table setup_parcelas add column if not exists anexo_path text;
alter table setup_parcelas add column if not exists billing_client_id uuid references billing_clients(id);
