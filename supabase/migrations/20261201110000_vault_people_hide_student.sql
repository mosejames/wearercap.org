-- Hide each parent's student field from everyone but that parent and vault staff.
--
-- vault_people is read straight from the browser with the public key, so before
-- this change anyone could list every parent and student name in the vault.
-- The only screen that shows `student` is the signed-in parent's own profile
-- (src/vault/data.js fetchProfile), so masking other rows changes nothing a
-- family sees. Columns and types stay the same, so the functions that return
-- public.vault_people keep working.

create or replace view public.vault_people as
 select
   p.owner,
   p.display_name,
   p.house,
   case
     when p.owner = vault_private.active_owner() or vault_private.staff_can('admin')
       then p.student
     else null
   end as student,
   p.created_at,
   p.rca_house
 from public.vault_profiles p;
