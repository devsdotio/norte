-- F1.2 — riders confirm receipts over a new customer's goods cap
--
-- A new customer's COD Pabili records the cap it was created under
-- (errands.goods_cap_centavos, 20251206100000; null = no cap). If the store
-- receipt comes to more than that, the rider is fronting more cash than Norte
-- agreed to cover, so rider_submit_receipt:
--   - refuses the receipt with 'over_new_customer_cap' (errcode P0001) unless
--     p_confirm_over_cap is true — the app matches that token and asks the rider
--     to confirm;
--   - with the flag, accepts it and stamps errands.receipt_over_cap_confirmed_at.
-- The check uses the cap recorded on the errand, never the current setting.
-- Callers that pass four arguments keep working through the default (false).

-- ---------------------------------------------------------------------------
-- 1. The confirmation stamp
-- ---------------------------------------------------------------------------
alter table public.errands
  add column receipt_over_cap_confirmed_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. rider_submit_receipt (body from 20251204180000) + over-cap check
-- ---------------------------------------------------------------------------
drop function public.rider_submit_receipt(uuid, text, text, bigint);

create function public.rider_submit_receipt(
  p_errand_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_goods_total_centavos bigint,
  p_confirm_over_cap boolean default false
)
returns public.errands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rider_id uuid := auth.uid();
  v_row public.errands;
  v_from text;
  v_over_cap boolean;
begin
  if v_rider_id is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.errands
  where id = p_errand_id and rider_id = v_rider_id
  for update;

  if not found then
    raise exception 'errand not found';
  end if;

  if v_row.kind != 'pabili' then
    raise exception 'receipts are only required for pabili';
  end if;

  if v_row.status != 'purchasing' then
    raise exception 'errand not in purchasing';
  end if;

  if p_goods_total_centavos is null or p_goods_total_centavos <= 0 then
    raise exception 'goods total required';
  end if;

  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) != p_errand_id::text then
    raise exception 'receipt path must live under the errand folder';
  end if;

  if p_mime_type not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp') then
    raise exception 'unsupported receipt image type';
  end if;

  -- F1.2: more than the cap this errand was created under needs the rider's confirmation.
  v_over_cap := v_row.goods_cap_centavos is not null
    and p_goods_total_centavos > v_row.goods_cap_centavos;

  if v_over_cap and not coalesce(p_confirm_over_cap, false) then
    raise exception 'over_new_customer_cap' using errcode = 'P0001';
  end if;

  insert into public.errand_receipts (
    errand_id,
    rider_id,
    storage_path,
    mime_type,
    goods_total_centavos
  )
  values (
    p_errand_id,
    v_rider_id,
    p_storage_path,
    p_mime_type,
    p_goods_total_centavos
  );

  v_from := v_row.status;

  update public.errands
  set
    status = 'in_transit',
    -- ADR-029: the service fee follows what was actually bought, never below the
    -- quoted fee, on the errand's own fare version (a low budget can't avoid it).
    service_fee_centavos = greatest(
      v_row.service_fee_centavos,
      coalesce((
        select public.service_fee_for_goods(f.service_fee_bands, p_goods_total_centavos)
        from public.zone_fare_config as f where f.id = v_row.fare_config_id
      ), 0)
    ),
    -- F1.2: when the rider confirmed a receipt over the new customer's cap.
    receipt_over_cap_confirmed_at = case
      when v_over_cap then now()
      else v_row.receipt_over_cap_confirmed_at
    end,
    updated_at = now()
  where id = p_errand_id
  returning * into v_row;

  perform public.log_errand_status_event(p_errand_id, v_from, 'in_transit', v_rider_id);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants (as 20251129130000 gave the four-argument version; anon also
--    revoked, since a new function picks up the default grant to anon)
-- ---------------------------------------------------------------------------
revoke all on function public.rider_submit_receipt(uuid, text, text, bigint, boolean) from public, anon;
grant execute on function public.rider_submit_receipt(uuid, text, text, bigint, boolean) to authenticated;
