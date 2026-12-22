-- Run once in the Supabase SQL Editor, in the project dedicated to this worker.
begin;

create table public.sstr_fee_orders (
  id bigint generated always as identity primary key,
  creator text not null,
  created_at timestamptz not null default now(),
  stage text not null check (stage in
    ('claiming','ready','sending','funded','claim_failed','transfer_failed','claim_review','transfer_review')),
  sol_usd numeric not null check (sol_usd > 0),
  observed_lamports bigint not null check (observed_lamports > 0),
  claim_signature text unique not null,
  claimed_lamports bigint check (claimed_lamports > 0),
  destination text unique,
  -- Raw Solana keypair bytes. Never grant browser roles access to this table.
  private_key smallint[],
  transfer_signature text unique,
  signed_transaction text,
  last_valid_height bigint not null,
  funded_at timestamptz,
  check (private_key is null or
    (cardinality(private_key) = 64 and array_position(private_key, null) is null
     and 0 <= all(private_key) and 255 >= all(private_key))),
  check ((destination is null) = (private_key is null)),
  check (stage in ('claiming','claim_failed','claim_review') or
         (destination is not null and claimed_lamports is not null)),
  check (stage not in ('sending','funded','transfer_review','transfer_failed') or transfer_signature is not null),
  check (stage not in ('claiming','sending') or signed_transaction is not null),
  check ((stage = 'funded') = (funded_at is not null))
);
create unique index sstr_one_open_claim on public.sstr_fee_orders (creator)
  where stage not in ('funded','claim_failed');

-- Separate, minimal public history. No key, raw transaction or signer access.
create table public.sstr_fee_feed (
  id bigint primary key,
  stage text not null,
  claimed_lamports bigint,
  transfer_signature text
);
alter table public.sstr_fee_orders enable row level security;
alter table public.sstr_fee_feed enable row level security;
revoke all on public.sstr_fee_orders, public.sstr_fee_feed from public, anon, authenticated;
revoke all on sequence public.sstr_fee_orders_id_seq from public, anon, authenticated;
grant usage on sequence public.sstr_fee_orders_id_seq to service_role;
grant select, insert, update on public.sstr_fee_orders, public.sstr_fee_feed to service_role;
grant select on public.sstr_fee_feed to anon, authenticated;
create policy sstr_public_read on public.sstr_fee_feed for select to anon, authenticated using (true);

create function public.sstr_publish_fee() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.sstr_fee_feed (id, stage, claimed_lamports, transfer_signature)
  values (new.id, new.stage, new.claimed_lamports,
          case when new.stage = 'funded' then new.transfer_signature end)
  on conflict (id) do update set stage = excluded.stage,
    claimed_lamports = excluded.claimed_lamports, transfer_signature = excluded.transfer_signature;
  return new;
end;
$$;
revoke execute on function public.sstr_publish_fee() from public, anon, authenticated;
grant execute on function public.sstr_publish_fee() to service_role;
create trigger sstr_fee_feed_update after insert or update of stage on public.sstr_fee_orders
  for each row execute function public.sstr_publish_fee();

notify pgrst, 'reload schema';
commit;
