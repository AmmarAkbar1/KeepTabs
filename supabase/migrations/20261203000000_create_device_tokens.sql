-- Migration: Create device_tokens table and RPC helpers for push notification registration

create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android' check (platform in ('android')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists device_tokens_user_id_idx
  on public.device_tokens (user_id);

alter table public.device_tokens enable row level security;

drop policy if exists "Users can view their own device tokens" on public.device_tokens;
create policy "Users can view their own device tokens"
  on public.device_tokens
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own device tokens" on public.device_tokens;
create policy "Users can delete their own device tokens"
  on public.device_tokens
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Upsert a device push token for the currently authenticated user.
-- Reassigns token ownership if another account was previously signed in on the same device.
create or replace function public.upsert_device_token(
  p_token text,
  p_platform text default 'android'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_token text := nullif(trim(p_token), '');
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if v_token is null then
    raise exception 'Device token must not be empty';
  end if;

  if p_platform is null or p_platform not in ('android') then
    raise exception 'Unsupported device platform: %', coalesce(p_platform, 'null');
  end if;

  insert into public.device_tokens (user_id, token, platform)
  values (v_user_id, v_token, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = now();
end;
$$;

revoke all on function public.upsert_device_token(text, text) from public;
grant execute on function public.upsert_device_token(text, text) to authenticated;

-- Remove a device push token owned by the currently authenticated user.
create or replace function public.delete_device_token(
  p_token text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_token text := nullif(trim(p_token), '');
begin
  if v_user_id is null or v_token is null then
    return;
  end if;

  delete from public.device_tokens
  where token = v_token
    and user_id = v_user_id;
end;
$$;

revoke all on function public.delete_device_token(text) from public;
grant execute on function public.delete_device_token(text) to authenticated;
