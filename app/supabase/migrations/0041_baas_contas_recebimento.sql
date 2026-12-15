-- Contas da PagSmile que recebem o Pix do setup (cliente sem conta cadastrada).
-- Os dados bancários ficam SÓ no banco (cadastrados pela tabela), nunca no código.
-- Rodar DEPOIS da 0040. A linha da conta é inserida por fora deste arquivo.
create table if not exists baas_contas_recebimento (
  id uuid primary key default gen_random_uuid(),
  rotulo text not null,
  banco text not null,
  cnpj text,
  agencia text,
  conta text,
  chave_pix text,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table baas_contas_recebimento enable row level security;

drop policy if exists "baas_contas_recebimento_select" on baas_contas_recebimento;
create policy "baas_contas_recebimento_select" on baas_contas_recebimento
  for select using (current_user_role() in ('administrador', 'comercial'));

drop policy if exists "baas_contas_recebimento_admin" on baas_contas_recebimento;
create policy "baas_contas_recebimento_admin" on baas_contas_recebimento
  for all using (current_user_role() = 'administrador')
  with check (current_user_role() = 'administrador');
