begin;

-- The transaction is rolled back. No app data or accounts are retained.
insert into auth.users(id, email)
values ('10000000-0000-0000-0000-000000000001', 'ms-analyst@example.test'),
       ('10000000-0000-0000-0000-000000000002', 'ms-viewer@example.test'),
       ('10000000-0000-0000-0000-000000000003', 'ms-admin@example.test');

insert into public.workspaces(id, name, provenance)
values ('20000000-0000-0000-0000-000000000001', 'RLS fixture A', '{"status":"synthetic"}'),
       ('20000000-0000-0000-0000-000000000002', 'RLS fixture B', '{"status":"synthetic"}');

insert into public.workspace_memberships(workspace_id, user_id, role)
values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'analyst'),
       ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'viewer'),
       ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'admin');

insert into public.workspace_records(workspace_id, kind, id, data)
values ('20000000-0000-0000-0000-000000000001', 'sites', 'site-a', '{"id":"site-a"}'),
       ('20000000-0000-0000-0000-000000000002', 'sites', 'site-b', '{"id":"site-b"}');

set constraints all immediate;

select '1..10';

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
begin
  begin
    perform count(*) from public.workspace_records;
    raise exception 'Anonymous read unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.workspace_snapshot('20000000-0000-0000-0000-000000000001');
    raise exception 'Anonymous snapshot unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 1 - Anonymous table and snapshot access is denied';

reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000002"}';

do $$
begin
  if (select count(*) from public.workspace_records) <> 1
      or (select count(*) from public.workspace_memberships) <> 1
      or public.workspace_snapshot('20000000-0000-0000-0000-000000000002') is not null then
    raise exception 'Viewer is not scoped to own workspace and membership';
  end if;
  begin
    insert into public.workspace_records(workspace_id, kind, id, data)
    values ('20000000-0000-0000-0000-000000000001', 'actions', 'viewer-action', '{"id":"viewer-action","siteId":"site-a"}');
    raise exception 'Viewer direct mutation unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.workspace_import('20000000-0000-0000-0000-000000000001', '{}'::jsonb, '[]'::jsonb);
    raise exception 'Viewer import unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 2 - Viewer is scoped to own workspace and cannot mutate directly or import';

set local request.jwt.claims = '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000001"}';

do $$
begin
  if exists (select 1 from public.workspace_records where id = 'site-b')
     or exists (select 1 from public.workspace_history where entity_id = 'site-b')
     or public.workspace_snapshot('20000000-0000-0000-0000-000000000002') is not null then
    raise exception 'Analyst cross-workspace data unexpectedly visible';
  end if;
  begin
    insert into public.workspace_records(workspace_id, kind, id, data)
    values ('20000000-0000-0000-0000-000000000002', 'actions', 'cross', '{"id":"cross","siteId":"site-b"}');
    raise exception 'Analyst cross-workspace write unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.workspace_save('20000000-0000-0000-0000-000000000002', 'actions', '{"id":"cross","siteId":"site-b"}', null);
    raise exception 'Analyst cross-workspace RPC unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 3 - Analyst cannot read or write a separate workspace';

do $$
begin
  begin
    perform public.workspace_save('20000000-0000-0000-0000-000000000001', 'actions', '{"id":"wrong-parent","siteId":"site-b"}', null);
    raise exception 'Cross-workspace site reference unexpectedly permitted';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.workspace_seed_synthetic('20000000-0000-0000-0000-000000000001', '[]');
    raise exception 'Analyst unexpectedly allowed to seed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.workspace_memberships set role = 'admin';
    raise exception 'Analyst unexpectedly allowed to edit membership';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 4 - Foreign keys are workspace scoped and admin operations deny analysts';

select public.workspace_import(
  '20000000-0000-0000-0000-000000000001',
  '{"id":"batch-a","fingerprint":"aa","provenance":{"status":"synthetic"}}',
  '[{"id":"crash-a","sourceId":"crash-a","batchId":"batch-a"},{"id":"crash-b","sourceId":"crash-b","batchId":"batch-a"}]'
);
do $$
begin
  if (select count(*) from public.workspace_records where kind = 'crashes') <> 2
     or not exists (select 1 from public.workspace_records where id = 'batch-a') then
    raise exception 'Successful import did not create both crash rows and the batch';
  end if;
end;
$$;
select 'ok 5 - Reviewed import persists its batch and crashes together';

do $$
begin
  begin
    perform public.workspace_import(
      '20000000-0000-0000-0000-000000000001',
      '{"id":"batch-b","fingerprint":"bb","provenance":{"status":"synthetic"}}',
      '[{"id":"new-crash","sourceId":"new-crash","batchId":"batch-b"},{"id":"crash-a","sourceId":"crash-a","batchId":"batch-b"}]'
    );
    raise exception 'Duplicate import unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  begin
    perform public.workspace_import(
      '20000000-0000-0000-0000-000000000001',
      '{"id":"batch-c","fingerprint":"aa","provenance":{"status":"synthetic"}}',
      '[]'
    );
    raise exception 'Duplicate fingerprint unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  if exists (select 1 from public.workspace_records where id in ('new-crash', 'batch-b', 'batch-c'))
     or exists (select 1 from public.workspace_history where entity_id in ('new-crash', 'batch-b', 'batch-c')) then
    raise exception 'Failed import partially persisted records or audit history';
  end if;
end;
$$;
select 'ok 6 - Duplicate crash and fingerprint leave no partial records or history';

do $$
begin
  perform public.workspace_save('20000000-0000-0000-0000-000000000001', 'actions', '{"id":"action-a","siteId":"site-a","status":"proposed"}', null);
  perform public.workspace_save('20000000-0000-0000-0000-000000000001', 'actions', '{"id":"action-a","siteId":"site-a","status":"approved"}', '{"id":"action-a","siteId":"site-a","status":"proposed"}');

  begin
    perform public.workspace_save('20000000-0000-0000-0000-000000000001', 'actions', '{"id":"action-a","siteId":"site-a","status":"cancelled"}', '{"id":"action-a","siteId":"site-a","status":"proposed"}');
    raise exception 'Stale action save unexpectedly succeeded';
  exception when serialization_failure then null;
  end;
  begin
    update public.workspace_records set data = data || '{"originalDueDate":"2027-01-01"}' where id = 'action-a';
    raise exception 'Original due date was unexpectedly mutable';
  exception when check_violation then null;
  end;
  if (select count(*) from public.workspace_history where entity_id = 'action-a' and changed_by = '10000000-0000-0000-0000-000000000001') <> 2 then
    raise exception 'Authenticated action history is incomplete';
  end if;
end;
$$;
select 'ok 7 - Stale edits and original due date changes fail, database records the two authenticated writes';

do $$
begin
  begin
    insert into public.workspace_history(workspace_id, entity_kind, entity_id, operation)
    values ('20000000-0000-0000-0000-000000000001', 'actions', 'action-a', 'UPDATE');
    raise exception 'Audit forgery unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.workspace_history where entity_id = 'action-a';
    raise exception 'Audit erase unexpectedly permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 8 - Operational users cannot forge or erase audit history';

set local request.jwt.claims = '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000003"}';

do $$
declare
  seed_records constant jsonb := '[{"kind":"actions","data":{"id":"action-a","siteId":"site-a","status":"proposed"}},{"kind":"actions","data":{"id":"action-seed","siteId":"site-a","status":"proposed"}}]';
  prior_history bigint := (select count(*) from public.workspace_history);
  first_inserted integer;
  second_inserted integer;
begin
  first_inserted := public.workspace_seed_synthetic('20000000-0000-0000-0000-000000000001', seed_records);
  second_inserted := public.workspace_seed_synthetic('20000000-0000-0000-0000-000000000001', seed_records);
  if first_inserted <> 1
      or second_inserted <> 0
      or (select count(*) from public.workspace_history) <> prior_history + 1
      or (select data ->> 'status' from public.workspace_records where id = 'action-a') is distinct from 'approved'
      or (select count(*) from public.workspace_records where id in ('batch-a', 'crash-a', 'crash-b')) <> 3 then
    raise exception 'Admin seeding changed an existing action, import, or its audit history';
  end if;
  begin
    perform public.workspace_seed_synthetic('20000000-0000-0000-0000-000000000002', seed_records);
    raise exception 'Admin unexpectedly allowed to seed a separate workspace';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'ok 9 - Admin seeding is workspace scoped and preserves edits, imports and audit history';

set local request.jwt.claims = '{"role":"authenticated","sub":"10000000-0000-0000-0000-000000000002"}';

do $$
declare
  snapshot jsonb := public.workspace_snapshot('20000000-0000-0000-0000-000000000001');
begin
  if not exists (
    select 1 from jsonb_array_elements(snapshot -> 'records') as items(entry)
    where entry ->> 'kind' = 'actions'
      and entry #>> '{data,id}' = 'action-a'
      and entry #>> '{data,status}' = 'approved'
  ) then
    raise exception 'A fresh viewer snapshot did not reload the analyst edit';
  end if;
end;
$$;
select 'ok 10 - A fresh snapshot for another authorized user reloads the persisted edit';

rollback;
