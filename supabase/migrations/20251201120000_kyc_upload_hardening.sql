-- F1.4 — KYC uploads are server-mediated
--
-- Clients used to upload straight to Storage with a self-declared MIME type and
-- could write `rider_kyc_documents` rows themselves. Both paths are now closed:
-- the `kyc-upload` Edge Function validates the bytes, re-encodes to JPEG (which
-- drops EXIF/GPS), and writes the object and metadata row with the service role.

-- 1. No client writes to the bucket. Riders keep SELECT on their own folder.
drop policy if exists kyc_documents_storage_insert_own on storage.objects;
drop policy if exists kyc_documents_storage_update_own on storage.objects;

-- 2. Only the re-encoded JPEG the function produces is stored.
update storage.buckets
set
  allowed_mime_types = array['image/jpeg'],
  file_size_limit = 2097152
where id = 'kyc-documents';

-- 3. No client writes to the metadata table either: a forged row could point at
--    another rider's object, and only the function knows the real hash/mime.
drop policy if exists rider_kyc_documents_insert_own on public.rider_kyc_documents;
drop policy if exists rider_kyc_documents_update_own on public.rider_kyc_documents;
revoke insert, update on table public.rider_kyc_documents from authenticated;
