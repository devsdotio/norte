-- F2.5 / F3.4 — riders remove their own leftover job photos (2026-12-19, from the codebase audit).
--
-- A rider who retakes a receipt or drop-off photo, or whose receipt is refused (over the cap or the budget) before
-- they take another, leaves the earlier upload in Storage: riders had no delete policy in these buckets. A drop-off
-- retake also replaces the recorded path (rider_submit_dropoff_proof upserts it), orphaning the old photo.
--
-- Riders may now delete their own photos that are not recorded:
--   errand-receipts   while the errand is being shopped or delivered (the receipt is recorded as the job moves on,
--                     so the app cleans up right after, in in_transit)
--   job-proofs        drop-off photos while the errand is being delivered
-- A recorded photo (errand_receipts.storage_path, job_proofs.storage_path) is never deletable: it is the evidence.
-- Customer files (seller screenshots) are the customer's and stay out of reach (owner check).

set local lock_timeout = '5s';

-- Whether a photo may NOT be removed by the caller: it is recorded for its errand (receipt, drop-off or any proof,
-- seller screenshot), or the caller isn't that errand's rider, or the bucket is unknown. Definer, so the answer doesn't
-- depend on what the caller's own RLS lets them read.
--
-- VOLATILE plpgsql on purpose: it first takes FOR SHARE on the errand row, the row rider_submit_receipt and
-- rider_submit_dropoff_proof lock FOR UPDATE while they record a photo. A delete racing a recording therefore waits for
-- it, and the next statement (fresh snapshot under READ COMMITTED) sees the recorded row and refuses. If the delete
-- goes first, the recording waits, finds the object gone and raises "didn't upload". A STABLE function would read the
-- delete's snapshot and could let a rider remove a photo that is being recorded.
create or replace function public.job_photo_is_recorded(p_bucket text, p_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_folder text := split_part(coalesce(p_name, ''), '/', 1);
  v_rider uuid;
begin
  if p_bucket not in ('errand-receipts', 'job-proofs') then
    return true;
  end if;

  select e.rider_id into v_rider from public.errands as e where e.id::text = v_folder for share;
  if v_rider is null or v_rider is distinct from auth.uid() then
    return true;
  end if;

  if p_bucket = 'errand-receipts' then
    return exists (
      select 1 from public.errand_receipts as r
      where r.errand_id::text = v_folder and r.storage_path = p_name
    );
  end if;

  return exists (
      select 1 from public.job_proofs as p
      where p.job_kind = 'errand' and p.job_id::text = v_folder and p.storage_path = p_name
    )
    or exists (
      select 1 from public.errand_seller_proofs as sp
      where sp.errand_id::text = v_folder and sp.storage_path = p_name
    );
end;
$$;

comment on function public.job_photo_is_recorded(text, text) is
  'F2.5 / F3.4: true when the caller may not remove this photo: it is recorded for its errand, the caller is not the '
  'errand''s rider, or the bucket is unknown. Locks the errand FOR SHARE first so a delete waits for a recording in '
  'progress. Used by the rider leftover-delete policies on storage.objects.';

revoke all on function public.job_photo_is_recorded(text, text) from public, anon, authenticated, service_role;
grant execute on function public.job_photo_is_recorded(text, text) to authenticated, service_role;

drop policy if exists errand_receipts_storage_delete_rider_leftover on storage.objects;
create policy errand_receipts_storage_delete_rider_leftover
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'errand-receipts'
    and owner_id = (select auth.uid())::text
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.rider_id = (select auth.uid())
        and e.status in ('purchasing', 'in_transit')
    )
    and not public.job_photo_is_recorded(bucket_id, name)
  );

drop policy if exists job_proofs_storage_delete_rider_leftover on storage.objects;
create policy job_proofs_storage_delete_rider_leftover
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'job-proofs'
    and owner_id = (select auth.uid())::text
    and exists (
      select 1 from public.errands as e
      where e.id::text = (storage.foldername (name))[1]
        and e.rider_id = (select auth.uid())
        and e.status = 'in_transit'
    )
    and not public.job_photo_is_recorded(bucket_id, name)
  );
