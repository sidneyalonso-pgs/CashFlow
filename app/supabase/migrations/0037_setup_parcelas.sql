-- PagSmile Treasury — parcelas de Setup do BaaS (formulário do comercial -> conferência -> fila de débitos)
-- O comercial preenche um formulário público (link com token), uma linha por parcela, todas com o
-- mesmo contrato_codigo. O financeiro confere (vira receita prevista) e depois baixa na fila.
-- Rodar DEPOIS da 0036.

create table if not exists setup_parcelas (
  id uuid primary key default gen_random_uuid(),
  contrato_codigo text not null,
  cliente_nome text not null,
  cliente_cnpj text,
  num_conta text,
  parcela_num int not null check (parcela_num > 0),
  parcelas_total int not null check (parcelas_total > 0),
  valor numeric(18,2) not null check (valor > 0),
  vencimento date not null,
  comercial text not null,
  anexo_url text,
  observacao text,
  status text not null default 'aguardando_conferencia'
    check (status in ('aguardando_conferencia','provisionada','debitada','cancelada')),
  revenue_id uuid references revenues(id),
  debitada_em date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_setup_parcelas_status_venc on setup_parcelas (status, vencimento);
create index if not exists idx_setup_parcelas_contrato on setup_parcelas (contrato_codigo);

alter table setup_parcelas enable row level security;

-- só o administrador lê e altera pelo app; o formulário público grava pelo service role (ignora RLS)
drop policy if exists "setup_parcelas_admin" on setup_parcelas;
create policy "setup_parcelas_admin" on setup_parcelas
  for all using (current_user_role() = 'administrador')
  with check (current_user_role() = 'administrador');

drop trigger if exists trg_audit_setup_parcelas on setup_parcelas;
create trigger trg_audit_setup_parcelas after insert or update on setup_parcelas
  for each row execute function log_audit_event();
