# EntropyDrop Frontend

![EntropyDrop Logo](./public/favicon.png)

This is the frontend codebase for [entropydrop.com](https://entropydrop.com).


[![GitHub](https://img.shields.io/badge/GitHub-EntropyDrop-181717?logo=github&style=flat-square)](https://github.com/EntropyDrop)
[![Hugging Face](https://img.shields.io/badge/%F0%9F%A4%97%20Hugging%20Face-Sking-FFD21E?style=flat-square)](https://huggingface.co/EntropyDrop/Sking)
[![Discord](https://img.shields.io/badge/Discord-Join%20Us-5865F2?logo=discord&style=flat-square)](https://discord.gg/ByX7TwqDcw)
![React 19](https://img.shields.io/badge/React-v19-61DAFB?logo=react&style=flat-square)
![Tailwind 4](https://img.shields.io/badge/Tailwind-v4-38B2AC?logo=tailwind-css&style=flat-square)

---

## 📖 Introduction

This repository contains the web frontend for **EntropyDrop**. Built using a modern tech stack centered on **React 19**, **Vite**, **TypeScript**, **Tailwind CSS v4**, and **Three.js (React Three Fiber)**, it is styled with a premium retro-pixel aesthetic utilizing custom *Fusion Pixel* typography. 

In line with our philosophy of **Root-Trust Governance** and **Open Production**, this frontend operates as a completely transparent interface: exposing our active software roadmaps, publishing detailed technical research blogs, providing a real-time synchronized cloud and payment billing ledger, and offering powerful interactive 3D tools.

---

## ✨ Core Features

### 1. 🤖 AI Minecraft Skin Generator (`/skin/generate`)
An advanced generation interface connected to our fine-tuned **Flux2 Klein Base 4B** model. It translates high-level concepts into game-ready 64x64 Minecraft skin structures.
- **Image Mode:** Upload any reference character portrait to generate a matching Minecraft skin.
- **Text Mode:** Input a text description (e.g., *"A futuristic knight in neon blue armor"*) to synthesize a skin.
- **Image Edit Mode:** Modify reference images with specific text prompts (e.g., *"Change the clothes to red"*).
- **Advanced Control:** Full adjustments for inference steps, guidance scale, seed, and model version.
- **Real-Time Task Queue:** Track active and pending tasks, with priority queues handling generations.

### 2. 🎨 3D Interactive Skin Editor (`/skin/edit`)
A high-performance, in-browser editor allowing developers and creators to refine skin texture files pixel-by-pixel.
- **Dual-Layer Support:** Toggle editing between the base character body layer and the outer decorative (Overlay) layer.
- **Paint Toolkit:** Pencil, Eraser, Color Picker, and HSV adjustment panel (Hue, Saturation, Brightness).
- **History Control:** Smooth Undo and Redo capabilities.
- **View changes** compares the full skin with the version you opened or last saved. Rotate the models together, isolate a body part or layer, and select a highlighted pixel to see its UV coordinates and both RGBA values.
- **Geometry Selection:** Switch between Steve (**Strong** / 4-pixel arms) and Alex (**Slim** / 3-pixel arms) geometry models.
- **Save & Export:** Directly download the 64x64 PNG or save it directly into your creations.

### 3. 🗂️ Personal & Public Collections (`/skin/collection`)
A central workspace for managing, sorting, and sharing skins.
- **Organization:** Categorize items into creations, custom collections, and liked shortcuts.
- **Visibility:** Choose **Public** or **Private** when creating a skin. Saved skins keep that visibility; conversion in either direction is unavailable.
- **Direct Redirection:** Easily reload saved skins into the generator or editor for quick iterations.

### 4. 🔓 Public Startup & Real-time Ledger (`/public`)
Exposing actual system operations and financials directly to the community to maintain complete transparency.
- **Real-Time Ledger (`/public/ledger`):** Daily-synchronized AWS cloud infrastructure costs and sanitized Stripe/bank summaries. Public API responses exclude customer names, emails, and individual payment identifiers. Financial charts report each currency separately.
- **Open Roadmap:** Tracks software evolution milestones, data synthesis improvements, and protocol releases.
- **Technical Articles:** Built-in Markdown reader serving our latest research (e.g., Flux2 Klein LoRA fine-tuning methodologies, deep dives into skin UV spatial parameters, and backend scaling boundaries).

### 5. Admin Monitor (`/monitor`)
Administrators can open **Monitor** from the account menu to track skin and pet generation jobs. Existing bookmarks under `/skin/monitor` redirect to `/monitor` with their query string and fragment intact.

---

## 🛠️ Technology Stack

| Category | Technology / Library | Description |
| :--- | :--- | :--- |
| **Core Framework** | React 19 + TypeScript | UI component model, types, and logic |
| **Build Tool** | Vite | Hyper-fast module bundler and dev server |
| **Styling** | Tailwind CSS v4 + Vanilla CSS | Modern utility framework with custom CSS rules |
| **3D Rendering** | Three.js + React Three Fiber (R3F) + Drei | Immersive interactive 3D skin views and previews |
| **Skin Handling** | `@daidr/minecraft-skin-renderer` | High-quality Minecraft skin canvas decoding and rendering |
| **Animations** | Framer Motion | Smooth page transitions and subtle micro-animations |
| **Content Render** | `react-markdown` + `remark-gfm` | Parses multi-language documentation and technical blogs |
| **Auth** | Google OAuth | Secure Single Sign-On (SSO) gateway |

---

## 🐍 Utility Scripts (`/scripts`)

The repository includes specialized preprocessing and structural analysis python scripts:

1. **`scripts/draw_uv.py`**
   - **Purpose:** Generates a visually clean, pixel-annotated 64x64 skin UV mapping chart.
   - **Functionality:** Uses `Pillow` to map and label every single base and overlay skin coordinate (Front, Back, Left, Right, Top, Bottom) for all body components, serving as a guideline for datasets and rendering development.

2. **`scripts/draw_3d_dimensions.py`**
   - **Purpose:** Visualizes Minecraft skin dimensions.
   - **Functionality:** Uses `matplotlib` to output 3D projection plots that outline the precise pixel sizes and offsets for the Head, Torso, and Limb segments of both inner and outer layers.

3. **`scripts/generate_favicon.py`**
   - **Purpose:** Generates retro pixel-art favicon assets.

---

## 🚀 Getting Started

### Prerequisites
Use **Node.js 24.22.1** or a newer version supported by Space, with **npm 10+**.
For the full site, keep the Space checkout in `../entropydrop_space` and
run `npm ci` in that checkout first. The pet engine lives in this repository.
The [standalone client build](#offline-entropydrop-pets-clients) needs only Node and npm.

### 1. Clone & Install
```bash
# Clone the repository
git clone https://github.com/EntropyDrop/entropydrop_frontend.git
cd entropydrop_frontend

# Install the locked dependencies
npm ci
```

### 2. Configure Environment Variables
Create a `.env` file in the root directory and add the backend API endpoint and Google OAuth client ID:
```env
VITE_API_BASE_URL=http://localhost:8000/skin
VITE_GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
VITE_UMAMI_WEBSITE_ID=your_umami_website_id
VITE_UMAMI_SCRIPT_URL=https://cloud.umami.is/script.js
```

### EntropyDrop Pets

[Pets → Apps](http://localhost:5173/pet/apps) lists macOS, Android, Windows and Export for Codex. Native clients show **Coming soon** until you add a public `installUrl` in `src/pages/PetAppsPage.tsx`. The Codex card opens the pet library.

On desktop, open a pet from a shared link, **Discover** or **My Pets** and choose **Install in Codex** at the bottom right of the preview. This action is hidden in the mobile layout. Owners can export their pets. Visitors can export public designs with a CC BY-NC 4.0 grant.

All eight Codex states preview together on your device. Click a motion next to a state to change its animation. For example, a working cat can knead, groom or bat a paw. Previews loop automatically. With reduced motion enabled, click a motion to play it once. Move the pointer across **Idle** to test the gaze. Each export uses one motion per state. Codex decides when to play each motion. Editing a choice clears the previous ZIP and installation link from the dialog.

- **Download ZIP** creates a local package without uploading. Extract it and place the single pet folder under `~/.codex/pets/` (or `$CODEX_HOME/pets/`). Keep `pet.json` and `spritesheet.webp` together. Use a fresh folder to avoid replacing a pet. Open **Settings → Pets → Refresh** and select it.
- **Install via Codex Chat** is available after **Prepare installation**. It [opens a new chat](https://learn.chatgpt.com/docs/app/commands#chats) with a draft containing the temporary WebP link and a Base64-encoded JSON manifest with the pet name and attribution. Save existing new-chat drafts first. Check the request and send it in a session with local file access. You may need to approve access. If the app does not open, choose **Copy install request** and paste it into a new chat.

**Prepare installation** uploads only the rendered PNG. Anyone with the temporary image link can read it for up to ten minutes. The request can remain in chat history after expiry. Prepare a new link if needed. Share the ordinary pet page so others can generate their own links.

Set `VITE_API_BASE_URL` to the HTTPS base URL of the Pets API. With a local HTTP API, previews and ZIP downloads work offline. Run `node scripts/check-pet-codex.mjs` with Chrome to test live previews and installation links without a live API or launching the desktop app. Run `node scripts/check-codex-atlas.mjs --all` to check all presets against the 1536 × 3536 V3 layout (60 animation frames and 17 gaze poses). Replace `--all` with `--motions` to exercise each motion on four sample designs.

Open [Discover pets](http://localhost:5173/pet/discover) to browse public designs, including your own. Filter by species or sort by publication date or likes. Open a pet to inspect its license and source. Drag the background to orbit. Scroll or pinch to zoom and use the reset button to restore the default view. The preview remembers your camera angle and zoom across pets. Choose **Auto** to tap or stroke your pet, or pick a motion from the floating controls. A white pixel glove appears when you move the pointer over the pet. **Remix** opens a licensed design in the workshop. Saving a remix creates a new pet linked to the original and retains its usage restrictions.

Each account can save up to **30 pets** across cats and dogs. Free accounts save public pets. Pro members can also save privately, and new Pro designs default to private. Copies use a separate slot and preserve the original. Choose visibility when you first save a pet. [My pets](http://localhost:5173/pet/mine) lets you edit, rename or delete it. Visibility stays fixed. Saving a public pet shares the design under CC BY-NC 4.0 and makes the pet's name, your display name and the design settings public. The save dialog shows the license and links to its terms without a separate checkbox. If Pro expires, existing private pets stay private. You can view or delete them and renew Pro to resume editing.

When signed in, **My pets** opens `/pet/{userId}` using the same case-sensitive account ID as skin collections. The old `/pet/mine` shortcut preserves filters and previews. Use **Share pet page** beside the heading to send the full public list without filters. Only the owner sees private pets, storage usage and management controls. Visitors can open a creator's page from the name in a pet preview. Sharing from inside the preview still links to that single pet.

For a public pet, open **Manage** and check **Set as primary pet**. Your primary pet appears on your [profile](http://localhost:5173/profile) and follows you in Space. Selecting another replaces the previous choice. Only you see the pet in the game. Return to the game window to refresh it. Select **Explore Space together** in the pet preview to open the [Space introduction page](http://localhost:5173/space/intro) and choose a world. During online maintenance, launching a world with your pet passes its current appearance to the offline client in the same tab. The short-lived transfer excludes account credentials and is removed on receipt.

Keep pet meshes, motions, expressions and automatic reactions in `packages/voxel-pet`. Both dev servers and the online and offline Space builds read the workshop's scene-only companion directly when the two checkouts are siblings. Space provides its own WebGPU renderer, camera, world position and movement speed. The shared Vite plugin watches the workshop inputs and keeps Three.js external. Before distributing Space without the frontend checkout, run `node scripts/export-space-pet.mjs` here to refresh its generated fallback. Do not edit that bundle by hand.

Run `node scripts/render-pet-cover.mjs` with Chrome to reproduce the homepage artwork. The live examples and artwork share the Ragdoll and Black Shiba in `src/pages/petLibrary/photoDesigns.ts`. Run `node scripts/render-pet-examples.mjs` to render the front-view fallback for each pet and both **Create by hand** cards.

Discovery and cloud saves require the account API under `/api/pets`. The API returns total usage, the save limit and a revision for each record. A conflicting edit must be resolved by reopening the pet or saving a new copy. Run `node scripts/export-pet-schema.mjs` to generate the API allowlist from the engine when model fields change. Keep schema versions in sync. The optional `scripts/check-pet-library.mjs` browser test requires the isolated API test harness and exercises two temporary accounts.

Open [the dog workshop](http://localhost:5173/pet/dog) or
[the cat workshop](http://localhost:5173/pet/cat) with the main dev server.
`/pet` opens discovery. Legacy `/pet?species=cat` and `/pet?species=dog` links still open their workshops.
The shared viewport requires WebGL 2. Editing and saving remain available
if the preview cannot start. Scroll the **Motions** and **Expressions** rows
independently by swiping, dragging the scrollbar or using the page arrows.
On desktop, scroll the **Customization** options independently of the preview.
Drag the background to orbit and pinch with two fingers to zoom.
Both rows start on **Auto**. Tap the head, ears, muzzle, front paws, body or
tail to get different responses. Hold a finger down or slide it across the
pet to stroke it. Try tapping a front paw to see a dog offer to shake
or a cat bat at your hand. With the preview focused,
press Enter to tap the head or Space to stroke it.
After 9–16 seconds of quiet the pet may stretch, investigate or do another small action.

With **Motions** on **Auto**, choosing an expression prompts a fitting gesture.
With **Expressions** on **Auto**, the face follows the motion. Choose both
manually to keep a specific combination. Choose **Idle** for a quiet preview
or press the active motion again to stop. With reduced motion enabled, playback
waits for an explicit choice and spontaneous gestures stay off.
For dogs, **Jump for a Hug** lifts both hind paws off the ground while
**Beg** keeps them planted. **Auto** pairs the jump with heart eyes.

For cats, open **Parts** to adjust **Head Width**, **Cheeks** and **Muzzle**
independently. **Breed** keeps the original cheek width. Under **Coat & Gear**,
choose a **Nose Color** or select **Auto** to match the coat and pattern.

The workshop uses the engine and animation players in
[`packages/voxel-pet`](packages/voxel-pet) through the local npm dependency.
For a quick visual check, choose **Groom** in the cat workshop. The cat raises
its paw once, then moves its head against the paw while the camera stays still.

Each species has its own 60-step undo history and local save. Changing species
retains the editing session. Reloading restores the design. The first visit
can read standalone saves on the same origin. Signed-in users can save editable
designs to **My Pets** and choose visibility on the first save. Expressions and camera
settings stay in the preview.

Photo to Pet is enabled by default on the Vite dev server and disabled in production builds.
Set `VITE_PET_PHOTO_ENABLED=false` to test the disabled state locally. Only the exact value
`VITE_PET_PHOTO_ENABLED=true` enables the generator in a production build. Restart the dev
server or rebuild after changing the setting. The API must separately enable photo jobs.
When disabled, the navigation keeps the Dog and Cat workshops, the homepage and Discover
hide their photo links, and direct visits to `/pet/generate` return to Discover.

When enabled, open [Photo to Pet](http://localhost:5173/pet/generate) from **Pets → Generate**
or select **From Photo** next to **Randomize** when creating a pet in the workshop.
The examples play in the workshop viewport. Drag the background to orbit, or tap and stroke the pet to see how it reacts. With the preview focused, press Escape to pause or resume. Reduced motion and devices without WebGL use a static front view.

Upload a photo of one cat or dog and choose **Visibility**. Select the question
mark beside it to see who can view the processed reference image.
Selecting **Generate & publish** confirms you have permission to publish the
pet and its reference image in **Discover** and allows EntropyDrop to use both
for model training. Anyone can view the image without signing in.
CC BY-NC 4.0 covers only the pet design. Pro members default to
private visibility. In private mode, select **Generate 1 pet** to keep the pet
and photo visible only to you. Both actions save the finished design to **My pets**.
The account service finishes saving even if you close the page. Use **My pets**
to rename the pet or **Open in workshop** to edit it in place.

Select a pet under **Recent generations** to open its details without leaving the
generator or clearing an upload. The 12 most recent successful generations are
private to your account. **Edit** opens the linked pet in the workshop.
When a text generation finishes, the prompt field clears and the saved pet’s
details open automatically. The prompt remains available in the pet’s details.
Deleting a generated pet also removes its entry from **Recent generations**.
Older photo previews created without saving a pet can still open as local drafts
with **Open in workshop**.
**Pets → Edit** opens the manual workshop, where you can switch species.
Photo to Pet uses the skin generator’s image processing.
The browser fits the whole photo on a white 768 × 768 canvas and encodes a JPEG
of at most 480 KiB without camera metadata. Only this copy is uploaded when
you confirm generation. Each request costs 5 credits for one editable
design. Reopening a pending result resumes the same request. A failed job
refunds the charge.

Open the pet’s details and click its reference image to enlarge the processed
768 × 768 generation input. Every saved reference image follows the pet’s
visibility, regardless of when the pet was created. Anyone can view a public
pet’s image without signing in. Only the owner can view a private pet’s image.
Pets without a stored image have no photo preview. Deleting a pet removes the
stored reference. Saving a design publicly in the workshop also allows
EntropyDrop to use that design for model training. Private pets, private
reference images and personal generation histories are excluded. Deleting
a pet stops use of the design and image in new training runs.

This tool appears when creating a pet. Choose a photo you have permission to
use. The license for a photo design depends on your plan when you submit the
job. New manual designs default to original works. Edits preserve the existing
license, and remixes inherit the rights available to the person making the copy.

Use **Randomize** to try a new design. The preview reveals the new pet in
tiles as the camera turns. With reduced motion enabled, it switches instantly.
Use **Undo** to return to the previous design. In the dog workshop, choose
**Coat → Paint coat details** to color individual cells.

- `npm run test:pet` checks the shared package, routing, storage, saved designs,
  painting, photo sampling, grooming during shape edits and the component lifecycle.
- `node scripts/check-pet-generation-hints.mjs` checks the license card, queue estimates,
  visibility, quota errors and legacy previews on desktop and mobile using local API fixtures.
- From the sibling account backend, run `python scripts/check_pet_photo.py --offline`
  for the Chrome test with a disposable account database and a simulated worker.
  Release the account migration `b738e0649c25`, background service and API before
  enabling this build. Older servers ignore the `auto_save` field.
- `npm run test:pet:browser` starts a temporary loopback Vite server and tests
  the real editor in headless Chrome. It checks the menus, local draft recovery,
  randomization and editing when WebGL is unavailable. After `npm run build`,
  run `npm run test:pet:browser -- --preview` to test the production build.

Browser checks use local Chrome by default.
Set `CHROME_CHANNEL=chromium` to use a Playwright Chromium installation.

### Offline EntropyDrop Pets clients

Run these commands from a clean checkout. No Space checkout, website
environment, authentication or backend is required.

```sh
npm ci --prefix packages/voxel-pet
npm ci --prefix apps/pet-native
npm run test:pet:core
npm run build:pet-native
npm test --prefix apps/pet-native  # requires Chrome
```

The offline entry points in `apps/pet-native/dist` share the website's React
workshop, nine translations and engine. Embed `editor.html` on all platforms
and `pet.html` inside transparent desktop windows. Keep the asset tree intact.
`manifest.json` contains the bridge version, breed and motion lists and SHA-256
of every resource. The [native clients](https://github.com/EntropyDrop/entropydrop_pets)
pin the exact frontend revision in `frontend.lock`.

The version 1 host API is in [bridge.ts](apps/pet-native/bridge.ts).
A `ready` request returns `{version, epoch, species, dog, cat}`. The last two
fields contain JSON strings, empty for new pets. `save` carries the current epoch,
species and JSON. Advance the epoch on menu selection or reload so late edits
cannot roll back a newer choice. `exportFile` transfers a filename and base64
data and waits for a real save or cancellation. The offline editor supports
JSON backups and animated GLB exports. Its **Photo coat** tool samples dog
coat colors from a local JPG, PNG or WebP up to 20 MB. Mark both eyes and
the nose to apply the colors while preserving hand-painted details.

### Space world backgrounds

`/space/intro` describes the current WebGPU client, AssemblyScript/WebAssembly
controllers, seven creative tools, and the Items / Color Sets backpack.
The intro and login pages, including navigation and Google sign-in, use English;
the intro copy is also maintained in the Chinese locale.
Aether Archipelago (`aether-archipelago`), Nature (`nature`), and Copper Metropolis
(`copper-metropolis`) provide full-viewport backgrounds behind the page and navigation.
Aether is shown initially. The intro rotates worlds every five seconds and supports
manual selection and pausing; reduced-motion preferences disable transition fades.
Play buttons include the current world name and preserve its selector through
`/space/login` to the configured `VITE_SPACE_URL`. The Agent Prompt uses the same
selected world.

The supplied screenshots are encoded as responsive 960px/1920px WebP assets.
The target backend must support the selected world. All three worlds are available
in production, with data isolated from development. Unsupported worlds never silently
fall back to Nature. Playing requires a desktop browser with WebGPU and GPU acceleration.

### 3. Run Development Server
Start the local server with hot-reload:
```bash
npm run dev
```
Open your browser and navigate to `http://localhost:5173/skin/` to view the application.

### 4. Build & Preview
Compile highly optimized production assets:
```bash
# Build production bundle
npm run build

# Preview production build locally
npm run preview
```

Production releases to S3/CloudFront are managed by the backend deployment tools.
Run `python tools/deploy_aws.py --frontend-only` from the backend directory for a
frontend-only release. The release requires `UMAMI_WEBSITE_ID` and
`UMAMI_SCRIPT_URL=https://analytics.entropydrop.com/script.js` in the backend's
`.env.prod`. Vite blocks builds with a configured loopback or HTTP tracker.
For local Umami testing, put the local tracker settings in `.env.development.local`
and use `npm run dev`.

To preview uploads for the existing `dist/`, run
`venv/bin/python tools/deploy_aws.py --frontend-plan` on the release machine.
Other checkouts can use `scripts/frontend_assets.py` as described in the backend
README. Both commands read S3 metadata without rebuilding or publishing.
Releases skip unchanged fonts, images and bundles, including Space offline.
HTML is refreshed after the assets are available. Keep the full TTF in
`public/fonts/` for PDF receipts.

See [Product analytics](docs/analytics.md) for funnel definitions, privacy controls, and reporting limits.

### PWA installation

`public/manifest.webmanifest` identifies EntropyDrop as one app on the current
origin. Installation launches `/` in a standalone window; the `/` scope covers
the main site's routes, but not the separate `space.entropydrop.com` origin.
Keep the manifest `id` stable when changing the launch page.

`index.html` links the manifest, the theme color, and an Apple touch icon.
`public/icons/` contains the checked-in 192px/512px PNG icons, a 512px maskable
variant, and a 180px Apple touch icon. All four use `public/favicon.png` as their
source, preserving its original pixels and composition with nearest-neighbor
resizing. Regenerate them with `python3 scripts/generate-pwa-icons.py` (requires
Pillow). The source canvas is padded to square, and the maskable variant adds
extra padding to keep the whole mark and shadow inside the central safe circle.
Vite copies these files into `dist/`; no PWA plugin or service worker is
needed for this installation-only setup. The app continues to require a network
connection.

When deploying to S3/CloudFront, include the manifest and icons, serve
`manifest.webmanifest` as `application/manifest+json` and PNGs as `image/png`,
and refresh cached HTML/manifest/icons when they change. Static asset requests
must return the actual files, not the SPA HTML fallback. Verify the HTTPS site
in Chrome's Application > Manifest panel and on an Android device, including
installation, launch, sign-in, and navigation. A desktop or local preview does
not verify the Android WebAPK installation flow.

### Pixel font subsets

The site uses checked-in WOFF2 subsets: Latin/punctuation, Chinese UI copy, and
remaining Unicode ranges loaded on demand. `src/styles/fonts.css` uses disjoint
`unicode-range` values and preserves every character in the original font.
After updating Chinese translations, regenerate the subsets with
`python3 scripts/subset-fonts.py` (requires `fonttools[woff]`). Ordinary builds
use the generated files directly and do not require Python.

### Discover rendering and skin previews

Discover bakes its static card positions and orientations, shares a plane geometry,
and updates camera motion and material fades in one frame callback. Loaded cards
use unlit materials and stop drawing their placeholder planes after fading in.
Rendering pauses while the page is hidden or a modal covers it; reduced-motion
preferences use demand rendering. The drawing pixel ratio is capped at 1.5.

DOM thumbnails render when approaching the viewport and copy cached Canvas pixels
directly, without PNG/Base64 encoding. Preview sizes and avatars share downloaded,
decoded sources. The LRU caches retain at most 8 MiB of source pixels and 16 MiB
of preview pixels, with 240 entries per cache and a five-minute TTL. Pending work
is deduplicated, failed work is retryable, and account changes clear the caches
and abort pending source requests. Active DOM and GPU copies have separate lifetimes.
Run `npm run test:discovery` to check loading, rendering controls and cache behavior.

### Comparing skin changes

In the editor, a successful publish or private save moves the comparison baseline
to the exact image submitted. Edits made during upload stay visible. Downloads,
failed saves, hover previews and eviction from undo history leave the baseline
intact. Confirming a replacement import starts a new comparison.

In `MCModal`, **View changes** compares a saved skin with its immediate parent.
**Compare** in the derived list opens the same viewer without changing the selection.
The viewer loads saved textures on demand through the shared preview cache.
Temporary model previews stay local to the modal.

Counts cover both layers of the six body parts on the 64×64 editor layout.
The viewer mirrors legacy limbs, aligns differing arm widths with the editor's
conversion, and skips unused UV space and RGB changes under zero alpha.
**All layers** and **Overlay** render the outer skin at the editor's offset of
0.5 pixels per side on the head and 0.25 pixels elsewhere. **Overlay** replaces
the base colors with a neutral checker. Select a highlight to inspect its actual
layer and UV, including deleted pixels on the outer surface.
Each changed layer counts separately. Use **Inspect pixels** to reach hidden
faces and overlapping edits. Run `npm run test:edit` and `npm run test:discovery`
to check both entry points.

### Architecture boundaries

Discover owns its selection, URL parameters, search criteria and single detail modal.
`Layout` owns shared navigation, the neutral background and global errors. Both
Discover views use `pages/discovery/useDiscoverySearch`; `useDiscoverySelection`
uses React Router so deep links and browser back/forward follow the same state.
The renderer handles camera/texture work and does not update browser history.

`utils/httpClient` handles authorization, one shared refresh, retry and global
errors through explicit `request` calls. Importing `fetchInterceptor` only provides
compatibility exports; it never patches native `fetch`. `authClient` restores the
session in the background. Public gallery requests use `auth: 'none'`; personal
profile requests wait for restoration.

`utils/api` provides `apiFetch` for responses, `apiJson<T>` for JSON, and
`apiResponseJson` when callers first inspect HTTP status. JSON decoding checks the
request's account and cancellation signal again. Profile reads share a 15-second
cache; Discover search opts into a 10-second cache. Other reads remain uncached.
The query cache has an LRU limit of 32 completed entries and approximately 2 MiB
of retained response text. Every consumer owns a cancellation lease; cancelling
all consumers aborts the network request. Failures are retryable. Account changes,
profile update events and successful writes invalidate cached queries.

`hooks/useCurrentUser` owns profile loading for navigation, generation, collections,
forum, credits, subscriptions and skin details. Force refresh notifies mounted
consumers. `useLatestRequest` scopes concurrent search/detail work and cancels it
on replacement or unmount. `mcmodal/useSkinDetails` loads ancestry and counts in
parallel after the main detail arrives. Generation, editor saves and public
Collection uploads preview backend license policy through `hooks/useSkinLicensePolicy`.
Generation uses the compact `components/GeneratedLicenseCard` with collapsed details;
editor saves use `components/SkinLicenseNotice`, and public Collection uploads reuse
the editor's rights confirmation copy.

The forum separates `useForumData`, `useForumActions` and presentation components.
Its editor, post detail and video form load only when opened. Run
`npm run test:architecture` for request/cache isolation, URL navigation, stale
responses, session restoration and feature-loading regressions.

### Skin permissions and public sharing

Generation, editor saves and public Collection uploads use `GET /api/licenses/preview`.
The backend recomputes the same policy on submission. Account usage rights and
`public_license` are separate snapshots: public sharing uses CC BY-NC 4.0 and
never overwrites the creator's rights. Private saving grants no new public license.

Fresh AI generation follows the plan at creation, subject to source restrictions.
Editor imports and public Collection uploads confirm the right to upload and edit
without asking for a source category or sending `source_rights`. New uploads are recorded as
`source-license`, subject to source permissions, with no EntropyDrop commercial grant.
Public Collection uploads reuse the editor's confirmation copy for upload, editing
and sharing under CC BY-NC 4.0. Private uploads submit directly without a rights
notice, confirmation dialog or license preview request; the backend still validates
upload permissions and quotas. Direct collection links resolve ownership and
visibility before enabling uploads, including folders on later collection pages.
Collection item responses expose the skin's visibility as `data.is_public`, derived
from its source log. Cards, detail previews and move permissions use that value,
independently of the containing folder. The Move to Collection dialog loads every
page of the owner's custom collections: public skins can move to either visibility,
while private skins can only move to private folders. The backend enforces the same
rule without changing skin visibility or licenses. The current folder is excluded,
and failed destination loads can be retried.
Editor imports confirm before loading the skin; public saving confirms sharing separately.
Known parents always take precedence
over a new source declaration. Manual edits inherit the owner's existing grant,
including after Pro expires; other users receive only the source's public license.
Collections link existing records and never recalculate rights or change visibility.

Skin generation has no source-category selector or separate publication checkbox.
Clicking **Generate & publish** confirms public sharing under CC BY-NC 4.0 and
allows EntropyDrop to use public reference images for model training. The visibility
help explains which inputs become public. The skin license does not cover the
reference image. Public generation sends `public_license_consent=true`.
Private generation sends `public_license_consent=false`.
Local reference images default to source permissions on the backend, without an
original-work declaration or a commercial upgrade. The preview uses the same rule.
Manual public saves send it after confirmation. Independent uploads send the legacy `license_consent`
submission flag; private Collection uploads need no separate confirmation UI.
For older clients, an omitted public-consent field falls back to that legacy combined
confirmation. An explicit `public_license_consent=false` always blocks public saving.
Existing private edits inherit directly. Visibility conversion remains unavailable.
Historical records are not relabeled. Deploy the matching backend and frontend
changes together; the new permission codes fit the existing string columns and
require no data migration. Run `npm run test:licenses` for the UI flows and stale
preview protections; backend policy and API coverage lives in `tests/test_licenses.py`
and `tests/test_skin_license_policy.py` alongside existing collection/generation tests.

### 5. Linting & Formatting
Enforce code quality with ESLint:
```bash
npm run lint
```

---

## 👥 Ecosystem and Links

- **Main Website & Online Generator:** [entropydrop.com](https://entropydrop.com)
- **Hugging Face Model:** [EntropyDrop/Sking](https://huggingface.co/EntropyDrop/Sking) — Access model weights, dataset descriptions, and fine-tuning details.
- **Financial Ledger & Datasets:** [github.com/EntropyDrop/financial](https://github.com/EntropyDrop/financial)
- **Discord Community:** [Join EntropyDrop Discord](https://discord.gg/ByX7TwqDcw)

---

## 📄 License

This project is licensed under the terms of the [LICENSE](./LICENSE) file included in this repository.
