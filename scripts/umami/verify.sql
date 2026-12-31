-- Isolated PostgreSQL test only. Both tables must be absent on entry.
CREATE TABLE public.website_event (
  website_id uuid, event_type int, event_name text, tag text,
  url_path text, url_query text, page_title text, hostname text, referrer_domain text,
  referrer_path text, referrer_query text, utm_source text, utm_medium text,
  utm_campaign text, utm_content text, utm_term text, gclid text,
  fbclid text, msclkid text, ttclid text, li_fat_id text, twclid text, lcp numeric
);
CREATE TABLE public.event_data (website_id uuid, data_key text, string_value text, number_value numeric(19,4), date_value timestamp);
INSERT INTO public.website_event(website_id,url_path,url_query) VALUES
 ('00000000-0000-0000-0000-000000000001','/historic','id=unchanged');
