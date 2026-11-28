-- Voice PIN functions: add the extensions schema to their pinned search_path.
--
-- admin_regenerate_contact_voice_pin and verify_contact_voice_password call crypt(), gen_salt() and
-- gen_random_bytes(), which live in the "extensions" schema. The baseline pinned their search_path to
-- 'public' only, so both failed on first use ("function gen_random_bytes(integer) does not exist").
--
-- The baseline now has the fix for new installs. This migration brings an install that already applied
-- the older baseline up to date when it runs `supabase db push`. On a new install it changes nothing.
ALTER FUNCTION public.admin_regenerate_contact_voice_pin(uuid) SET search_path TO 'public', 'extensions';
ALTER FUNCTION public.verify_contact_voice_password(uuid, text) SET search_path TO 'public', 'extensions';
