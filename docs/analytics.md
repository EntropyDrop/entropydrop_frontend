# Product analytics

The main site uses a self-hosted Umami script. The site reports only the page paths, campaign labels and properties allowed by [analyticsPolicy.ts](../src/utils/analyticsPolicy.ts). Use [the saved funnels](./umami-funnels.json) as the source of truth for the step names. Each list uses ordered steps, allows intervening actions, and sets a 60-minute maximum between consecutive steps. A step beginning with `/` is a page. All other steps are events.

## Reading the reports

| Question | Signals | Interpretation |
| --- | --- | --- |
| Which entry points lead to action? | `home_view`, `home_click`, `carousel_view`, `carousel_click`, `blog_read`, `blog_generate` | Group by target and placement or product. Home links must be at least half visible. A blog completion means reaching the article end. |
| Where do guests stop? | `skin_login_gate`, `pet_login_gate`, `login_success`, `login_failed` | Token refresh is excluded. A login can be a returning account. |
| Do people use new skins? | `skin_upload`, `skin_generate_submit`, `skin_generate_accepted`, `skin_generate_ready`, `skin_result_view`, `skin_use` | A server task ID confirms acceptance. Ready means the client observed completion. A visible preview can open automatically. Use requires a download action, edit or successful collection addition. IDs stay on the device. |
| What affects generation? | `skin_queue_hint`, `skin_generate_failed`, `pet_generate_failed`, `pet_upload_failed` | Filter by mode, model, repeat submission on the same page, queue size, wait bucket and predefined failure reason. Polling affects elapsed time. A visitor who leaves before completion may be missing. |
| How are creations discovered or changed? | `skin_search`, `skin_detail`, `skin_feedback`, `skin_download`, `skin_collect`, `skin_remix`, `skin_edit`, `skin_like`, `skin_share`, `skin_editor_*` | Search only reports view and presence of results. Editor signals cover first change, undo, save and export. |
| How are pets used? | `pet_upload`, `pet_generate`, `pet_result_view`, `pet_use`, `pet_workshop`, `pet_edit`, `pet_save`, `pet_remix`, `pet_motion`, `pet_expression`, `pet_primary`, `pet_export`, `pet_app_download` | Automatic saving is excluded from use. Primary selection or export counts. A later action in the same visit can involve another pet. Only available download links count. |
| What gets made? | `skin_figure_ready`, `skin_figure_adjust`, `skin_figure_failed`, `skin_figure_download`, `pet_export` | Separate local imports from linked creations. Downloads measure initiation, not disk writes. |
| What leads to checkout? | `credits_insufficient`, `pro_gate_view`, `skin_pro_click`, `pricing_view`, `credits_pack_select`, `pro_plan_select`, `checkout_start`, `checkout_cancel`, `checkout_confirmed`, `checkout_pending`, `checkout_failed` | Price exposure requires the actual plans or pack selector. Motive is inferred from recent restrictions. The browser confirmation event requires a verified response. See Monitor for actual transactions, including users who never return from Stripe. |
| Do people play? | `space_world_select`, `space_launch`, `space_ready`, `space_load_failed`, `space_play_5m`, `space_play_duration` | Only foreground play counts. Offline worlds have no analytics network access. Returning to the main site in the same tab within 30 minutes allows a one-time summary. Missing returns and changes in browser or network can interrupt the funnel. |
| What fails or slows down? | Umami Performance, `resource_failed`, `skin_preview_failed`, `pet_preview_failed`, `space_load_failed` | Look at supported browser metrics including LCP, CLS and INP. No raw exception, filename, asset URL, input, prompt or stack trace is submitted. |

## Channel and privacy controls

A supported campaign example is `/pet/generate?utm_source=tiktok&utm_medium=video&utm_campaign=photo_to_pet&utm_content=husky_01`. Additional approved campaign names must be added to the allowlist and tested. Internal navigation is reported separately from external channels. Never put personal data into campaign labels.

The site excludes administrator views, monitoring and authorization routes, unknown paths, other hosts, automated browsers, GPC and DNT. To disable analytics for a browser, set `localStorage.setItem('umami.disabled', '1')` on each site origin and reload. Remove the key to opt back in. No persistent Umami user identity is assigned.

The authenticated first-party endpoint records the initial channel during the UTC signup day and return flags on UTC days 1 and 7. The account is identified by the existing authenticated request, never by an Umami identifier. The admin view at `/monitor#growth` aggregates these observations with signups, successful skin or photo pet creation and paid digital orders. Older signups stay unattributed. A missing retention denominator displays a dash. A buyer can have multiple orders. Refunds are linked to the original paid orders and can change historical reporting.

## Verification

Run `node --test test/*analytics*.test.cjs` and `npm run build` using the release configuration. For browser tests intercept the tracker endpoints and use fixture accounts. Check payloads before making any live release. Never use real purchases or public test events to validate the funnel.

## Server-side privacy controls

The collector uses PostgreSQL 3.5.x Umami table names. Two site-specific BEFORE INSERT triggers normalize new website events and drop unapproved event properties. They cover older tabs as well as the current tracker. They do not alter existing data, other websites, requests already in transit or web server logs. Generate the SQL from the same checked-out frontend revision as the site. It takes its event names, paths, referral hosts and value lists from the browser policy.

1. Run `node --test test/analytics-*.test.cjs`. Run `bash scripts/umami/test-local.sh` against a pinned `UMAMI_TEST_IMAGE` to exercise PostgreSQL 16 and a local collector with a private loopback network.
2. Render `node scripts/umami/render.cjs "$UMAMI_WEBSITE_ID" > filter.sql` to a private, untracked location. Confirm the target ID against the domain in Umami. Review the SQL before running it in the Umami database. Use a short lock timeout, verify in a rolled-back transaction, then install in a transaction before publishing any new event labels.
3. Check both `ed_umami_event_guard` and `ed_umami_property_guard` on the target site, live aggregate counts and saved funnel definitions. Recheck schema compatibility on Umami upgrades. On a policy regression, render and reapply the previous approved revision. A site rollback can keep the newer compatible policy in place.

There is a single EntropyDrop website shared by the two web origins. Use the website ID and event type 5 for performance. The collector omits the hostname on these records. Compare the number of non-null values for each metric and keep device and page mix in view.

## Generation stages and recovery

For measured requests, the backend records first worker receipts on a shared Redis clock. The job's timing key expires after two hours. The owner can receive duration bands for completed tasks. Missing or inconsistent receipts and cache errors omit timing data. No task reference or raw timestamp goes to Umami.

| Field | Meaning |
| --- | --- |
| `queue_wait` | Combined initial render queue and subsequent UV queue wait |
| `processing` | Combined worker processing intervals, including inference, transfers and persistence |
| `poll_delay` | Completed receipt to the history query that first revealed completion on this page |
| `result_load` | Opening a generated result to the first ready texture, including lazy loading |

Read the first three on `skin_generate_ready` and `skin_result_view`. The last belongs to `skin_result_view`. Units are seconds, grouped as `lt1`, `1to3`, `3to5`, `5to15`, `15to30`, `30to60`, `60to120`, `120to300` or `gte300`. The existing `wait` property still measures end-to-end client time.

`skin_editor_change` and `skin_editor_undo` fire once each per foreground editing period. On hide, skin switch or exit, `skin_editor_session` summarizes changes and undos as `0`, `1`, `2to5`, `6to20`, `21to50` or `gte51`. Compare visits and distributions across releases because the unit for undo counts changed.

`skin_preview_failed` and `skin_preview_recovered` separate animation, texture, render and context issues. `resource_failed` and `resource_recovered` distinguish dynamic module recovery from other resource failures. Events carry only category names. Automatic retries are bounded. No reload should discard an active editing session.

Run `node scripts/check-discovery-cls.mjs dist` after building. The script delays fixtures and tests mobile discovery and preview layouts without contacting production.
