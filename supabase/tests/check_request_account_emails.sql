-- Rollback-only. Creates throwaway auth users and staff rows, changes nothing.
begin;
do $$
declare member uuid:=gen_random_uuid(); stub uuid:=gen_random_uuid(); used uuid:=gen_random_uuid(); h jsonb; a record;
begin
 insert into auth.users(id,phone,phone_confirmed_at,last_sign_in_at) values(member,'15005550141',now(),now());
 insert into auth.users(id,email) values(stub,'stub@example.test');
 insert into auth.users(id,email,email_confirmed_at,last_sign_in_at) values(used,'used@example.test',now(),now());
 insert into public.cr_staff(email,name,role) values('+15005550141','Test Member','board');

 select * into a from public.cr_admin_accounts() where contact='+15005550141';
 if a.user_id<>member or a.sign_in_email is not null or a.email_verified then raise exception 'TEST phone entry not resolved'; end if;

 h:=public.cr_admin_email_holder('STUB@example.test ');
 if (h->>'user_id')::uuid<>stub or not (h->>'unused')::boolean then raise exception 'TEST unused stub not recognised: %',h; end if;
 h:=public.cr_admin_email_holder('used@example.test');
 if (h->>'unused')::boolean then raise exception 'TEST used account marked unused'; end if;
 if public.cr_admin_email_holder('nobody@example.test') is not null then raise exception 'TEST free address reported as held'; end if;

 -- An account with app history is never unused, even if it never signed in.
 insert into public.cr_notification_preferences(user_id,channel) values(stub,'email');
 h:=public.cr_admin_email_holder('stub@example.test');
 if (h->>'unused')::boolean or (h->>'data_rows')::int<1 then raise exception 'TEST account with data marked unused'; end if;

 -- Browser roles cannot call the helpers or read the audit trail.
 set local role authenticated;
 begin perform public.cr_admin_accounts(); raise exception 'TEST client listed accounts';
 exception when insufficient_privilege then null; end;
 begin perform public.cr_admin_email_holder('stub@example.test'); raise exception 'TEST client probed an email';
 exception when insufficient_privilege then null; end;
 begin perform 1 from public.cr_account_changes; raise exception 'TEST client read audit trail';
 exception when insufficient_privilege then null; end;
 reset role;
end $$;
rollback;
