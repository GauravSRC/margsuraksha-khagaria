begin;

create schema if not exists margsuraksha_private;
revoke all on schema margsuraksha_private from public;
grant usage on schema margsuraksha_private to authenticated;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  provenance jsonb not null check (
    jsonb_typeof(provenance) = 'object'
    and provenance ? 'status'
    and provenance ->> 'status' = 'synthetic'
  ),
  created_at timestamptz not null default now()
);

create table public.workspace_memberships (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'analyst', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index workspace_memberships_user_idx on public.workspace_memberships(user_id, workspace_id);

create table public.workspace_records (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('sites', 'batches', 'crashes', 'episodes', 'audits', 'surveys', 'actions')),
  id text not null check (length(id) between 1 and 200),
  data jsonb not null check (
    jsonb_typeof(data) = 'object'
    and data ? 'id'
    and jsonb_typeof(data -> 'id') = 'string'
    and data ->> 'id' = id
    and octet_length(data::text) <= 24000000
    and (kind <> 'crashes' or data ->> 'sourceId' is not distinct from id)
    and (kind not in ('batches', 'surveys') or data -> 'provenance' ->> 'status' is not distinct from 'synthetic')
    and (kind <> 'batches' or nullif(data ->> 'fingerprint', '') is not null)
  ),
  parent_kind text generated always as (
    case when kind = 'episodes' then 'crashes'
         when kind = 'crashes' then 'batches'
         when kind in ('audits', 'actions', 'surveys') then 'sites'
    end
  ) stored,
  parent_id text generated always as (
    case when kind = 'episodes' then nullif(data ->> 'crashId', '')
         when kind = 'crashes' then nullif(data ->> 'batchId', '')
         when kind in ('audits', 'actions', 'surveys') then nullif(data ->> 'siteId', '')
    end
  ) stored,
  primary key (workspace_id, kind, id),
  foreign key (workspace_id, parent_kind, parent_id)
    references public.workspace_records(workspace_id, kind, id)
    deferrable initially deferred,
  check (parent_kind is null or parent_id is not null)
);

create index workspace_records_parent_idx on public.workspace_records(workspace_id, parent_kind, parent_id);
create unique index workspace_records_batch_fingerprint_idx
on public.workspace_records(workspace_id, (data ->> 'fingerprint')) where kind = 'batches';

create table public.workspace_history (
  history_id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entity_kind text not null,
  entity_id text not null,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid references auth.users(id) on delete set null,
  prior_state jsonb,
  next_state jsonb
);

create index workspace_history_workspace_idx on public.workspace_history(workspace_id, changed_at desc);

alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;
alter table public.workspace_records enable row level security;
alter table public.workspace_history enable row level security;

create function margsuraksha_private.has_role(target_workspace uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_memberships
    where workspace_id = target_workspace
      and user_id = (select auth.uid())
      and role = any(allowed_roles)
  );
$$;

revoke all on function margsuraksha_private.has_role(uuid, text[]) from public, anon, authenticated;
grant execute on function margsuraksha_private.has_role(uuid, text[]) to authenticated;

create function margsuraksha_private.log_record_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_history (
    workspace_id, entity_kind, entity_id, operation, changed_by, prior_state, next_state
  ) values (
    coalesce(new.workspace_id, old.workspace_id),
    coalesce(new.kind, old.kind),
    coalesce(new.id, old.id),
    tg_op,
    auth.uid(),
    case when tg_op <> 'INSERT' then old.data end,
    case when tg_op <> 'DELETE' then new.data end
  );
  return null;
end;
$$;

revoke all on function margsuraksha_private.log_record_change() from public, anon, authenticated;
create trigger record_history after insert or update on public.workspace_records
for each row execute function margsuraksha_private.log_record_change();

create function margsuraksha_private.keep_action_history()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.kind = 'actions' then
    if new.data -> 'originalDueDate' is distinct from old.data -> 'originalDueDate' then
      raise exception 'The original action due date is immutable' using errcode = '23514';
    end if;
    if jsonb_typeof(old.data -> 'history') = 'array' and (
      jsonb_typeof(new.data -> 'history') is distinct from 'array'
      or exists (
        select 1
        from jsonb_array_elements(old.data -> 'history') with ordinality as events(event, position)
        where new.data -> 'history' -> (position::integer - 1) is distinct from event
      )
    ) then
      raise exception 'Existing action history entries are immutable' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function margsuraksha_private.keep_action_history() from public, anon, authenticated;
create trigger action_history_is_append_only before update on public.workspace_records
for each row execute function margsuraksha_private.keep_action_history();

create policy workspace_members_read on public.workspaces
for select to authenticated
using (margsuraksha_private.has_role(id, array['admin', 'analyst', 'viewer']));
create policy workspace_membership_read on public.workspace_memberships
for select to authenticated
using (user_id = (select auth.uid()));
create policy workspace_records_read on public.workspace_records
for select to authenticated
using (margsuraksha_private.has_role(workspace_id, array['admin', 'analyst', 'viewer']));
create policy workspace_records_insert on public.workspace_records
for insert to authenticated
with check (
  margsuraksha_private.has_role(workspace_id, array['admin'])
  or (kind in ('batches', 'crashes', 'audits', 'surveys', 'actions')
      and margsuraksha_private.has_role(workspace_id, array['analyst']))
);
create policy workspace_records_update on public.workspace_records
for update to authenticated
using (kind in ('audits', 'surveys', 'actions') and margsuraksha_private.has_role(workspace_id, array['admin', 'analyst']))
with check (kind in ('audits', 'surveys', 'actions') and margsuraksha_private.has_role(workspace_id, array['admin', 'analyst']));
create policy workspace_history_read on public.workspace_history
for select to authenticated
using (margsuraksha_private.has_role(workspace_id, array['admin', 'analyst', 'viewer']));

revoke all on public.workspaces, public.workspace_memberships, public.workspace_records, public.workspace_history
from public, anon, authenticated;
grant select on public.workspaces, public.workspace_memberships, public.workspace_records, public.workspace_history to authenticated;
grant insert(workspace_id, kind, id, data), update(data) on public.workspace_records to authenticated;

-- A single snapshot keeps all collections at one PostgreSQL statement boundary.
create function public.workspace_snapshot(p_workspace uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'provenance', w.provenance,
    'records', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'data', r.data) order by r.kind, r.id)
      from public.workspace_records r
      where r.workspace_id = w.id
    ), '[]'::jsonb)
  )
  from public.workspaces w
  where w.id = p_workspace;
$$;

-- Save closes the stale-client race without granting updates to workspace ownership or keys.
create function public.workspace_save(p_workspace uuid, p_kind text, p_data jsonb, p_before jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  target_id text := p_data ->> 'id';
begin
  if not coalesce(margsuraksha_private.has_role(p_workspace, array['admin', 'analyst']), false) then
    raise exception 'Only workspace analysts and administrators can edit records' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('actions', 'audits', 'surveys') then
    raise exception 'Unsupported editable record kind' using errcode = '22023';
  end if;
  if p_before is null then
    insert into public.workspace_records(workspace_id, kind, id, data)
    values (p_workspace, p_kind, target_id, p_data);
  else
    update public.workspace_records
    set data = p_data
    where workspace_id = p_workspace and kind = p_kind and id = target_id and data = p_before;
    if not found then
      raise exception 'The workspace record changed. Refresh before editing again.' using errcode = '40001';
    end if;
  end if;
end;
$$;

revoke all on function public.workspace_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.workspace_save(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.workspace_snapshot(uuid) to authenticated;
grant execute on function public.workspace_save(uuid, text, jsonb, jsonb) to authenticated;

-- One transaction for a reviewed import. A stale duplicate rolls back the batch and its history.
create function public.workspace_import(p_workspace uuid, p_batch jsonb, p_crashes jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not coalesce(margsuraksha_private.has_role(p_workspace, array['admin', 'analyst']), false) then
    raise exception 'Only workspace analysts and administrators can import crashes' using errcode = '42501';
  end if;
  if jsonb_typeof(p_batch) is distinct from 'object' or jsonb_typeof(p_crashes) is distinct from 'array' then
    raise exception 'Invalid import payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_crashes) > 10000 then
    raise exception 'Import exceeds 10,000 crashes' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_crashes) as entries(crash)
    where crash ->> 'batchId' is distinct from p_batch ->> 'id'
  ) then
    raise exception 'A crash refers to a different import batch' using errcode = '22023';
  end if;
  insert into public.workspace_records(workspace_id, kind, id, data)
  values (p_workspace, 'batches', p_batch ->> 'id', p_batch);

  insert into public.workspace_records(workspace_id, kind, id, data)
  select p_workspace, 'crashes', crash ->> 'id', crash
  from jsonb_array_elements(p_crashes) as entries(crash);
end;
$$;

-- Explicit admin action. Existing operational records and history are preserved.
create function public.workspace_seed_synthetic(p_workspace uuid, p_records jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  inserted integer;
begin
  if not coalesce(margsuraksha_private.has_role(p_workspace, array['admin']), false) then
    raise exception 'Only workspace administrators can seed the showcase' using errcode = '42501';
  end if;
  if jsonb_typeof(p_records) is distinct from 'array' then
    raise exception 'Invalid seed payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) > 10000 then
    raise exception 'Seed exceeds 10,000 records' using errcode = '22023';
  end if;
  insert into public.workspace_records(workspace_id, kind, id, data)
  select p_workspace, entry ->> 'kind', entry -> 'data' ->> 'id', entry -> 'data'
  from jsonb_array_elements(p_records) as entries(entry)
  on conflict (workspace_id, kind, id) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

revoke all on function public.workspace_import(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.workspace_seed_synthetic(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.workspace_import(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.workspace_seed_synthetic(uuid, jsonb) to authenticated;

commit;
