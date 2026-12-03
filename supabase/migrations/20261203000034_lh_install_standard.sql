-- One installation standard for every client, checked by the system itself.
--
-- Each landing page reports, with its anonymous visit, how the script was
-- installed: the consent mode (data-consent) and the address the script was
-- loaded from. The panel compares every client with the same standard
-- (current script address, consent, Meta set up, pixel on the page matching
-- the one registered, page receiving visits, no unused duplicate page) and
-- shows what is missing. Nothing about the visitor is kept here.

alter table public.lh_pages add column setup jsonb, add column setup_at timestamptz;

/** Server only: how the page's script is installed (updated at most once an hour unless it changes). */
create or replace function public.lh_server_note_page_setup(p_secret text, p_key text, p_setup jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_consent text := p_setup ->> 'consent';
  v_host text := lower(left(coalesce(p_setup ->> 'script_host', ''), 253));
  v_setup jsonb;
begin
  perform lh_private.check_server(p_secret);
  if v_consent is null or v_consent not in ('banner', 'required', 'none') then
    v_consent := null;
  end if;
  if v_host !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$' then
    v_host := null;
  end if;
  v_setup := jsonb_strip_nulls(jsonb_build_object('consent', v_consent, 'script_host', v_host));
  update public.lh_pages p
  set setup = v_setup, setup_at = now()
  where p.public_key = p_key
    and (p.setup is distinct from v_setup or p.setup_at is null or p.setup_at < now() - interval '1 hour');
end;
$$;

/** Everything the standard checks, for every client this admin sees. */
create or replace function public.lh_admin_install_overview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := lh_private.admin_for(p_token);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id,
      'name', w.name,
      'meta', jsonb_build_object(
        'configured', c.pixel_id is not null and c.access_token is not null,
        'enabled', coalesce(c.enabled, false),
        'test', coalesce(c.test_event_code, '') <> '',
        'pixel_id', c.pixel_id
      ),
      'pixels_seen', coalesce((
        select jsonb_agg(distinct e.data -> 'data' ->> 'pixel_id')
        from public.lh_events e
        where e.workspace_id = w.id and e.type = 'lp_event'
          and e.created_at > now() - interval '30 days'
          and e.data -> 'data' ->> 'pixel_id' ~ '^[0-9]{5,30}$'
      ), '[]'::jsonb),
      'pages', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', p.name, 'domains', p.domains, 'setup', p.setup, 'setup_at', p.setup_at,
          'visits_30d', (select coalesce(sum(v.visitors), 0) from public.lh_visit_stats v where v.page_id = p.id and v.day > current_date - 30),
          'last_visit_day', (select max(v.day) from public.lh_visit_stats v where v.page_id = p.id)
        ) order by p.created_at)
        from public.lh_pages p where p.workspace_id = w.id
      ), '[]'::jsonb),
      'team_devices', (select count(*) from public.lh_push_subscriptions s where s.workspace_id = w.id)
    ) order by w.name)
    from public.lh_workspaces w
    left join public.lh_meta_configs c on c.workspace_id = w.id
    where lh_private.admin_sees_workspace(v_admin, w.id)
  ), '[]'::jsonb);
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'lh_server_note_page_setup(text, text, jsonb)',
    'lh_admin_install_overview(text)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end
$$;
