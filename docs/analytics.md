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
