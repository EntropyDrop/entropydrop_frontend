-- Umami PostgreSQL 3.5.x. Run the rendered statements inside a short transaction.
-- BEFORE INSERT covers open tabs using older scripts. No historical updates.
CREATE OR REPLACE FUNCTION public.ed_umami_path(raw text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $ed$
  WITH input AS (SELECT rtrim(split_part(split_part(raw,'?',1),'#',1),'/') AS p)
  SELECT CASE
    WHEN p = '' AND raw LIKE '/%' THEN '/'
    WHEN @@PAGES@@::jsonb ? p THEN p
    WHEN p ~ '^/pet/[^/]+$' THEN '/pet/:userId'
    WHEN p ~ '^/skin/collection/[^/]+$' THEN '/skin/collection/:userId'
    WHEN p ~ '^/skin/collection/[^/]+/[^/]+$' THEN '/skin/collection/:userId/:collectionId'
  END FROM input
$ed$;

CREATE OR REPLACE FUNCTION public.ed_umami_event()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $ed$
BEGIN
  NEW.url_path := coalesce(public.ed_umami_path(NEW.url_path), '/other');
  NEW.page_title := NEW.url_path;
  NEW.referrer_query := NULL;
  IF NEW.referrer_domain IS NULL OR NEW.referrer_domain IN ('entropydrop.com','www.entropydrop.com','space.entropydrop.com') THEN
    NEW.referrer_path := public.ed_umami_path(NEW.referrer_path);
  ELSIF @@REFERRERS@@::jsonb ? NEW.referrer_domain THEN
    NEW.referrer_path := '/';
  ELSE
    NEW.referrer_domain := NULL;
    NEW.referrer_path := NULL;
  END IF;
  IF NEW.hostname NOT IN ('entropydrop.com','www.entropydrop.com','space.entropydrop.com') THEN
    NEW.hostname := NULL;
  END IF;
  IF NEW.event_name IS NOT NULL AND NOT (@@EVENTS@@::jsonb ? NEW.event_name) THEN
    NEW.event_name := 'other';
  END IF;
  NEW.tag := NULL;
  NEW.gclid := NULL;
  NEW.fbclid := NULL;
  NEW.msclkid := NULL;
  NEW.ttclid := NULL;
  NEW.li_fat_id := NULL;
  NEW.twclid := NULL;
  NEW.utm_term := NULL;
  IF NOT (@@CHANNELS@@::jsonb ? NEW.utm_source) THEN NEW.utm_source := 'other'; END IF;
  IF NEW.utm_medium !~ @@MEDIUM@@ THEN NEW.utm_medium := NULL; END IF;
  IF NEW.utm_campaign !~ @@CAMPAIGN@@ THEN NEW.utm_campaign := NULL; END IF;
  IF NEW.utm_content !~ @@CAMPAIGN@@ THEN NEW.utm_content := NULL; END IF;
  -- Use the parsed columns, never arbitrary query text or values from the referring URL.
  NEW.url_query := nullif(concat_ws('&', 'utm_source=' || NEW.utm_source,
    'utm_medium=' || NEW.utm_medium, 'utm_campaign=' || NEW.utm_campaign, 'utm_content=' || NEW.utm_content), '');
  RETURN NEW;
END
$ed$;

CREATE OR REPLACE FUNCTION public.ed_umami_property()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $ed$
DECLARE
  allowed constant jsonb := @@PROPS@@::jsonb;
BEGIN
  -- Umami writes custom properties in bulk. Suppress only the unapproved rows.
  IF NEW.date_value IS NOT NULL THEN RETURN NULL; END IF;
  IF NEW.number_value IS NOT NULL THEN
    IF NOT (NEW.data_key IN ('pack','days') AND NEW.number_value = trunc(NEW.number_value)
        AND coalesce((allowed -> NEW.data_key) ? trunc(NEW.number_value)::text, false)) THEN RETURN NULL; END IF;
    NEW.string_value := trunc(NEW.number_value)::text;
  ELSIF NEW.data_key = 'model' AND NEW.string_value ~ '^(v[0-9]{2,4}[a-z]?|unknown)$' THEN
    RETURN NEW;
  ELSIF NOT coalesce((allowed -> NEW.data_key) ? NEW.string_value, false) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$ed$;

CREATE OR REPLACE TRIGGER ed_umami_event_guard BEFORE INSERT ON public.website_event
FOR EACH ROW WHEN (NEW.website_id = @@SITE@@::uuid) EXECUTE FUNCTION public.ed_umami_event();
CREATE OR REPLACE TRIGGER ed_umami_property_guard BEFORE INSERT ON public.event_data
FOR EACH ROW WHEN (NEW.website_id = @@SITE@@::uuid) EXECUTE FUNCTION public.ed_umami_property();
