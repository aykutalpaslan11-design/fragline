-- FRAGLINE trade up contracts (run once in Supabase -> SQL Editor; safe to run again).
-- 10 skins of one rarity -> 1 skin of the next rarity from the collection of a random input.
-- 5 Legendary (red) skins -> 1 knife. Wear = average input wear mapped onto the new item's range.
create or replace function public.trade_up(p_items uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int; cnt int; rmin text; rmax text; allskin boolean; target text; need int;
  coll text; out_def text; avgn real; fmin real; fmax real; nowear boolean; new_row inventory%rowtype;
begin
  if me is null then raise exception 'Not signed in'; end if;
  n := coalesce(array_length(p_items, 1), 0);
  if (select count(distinct x) from unnest(p_items) x) <> n then raise exception 'The same item was added twice'; end if;
  select count(*), min(d.rarity), max(d.rarity), bool_and(d.kind = 'skin') into cnt, rmin, rmax, allskin
    from inventory i join item_defs d on d.id = i.def_id where i.id = any(p_items) and i.owner = me;
  if cnt <> n or n = 0 then raise exception 'You do not own all of those items'; end if;
  if not allskin then raise exception 'Only weapon skins can be traded up'; end if;
  if rmin <> rmax then raise exception 'All skins must be the same rarity'; end if;
  target := case rmin when 'blue' then 'purple' when 'purple' then 'pink' when 'pink' then 'red' when 'red' then 'gold' end;
  if target is null then raise exception 'That rarity cannot be traded up'; end if;
  need := case when target = 'gold' then 5 else 10 end;
  if n <> need then raise exception 'A trade up needs exactly % skins of that rarity', need; end if;
  select avg(case when d.float_max > d.float_min and i.float_value is not null then (i.float_value - d.float_min) / (d.float_max - d.float_min) else 0 end)
    into avgn from inventory i join item_defs d on d.id = i.def_id where i.id = any(p_items);
  if target = 'gold' then
    select id into out_def from item_defs where kind = 'knife' and weight > 0 order by -ln(random()) / weight limit 1;
  else
    select ci.case_id into coll from unnest(p_items) x join inventory i on i.id = x join case_items ci on ci.item_id = i.def_id
      where ci.case_id in ('genesis', 'viper', 'prism') and exists (select 1 from case_items c2 where c2.case_id = ci.case_id and c2.rarity = target)
      order by random() limit 1;
    if coll is null then raise exception 'None of these collections has a higher rarity'; end if;
    select item_id into out_def from case_items where case_id = coll and rarity = target order by random() limit 1;
  end if;
  select float_min, float_max, no_wear into fmin, fmax, nowear from item_defs where id = out_def;
  update profiles set loadout = coalesce((select jsonb_object_agg(key, value) from jsonb_each(loadout)
    where not ((value #>> '{}') = any (select x::text from unnest(p_items) x))), '{}'::jsonb) where id = me;
  delete from inventory where id = any(p_items) and owner = me;
  insert into inventory(owner, def_id, float_value, seed)
    values (me, out_def, case when nowear then null else round((fmin + coalesce(avgn, 0) * (fmax - fmin))::numeric, 6)::real end, floor(random() * 1000)::int)
    returning * into new_row;
  return to_jsonb(new_row);
end $$;
revoke all on function public.trade_up(uuid[]) from public, anon;
grant execute on function public.trade_up(uuid[]) to authenticated;
