-- A late retry can no longer replace a newer set (N-0085). Replaces the function of
-- 20261224153802_complete_training_set.sql; signature, errors and return value are unchanged.
--
-- A set logged after a skip was overwritten with 0 x 0 when the earlier skip request was retried,
-- because a skip has no log row to recognise it by. The stored completion time now decides: a
-- request completed before the stored set returns the stored work unchanged and writes nothing.
-- Equal times are the same request and keep the existing replay rule. Edits keep the original
-- completion time and use their own path, so they are unaffected.
--
-- Error codes the client tells apart:
--   TS404  no such item in a session of the signed-in user
--   TS409  the exercise of this item changed; the set belongs to the earlier exercise
create or replace function public.complete_training_set(
  p_log_id text,
  p_session_item_id text,
  p_exercise_id text,
  p_set_index integer,
  p_weight numeric,
  p_reps integer,
  p_rpe numeric default null,
  p_completed_at timestamptz default now()
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_item public.training_session_items%rowtype;
  v_log public.training_set_logs%rowtype;
  v_existing jsonb;
  v_set jsonb;
  v_performed jsonb;
  v_replay boolean := false;
begin
  if p_set_index is null or p_set_index < 1 or p_reps is null or p_reps < 0 or p_weight is null or p_weight < 0 then
    raise exception 'Invalid set' using errcode = '22023';
  end if;

  perform 1
  from public.training_session_items i
  join public.training_sessions s on s.id = i.session_id
  where i.id = p_session_item_id and s.user_id = auth.uid();
  if not found then
    raise exception 'Session item not found or access denied' using errcode = 'TS404';
  end if;

  -- Two sets of one exercise saved at the same time must not overwrite each other.
  select * into v_item from public.training_session_items where id = p_session_item_id for update;
  if not found then
    raise exception 'Session item not found or access denied' using errcode = 'TS404';
  end if;

  if (p_exercise_id is not null and v_item.exercise_id is distinct from p_exercise_id)
     or (p_exercise_id is null and coalesce(v_item.planned #>> '{decisionTrace,replacedFrom}', '') <> '') then
    raise exception 'Exercise identity changed; completed work must retain its original exercise.'
      using errcode = 'TS409';
  end if;

  v_existing := case when jsonb_typeof(v_item.performed -> 'sets') = 'array'
    then v_item.performed -> 'sets' else '[]'::jsonb end;

  -- A newer set is already stored: this request is late and changes nothing.
  if exists (
    select 1 from jsonb_array_elements(v_existing) e
    where (e ->> 'setIndex')::integer = p_set_index
      and nullif(e ->> 'completedAt', '')::timestamptz > date_trunc('milliseconds', p_completed_at)
  ) then
    select * into v_log from public.training_set_logs where id = p_log_id;
    return jsonb_build_object('log', case when v_log.id is null then null else to_jsonb(v_log) end, 'performed', v_item.performed);
  end if;

  -- A skipped set has no log row: the table only accepts reps above zero.
  if p_reps > 0 then
    insert into public.training_set_logs (id, session_item_id, exercise_id, set_index, weight, reps, rpe, completed_at)
    values (p_log_id, p_session_item_id, coalesce(p_exercise_id, v_item.exercise_id), p_set_index, p_weight, p_reps,
            case when p_rpe between 1 and 10 then round(p_rpe)::integer end, p_completed_at)
    on conflict (id) do nothing
    returning * into v_log;
    if v_log.id is null then
      v_replay := true;
      select * into v_log from public.training_set_logs where id = p_log_id;
    end if;
  end if;

  -- A repeated request changes nothing, so a set edited since the first one keeps the edit.
  if v_replay and exists (
    select 1 from jsonb_array_elements(v_existing) e where (e ->> 'setIndex')::integer = p_set_index
  ) then
    return jsonb_build_object('log', to_jsonb(v_log), 'performed', v_item.performed);
  end if;

  v_set := jsonb_strip_nulls(jsonb_build_object(
    'setIndex', p_set_index,
    'weight', p_weight,
    'reps', p_reps,
    'rpe', p_rpe,
    'completedAt', to_char(p_completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ));

  select jsonb_build_object('sets', jsonb_agg(merged.value order by (merged.value ->> 'setIndex')::integer))
  into v_performed
  from (
    select e as value from jsonb_array_elements(v_existing) e where (e ->> 'setIndex')::integer is distinct from p_set_index
    union all
    select v_set
  ) merged;

  update public.training_session_items set performed = v_performed where id = p_session_item_id;

  return jsonb_build_object('log', case when v_log.id is null then null else to_jsonb(v_log) end, 'performed', v_performed);
end;
$$;

revoke all on function public.complete_training_set(text, text, text, integer, numeric, integer, numeric, timestamptz) from public, anon;
grant execute on function public.complete_training_set(text, text, text, integer, numeric, integer, numeric, timestamptz) to authenticated;
