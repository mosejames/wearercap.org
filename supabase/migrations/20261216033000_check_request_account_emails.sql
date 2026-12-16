-- Check requests: manager-added sign-in emails.
--
-- A board member's access follows the verified cellphone on their auth user
-- (cr_private.email() prefers the phone). Adding an email to that same auth
-- user gives them a second way in to the same account, with the same role.
-- It does not add a cr_staff row and does not create a second account.
--
-- The write itself happens in the check-request-accounts edge function with
-- the service role, because only the auth admin API can attach an email to
-- another person's user. These objects give that function what it needs and
-- keep a permanent record. Nothing here is callable from the browser.

create table public.cr_account_changes (
 id bigint generated always as identity primary key,
 created_at timestamptz not null default now(),
 action text not null check(action in ('email_added','unused_account_removed')),
 actor_id uuid not null,
 actor_contact text not null,
 actor_name text not null,
 target_user_id uuid not null,
 target_contact text,
 target_name text,
 email text not null check(email=lower(email)),
 notice text not null default 'none' check(notice in ('none','sent','failed')),
 detail jsonb not null default '{}'
);
alter table public.cr_account_changes enable row level security;
revoke all on public.cr_account_changes from public, anon, authenticated;
comment on table public.cr_account_changes is
 'Audit trail for sign-in emails a manager added to check-request accounts. Service role only; no client policies by design.';

-- One row per Board access entry, with the auth account behind it.
create function public.cr_admin_accounts()
returns table(contact text, name text, role text, user_id uuid, sign_in_email text, email_verified boolean, pending_email text, last_sign_in_at timestamptz)
language sql stable security definer set search_path to '' as $$
 select s.email, s.name, s.role, u.id, lower(nullif(u.email,'')),
  u.email_confirmed_at is not null and nullif(u.email,'') is not null,
  lower(nullif(u.email_change,'')), u.last_sign_in_at
 from public.cr_staff s
 left join auth.users u on
  (s.email like '+%' and u.phone_confirmed_at is not null and '+'||ltrim(u.phone,'+')=s.email)
  or (s.email not like '+%' and u.email_confirmed_at is not null and lower(u.email)=s.email)
 order by s.name, s.email;
$$;

-- Who, if anyone, already holds an email address, and whether that account
-- has ever been used. data_rows counts rows in app tables and stored files
-- that point at the account, so an account with history is never treated
-- as unused.
create function public.cr_admin_email_holder(p_email text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare u auth.users; c record; n bigint; total bigint:=0; wanted text:=lower(trim(p_email));
begin
 select * into u from auth.users
  where lower(email)=wanted or lower(email_change)=wanted
  order by (lower(email)=wanted) desc, created_at limit 1;
 if not found then return null; end if;
 for c in
  select col.table_schema, col.table_name, col.column_name
  from information_schema.columns col
  join information_schema.tables t on t.table_schema=col.table_schema and t.table_name=col.table_name
  where t.table_type='BASE TABLE' and col.data_type='uuid'
   and (col.table_schema in ('public','cr_private') or (col.table_schema='storage' and col.table_name='objects'))
 loop
  execute format('select count(*) from %I.%I where %I=$1', c.table_schema, c.table_name, c.column_name) into n using u.id;
  total:=total+n;
 end loop;
 return jsonb_build_object(
  'user_id', u.id,
  'holds_as', case when lower(u.email)=wanted then 'email' else 'pending_change' end,
  'verified', u.email_confirmed_at is not null,
  'has_signed_in', u.last_sign_in_at is not null,
  'has_phone', nullif(u.phone,'') is not null,
  'created_at', u.created_at,
  'data_rows', total,
  'unused', lower(u.email)=wanted and u.email_confirmed_at is null and u.last_sign_in_at is null
   and nullif(u.phone,'') is null and total=0
   and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email')
 );
end $$;

revoke all on function public.cr_admin_accounts() from public, anon, authenticated;
revoke all on function public.cr_admin_email_holder(text) from public, anon, authenticated;
grant execute on function public.cr_admin_accounts() to service_role;
grant execute on function public.cr_admin_email_holder(text) to service_role;
