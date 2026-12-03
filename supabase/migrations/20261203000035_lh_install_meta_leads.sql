-- The installation standard asks for Meta only from clients that get leads
-- from Meta ads: a client advertising only on Google (J.A) is not out of the
-- standard for having no pixel. The overview now counts those leads.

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
      'team_devices', (select count(*) from public.lh_push_subscriptions s where s.workspace_id = w.id),
      -- Leads of Meta ads (landing page or Meta form) in 30 days: Meta is part of the standard only for them.
      'meta_leads_30d', (
        select count(*) from public.lh_leads l
        where l.workspace_id = w.id and l.created_at > now() - interval '30 days'
          and (l.channel = 'meta_ads' or l.source = 'meta_form')
      )
    ) order by w.name)
    from public.lh_workspaces w
    left join public.lh_meta_configs c on c.workspace_id = w.id
    where lh_private.admin_sees_workspace(v_admin, w.id)
  ), '[]'::jsonb);
end;
$$;

do $$
begin
  execute 'revoke all on function public.lh_admin_install_overview(text) from public';
  execute 'grant execute on function public.lh_admin_install_overview(text) to anon, authenticated, service_role';
end
$$;
