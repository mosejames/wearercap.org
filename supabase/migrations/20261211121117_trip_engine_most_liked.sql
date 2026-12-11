-- Adds a read-only 'top' action to the trip engine: the six visible photos of a
-- published trip that the most people reacted to. Ranks by distinct reacting
-- browsers across the positive reactions only, so one browser tapping several
-- emoji counts once. "That's my child" (kind 'mine') is left out on purpose:
-- it points to a child rather than a favorite and rewards the biggest family.
-- Patched into the live dispatch the same way as the emoji-reactions migration,
-- because later migrations already rewrote dispatch in place.
do $migration$
declare
  definition text := pg_get_functiondef('trip_engine_private.dispatch(text,jsonb)'::regprocedure);
  anchor constant text := ' if p_action=''get'' then';
  addition constant text := $add$ if p_action='top' then
  select coalesce(jsonb_agg(trip_engine_private.photo_json(ph)||jsonb_build_object('likes',ranked.n) order by ranked.n desc,ph.created_at desc,ph.id desc),'[]'::jsonb)
   into v_list
   from (select r.photo_id,count(distinct r.actor)::integer as n
          from trip_engine_private.reactions r join trip_engine_private.photos m on m.id=r.photo_id
         where m.trip_id=t.id and m.state='visible' and r.kind in ('love','celebrate','thanks','amazing','bravo')
         group by r.photo_id
         order by n desc,max(m.created_at) desc,r.photo_id desc
         limit 6) ranked
   join trip_engine_private.photos ph on ph.id=ranked.photo_id;
  return jsonb_build_object('photos',v_list);
 end if;
$add$;
begin
  if position('if p_action=''top''' in definition) > 0 then
    raise notice 'Trip Most Liked already installed';
    return;
  end if;
  if (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'Trip dispatch has changed; review before adding Most Liked';
  end if;
  execute replace(definition, anchor, addition || anchor);
end
$migration$;
