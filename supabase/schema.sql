-- Debate Rover shared sessions. Run once: Supabase → SQL Editor → New query → paste → Run.
create table if not exists public.debate_sessions (
  code     text primary key,
  cfg      jsonb       not null,
  seq      jsonb       not null,
  idx      integer     not null default 0,
  events   jsonb       not null default '[]'::jsonb,
  claimed  text[]      not null default '{}',
  touched  timestamptz not null default now()
);
create index if not exists debate_sessions_touched_idx on public.debate_sessions (touched);

-- Lock the table. No policies on purpose: nobody using the public anon key can read or write.
-- Your server uses the service_role key, which bypasses this.
alter table public.debate_sessions enable row level security;

-- Join a session. Row lock prevents two devices claiming the same side.
create or replace function public.join_debate(p_code text, p_role text)
returns jsonb language plpgsql set search_path = public as $$
declare s public.debate_sessions;
begin
  select * into s from public.debate_sessions where code = upper(p_code) for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if p_role not in ('FOR', 'AGAINST') then return jsonb_build_object('error', 'bad_role'); end if;
  if p_role = any(s.claimed) then return jsonb_build_object('error', 'role_taken'); end if;
  update public.debate_sessions
     set claimed = array_append(claimed, p_role), touched = now()
   where code = s.code;
  return jsonb_build_object('ok', true);
end $$;

-- Post a turn. Row lock makes turn order atomic: only the debater whose turn it is can post.
create or replace function public.post_turn(p_code text, p_role text, p_text text, p_skipped boolean)
returns jsonb language plpgsql set search_path = public as $$
declare s public.debate_sessions; cur jsonb; ev jsonb;
begin
  select * into s from public.debate_sessions where code = upper(p_code) for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if s.idx >= jsonb_array_length(s.seq) then return jsonb_build_object('error', 'finished'); end if;
  cur := s.seq -> s.idx;
  if cur ->> 'role' <> p_role then return jsonb_build_object('error', 'not_your_turn'); end if;
  ev := jsonb_build_object(
    'n', jsonb_array_length(s.events),
    'role', p_role,
    'phase', cur ->> 'phase',
    'text', left(coalesce(p_text, ''), 4000),
    'skipped', coalesce(p_skipped, false));
  update public.debate_sessions
     set events = s.events || jsonb_build_array(ev), idx = s.idx + 1, touched = now()
   where code = s.code;
  return jsonb_build_object('event', ev);
end $$;

-- Only the server (service_role) may call these.
revoke execute on function public.join_debate(text, text) from public, anon, authenticated;
revoke execute on function public.post_turn(text, text, text, boolean) from public, anon, authenticated;
grant usage on schema public to service_role;
grant all on table public.debate_sessions to service_role;
grant execute on function public.join_debate(text, text) to service_role;
grant execute on function public.post_turn(text, text, text, boolean) to service_role;