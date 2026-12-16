-- Enforce case-insensitive unique usernames on public.profiles
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_unique_idx
  ON public.profiles (LOWER(TRIM(username)))
  WHERE username IS NOT NULL AND TRIM(username) <> '';

-- Safe availability check RPC for the unauthenticated Register screen
-- (returns only a boolean without exposing profile rows to anon users)
CREATE OR REPLACE FUNCTION public.is_username_available(candidate_username text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN candidate_username IS NULL OR TRIM(candidate_username) = '' THEN false
    ELSE NOT EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE LOWER(TRIM(username)) = LOWER(TRIM(candidate_username))
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.is_username_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_username_available(text) TO anon, authenticated;
