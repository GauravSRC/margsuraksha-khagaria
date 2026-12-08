-- Replace the marked UUID with the invited operator's Auth user ID.
-- Run once per chosen admin from the Supabase dashboard SQL Editor.
do $$
declare
  operator_id constant uuid := '00000000-0000-0000-0000-000000000000'; -- REPLACE WITH ADMIN USER UUID
  showcase_id constant uuid := 'b73cb834-bd58-41ee-b420-7cd5ea65b78b';
begin
  if not exists (select 1 from auth.users where id = operator_id) then
    raise exception 'Replace the placeholder with the invited user UUID from Authentication > Users';
  end if;

  insert into public.workspaces(id, name, provenance)
  values (showcase_id, 'Khagaria synthetic showcase', '{
    "status":"synthetic",
    "source":"MargSuraksha deterministic scenario, seed 305",
    "coverageStart":"2023-01-01",
    "coverageEnd":"2026-12-07",
    "importedAt":"2026-12-08T00:00:00.000Z",
    "mappingVersion":"crash-canonical-v1",
    "parameters":{"seed":305,"asOf":"2026-12-08","historicalYears":"2023–2025","coverageComplete":false}
  }'::jsonb)
  on conflict (id) do nothing;

  insert into public.workspace_memberships(workspace_id, user_id, role)
  values (showcase_id, operator_id, 'admin')
  on conflict (workspace_id, user_id) do nothing;
end;
$$;
