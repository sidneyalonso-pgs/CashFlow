-- Acesso do comercial ao formulário de setup do BaaS (login normal, perfil restrito).
-- Rodar DEPOIS da 0038 (que cria o papel 'comercial'), em execução separada.

-- 1) Identifica quem enviou cada contrato
alter table setup_parcelas add column if not exists comercial_email text;

-- 2) Tabelas com leitura aberta a "qualquer logado" passam a excluir o comercial: ele só usa o
--    formulário e não pode ler cadastros pela API.
drop policy if exists "suppliers_select" on suppliers;
create policy "suppliers_select" on suppliers for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "customers_select" on customers;
create policy "customers_select" on customers for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "categories_select" on categories;
create policy "categories_select" on categories for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "subcategories_select" on subcategories;
create policy "subcategories_select" on subcategories for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "reconciliations_select" on reconciliations;
create policy "reconciliations_select" on reconciliations for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "chart_of_accounts_select" on chart_of_accounts;
create policy "chart_of_accounts_select" on chart_of_accounts for select using (auth.uid() is not null and current_user_role() <> 'comercial');
drop policy if exists "revenue_components_select" on revenue_components;
create policy "revenue_components_select" on revenue_components for select using (auth.uid() is not null and current_user_role() <> 'comercial');
