-- Undo migration 14. Links that were not used stop working. Members, their data and the action log stay.
-- Publish the earlier version of the site first.
drop function public.admin_invite(text), public.admin_reset_link(uuid), public.admin_invitations(), public.admin_cancel_invite(uuid),
  public.access_look(text), public.access_claim(text, text), public.access_release(uuid), public.access_finish(uuid, uuid);
drop schema access cascade;
