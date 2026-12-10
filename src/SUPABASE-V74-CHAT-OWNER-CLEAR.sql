-- BAVARSKI V74: owner-only full chat clear. Additive migration.
-- The RPC returns storage paths before deleting message rows; attachment rows
-- cascade with chat_messages. The client then removes those objects through
-- Supabase Storage using the owner-only DELETE policy below.

create or replace function public.chat_admin_clear_messages()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_paths jsonb;
  v_deleted integer;
begin
  if not private.chat_is_owner() then
    raise exception 'Owner permission required';
  end if;

  select coalesce(jsonb_agg(a.storage_path), '[]'::jsonb)
    into v_paths
    from public.chat_attachments a;

  delete from public.chat_messages;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('deleted_messages', v_deleted, 'storage_paths', v_paths);
end
$function$;

revoke all on function public.chat_admin_clear_messages() from public, anon, authenticated;
grant execute on function public.chat_admin_clear_messages() to authenticated;

drop policy if exists chat_storage_delete_all_for_owner on storage.objects;
create policy chat_storage_delete_all_for_owner
on storage.objects
for delete
to authenticated
using (bucket_id = 'bavarski-chat' and private.chat_is_owner());

notify pgrst, 'reload schema';
