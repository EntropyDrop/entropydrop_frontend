DO $verify$
DECLARE
  site uuid := '00000000-0000-0000-0000-000000000001';
  other uuid := '00000000-0000-0000-0000-000000000002';
  row_data public.website_event;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.website_event WHERE url_query='id=unchanged') THEN
    RAISE EXCEPTION 'historical rows changed';
  END IF;
  INSERT INTO public.website_event (website_id,url_path,url_query,referrer_path,referrer_query,page_title,utm_source,utm_medium,utm_campaign,utm_content,utm_term,gclid,tag)
    VALUES (site,'/skin/collection/PRIVATE/PRIVATE','id=PRIVATE&token=PRIVATE','/pet/PRIVATE','id=PRIVATE',
        'PRIVATE','tiktok','video','photo_to_pet','husky_01','PRIVATE','PRIVATE','PRIVATE') RETURNING * INTO row_data;
  IF row_data IS NULL OR row_to_json(row_data)::text LIKE '%PRIVATE%'
    OR row_data.page_title IS DISTINCT FROM '/skin/collection/:userId/:collectionId'
    OR row_data.referrer_path IS DISTINCT FROM '/pet/:userId'
    OR row_data.url_query IS DISTINCT FROM 'utm_source=tiktok&utm_medium=video&utm_campaign=photo_to_pet&utm_content=husky_01'
    THEN RAISE EXCEPTION 'route/utm mismatch'; END IF;
  INSERT INTO public.website_event (website_id,event_type,event_name,url_path,url_query,referrer_domain,referrer_path,utm_medium,utm_campaign,utm_content,utm_source,hostname)
    VALUES (site,2,'PRIVATE','/auth/PRIVATE','%69d=%50RIVATE','PRIVATE','/PRIVATE','PRIVATE','PRIVATE','PRIVATE','PRIVATE','PRIVATE')
    RETURNING * INTO row_data;
  IF row_data IS NULL OR row_to_json(row_data)::text LIKE '%PRIVATE%' OR row_data.url_path IS DISTINCT FROM '/other'
    THEN RAISE EXCEPTION 'unknown values leaked'; END IF;
  INSERT INTO public.website_event (website_id,event_type,url_path,lcp) VALUES
    (site,5,'/skin/generate',3500.1) RETURNING * INTO row_data;
  IF row_data.lcp IS DISTINCT FROM 3500.1 OR row_data.hostname IS NOT NULL OR row_data.url_query IS NOT NULL OR row_data.event_name IS NOT NULL
    THEN RAISE EXCEPTION 'performance changed'; END IF;
  INSERT INTO public.website_event (website_id,event_type,url_path,event_name,referrer_domain,referrer_path) VALUES
    (site,2,'/space/play','space_play_5m','google.com','/PRIVATE') RETURNING * INTO row_data;
  IF row_data.url_path IS DISTINCT FROM '/space/play' OR row_data.event_name IS DISTINCT FROM 'space_play_5m'
    OR row_data.referrer_path IS DISTINCT FROM '/' THEN RAISE EXCEPTION 'space or referral changed'; END IF;
  INSERT INTO public.website_event (website_id,url_path,url_query) VALUES
    (other,'/unrelated','id=unrelated') RETURNING * INTO row_data;
  IF row_data.url_query IS DISTINCT FROM 'id=unrelated' THEN RAISE EXCEPTION 'other site changed'; END IF;
  INSERT INTO public.event_data (website_id,data_key,string_value,number_value) VALUES
    (site,'prompt','PRIVATE',NULL),(site,'channel','PRIVATE',NULL),(site,'unknown',NULL,12),
    (site,'pack','PRIVATE',8),(site,'days',NULL,92),(site,'model','PRIVATE',NULL),
    (site,'model','v137',NULL),(site,'failure','module',NULL),(site,'pack','20',20),
    (site,'poll_delay','1to3',NULL),(site,'changes','0',NULL),(site,'world','nature',NULL),
    (site,'result_load','3to5',NULL),(other,'custom','unrelated',NULL);
  IF (SELECT count(*) FROM public.event_data WHERE website_id=site) <> 7
    OR EXISTS(SELECT FROM public.event_data WHERE string_value LIKE '%PRIVATE%')
    OR NOT EXISTS(SELECT FROM public.event_data WHERE website_id=other AND data_key='custom')
    THEN RAISE EXCEPTION 'event property mismatch'; END IF;
END
$verify$;
