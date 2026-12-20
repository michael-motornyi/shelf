# Movie Shelf

A screenshot-powered movie and TV collection built with [Next.js](https://nextjs.org).

## Getting Started

Copy `.env.example` to `.env.local` and configure:

- `DATABASE_URL`: the transaction pooler PostgreSQL URL, with
  `?pgbouncer=true` (or `&pgbouncer=true` if it already has a query).
- `DIRECT_URL`: the session pooler URL, used for migrations.
- `VISION_API_KEY`: an OpenAI API key; `VISION_MODEL` defaults to `gpt-4o-mini`.
- `TMDB_READ_ACCESS_TOKEN` and the authentication settings described below.

Obtain connection strings from the project's **Connect** dialog. Insert the
database password, percent-encoding special characters. Never expose the secret
key or database URLs to the browser or commit them to Git.

The PostgreSQL baseline starts with an empty database. It does **not** migrate
the old SQLite database or local uploads. Apply it to a new Supabase database:

```bash
npx prisma migrate deploy
npx prisma generate
```

Then run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Android TV interface

Open `/tv` to use the collection's TV-focused interface. It has a large-screen
poster grid with available TMDB ratings, on-demand title search, multi-select
genre and source-availability filters, watched-status filters, title details,
and watched controls. Sort by last added (default), highest rating, name A-Z,
or newest release year. Titles without a rating or year sort last in those
categories. Available TMDB trailers play full-screen and can be closed with Back
or Escape.
The interface supports directional buttons, Select/Enter, and Back/Escape.
Press Back or Escape to leave title details. It uses the same server,
authentication, and collection as the regular web shelf.
Each title opens as a separate page at `/tv/movie/<id>`; browser Back and
Forward and reloading the URL are supported. A removed title shows an explicit
notice and a way back to the collection.
The TV detail page fills the screen; the poster fills its panel and may be
cropped. Watched and delete controls appear beside the title, with the trailer
and sources above the cast. Detail and provider errors appear below the cast in
red italics. Deletion requires
confirmation. The trailer is initially focused when available; otherwise focus
starts on the watched control. Its Netflix badge
looks up an exact Netflix title ID using the matched TMDB ID and Wikidata; when
no unique match is available, it opens Netflix search instead. This sends the TMDB ID to
Wikidata. On Android TV, exact title links include Netflix TV deep-link
parameters and restart its task; the app falls back to a browser if no Netflix
app handles the link. Netflix app support for a link,
regional availability, and sign-in depend on the device and Netflix.
On Android TV, Filmix title badges open the matched title in Filmix UHD when
installed, or fall back to the Filmix website when the app cannot handle the
link. Filmix UHD playback and sign-in depend on the app and device.
UAFLIX title badges likewise open the matched title in UAFLIX TV when installed,
with a browser fallback.

The web shelf, web TV interface, and standalone Android TV app check for
collection changes every 30 seconds while visible, and when returning to the
app or reconnecting. Changes include additions, removals, and watched status;
filters stay in place, and completed source checks remain visible when titles
are added or removed. If a refresh fails, the last loaded collection remains
visible with an error until a refresh succeeds.

### Standalone Android TV APK

The Android app always opens the TV interface and connects directly to the
existing Supabase project. It does not need the Next.js server. Google sign-in
is not implemented yet. MEGOGO availability checks connect directly from the TV,
sending the title to MEGOGO and using the TV's network location. A Ukrainian
catalog check requires MEGOGO to identify that connection as being in Ukraine.

**Important:** Until sign-in is added, anyone on the internet with the
project's public key can read and delete titles and change watched status. The
public lookup function can also consume TMDB quota. Do not deploy this version
if that access is unacceptable. Android TV deletion removes the title but
retains its original screenshot and stored image.

To prepare Supabase:

1. Apply the PostgreSQL migrations with `npx prisma migrate deploy` using the
   project's configured `DIRECT_URL`. The Android migration grants the `anon`
   role access to the movie fields needed by TV, to update `watched`, and to
   delete titles.
2. Set `TMDB_READ_ACCESS_TOKEN` as a secret in the Supabase Edge Functions
   settings. Never put the token or a Supabase secret/service-role key in the APK.
3. Link the Supabase CLI to the project and run
   `supabase functions deploy tv-lookup --no-verify-jwt`. The anonymous function
   uses the existing matching logic for TMDB, Filmix, UAFlix and MEGOGO. Its public
   availability is intentional until sign-in is implemented.

To build the APK, install JDK 17, Android SDK Platform 36 and Build Tools 36.1.0,
and Gradle 8.11.1. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in
`.env.production.local`; the publishable key is a public client key, not the
secret key. Then run:

```bash
npm install
gradle -p android assembleDebug
```

Install `android/app/build/outputs/apk/debug/app-debug.apk` on the TV. This is a
debug-signed APK; a distributable release requires your own signing key.
Gradle builds the Android web assets automatically.

#### Updating without Google Play

The app checks the latest GitHub release on startup. If its Android TV version
code is newer, it offers to download the APK, verifies its size and SHA-256
against GitHub's release metadata, and opens Android's installer. The user must
approve installation and may need to allow this app to install unknown apps.
If the check or download fails, the app shows a notice; reopen it to retry.
GitHub receives the device's IP address when it checks or downloads a release.

The updater uses public, unauthenticated releases from
`michael-motornyi/shelf`. **The repository must be public** for this to work;
no GitHub token is included in the APK. Before changing its visibility, review
the entire repository and Git history for secrets or other private information.
The latest non-prerelease GitHub release must be an Android TV release with:

- A tag `android-tv-v<versionCode>`, e.g. `android-tv-v2`. The positive decimal
  version code must match `versionCode` in `android/app/build.gradle` and be
  greater than the installed version, with no leading zeroes (maximum nine digits).
- One uploaded APK asset named exactly `shelf-tv.apk`, at most 200 MiB. GitHub
  must report a SHA-256 digest for the asset in its release API.
- A published release marked as **latest**, not a draft or prerelease. Publishing
  another release as latest prevents the TV updater from finding the APK.

Build and publish a release as follows:

1. Use the existing release keystore at `$HOME/.config/shelf-tv/release.p12`
   and password file at `$HOME/.config/shelf-tv/release-password.txt`. Back up
   both securely outside the repository. Never commit them or replace the key
   when publishing an update: Android requires the original signing key.
2. Set `versionCode` and `versionName` in `android/app/build.gradle`. Increment
   `versionCode` for every subsequent release. Commit the intended source before
   publishing so the GitHub tag identifies the code used to build the APK.
3. Build and sign using the Android SDK's Build Tools:

   ```bash
   gradle -p android assembleRelease
   "$ANDROID_HOME/build-tools/36.1.0/apksigner" sign \
     --ks "$HOME/.config/shelf-tv/release.p12" \
     --ks-pass "file:$HOME/.config/shelf-tv/release-password.txt" \
     --ks-key-alias shelf-tv \
     --out android/app/build/outputs/apk/release/shelf-tv.apk \
     android/app/build/outputs/apk/release/app-release-unsigned.apk
   "$ANDROID_HOME/build-tools/36.1.0/apksigner" verify --verbose \
     android/app/build/outputs/apk/release/shelf-tv.apk
   ```

4. Create the matching tag and publish the signed asset as the latest release,
   substituting the version code and commit:

   ```bash
   gh release create android-tv-v2 \
     android/app/build/outputs/apk/release/shelf-tv.apk \
     --target COMMIT_SHA --title "Android TV v2" --notes "Android TV update" --latest
   ```

Install the first release-signed APK manually. Future updates must use the
same application ID and signing key; Android rejects differently signed APKs.
An existing debug-signed install cannot be updated with the release key: uninstall
it first, losing its local app data. If a release is installed before this updater
is present, that version also needs one manual update to add the updater.
Run `gradle -p android testUpdatePolicy` to test release validation.

### Google sign-in and access

Setting `AUTH_ENABLED="false"` disables authentication.
The vault, movie/upload APIs, and original screenshots are accessible without
sign-in to anyone who can reach the server. Google sign-in and Sign out are
hidden/disabled; same-origin checks for mutations remain active.

To re-enable authentication, set `AUTH_ENABLED="true"` and restart Movie Shelf after
completing the setup below. Only the exact value `false` disables protection;
an unset flag keeps authentication enabled. When enabled, the vault, APIs, and
original screenshots require an authorized Google account. All allowed accounts
share the same vault; this does not create separate collections per user.

1. In Google Cloud, configure the OAuth consent screen and create a **Web
   application** OAuth client.
2. Register `http://localhost:3000/api/auth/callback/google` as an authorized
   redirect URI. For deployment, register the equivalent URI on your HTTPS domain.
   If the consent screen is in testing mode, add your accounts as test users too.
3. Generate a secret with `openssl rand -base64 32` and set these server-only
   variables in `.env` (see `.env.example`):

   ```dotenv
   AUTH_ENABLED="true"
   AUTH_SECRET="your-generated-secret"
   AUTH_GOOGLE_ID="your-client-id"
   AUTH_GOOGLE_SECRET="your-client-secret"
   AUTH_ALLOWED_EMAILS="you@example.com,another@example.com"
   AUTH_URL="http://localhost:3000"
   ```

4. Restart Movie Shelf and select **Continue with Google**. Only verified Google emails
   matching the comma-separated allowlist can sign in. Matching ignores case
   and surrounding whitespace, not aliases or domains. When auth is enabled,
   missing configuration blocks access rather than bypassing it. Keep secrets
   out of Git.

Sessions use encrypted, HTTP-only cookies and expire after eight hours. Removing
an email from the allowlist and restarting the server blocks its existing session
on the next server request. Use **Sign out** to end a browser session. Mutating
API calls also require a matching `Origin` header; set `AUTH_URL` to the canonical
public origin when deploying behind a trusted reverse proxy.

Run policy/provider tests with
`node --experimental-strip-types --test tests/*.test.mjs`. Shared provider helpers use explicit `.ts` imports for this runner. For integration
tests, set `SHELF_TEST_DATABASE_URL` to a **local, disposable** PostgreSQL database.
The tests create and remove a uniquely named schema and use temporary local
screenshot storage while mocking Telegram and vision requests. After `npm run build`,
run `node --test tests/access.integration.mjs` to check protected endpoints and
the OAuth redirect with synthetic sessions, then
`SHELF_TEST_AUTH_DISABLED=true node --test tests/access.integration.mjs` to check
access with auth disabled. The integration suite starts and stops its own local
server and does not sign in to a real Google account.

Browser-uploaded screenshot files are stored on the app server's local filesystem in
`uploads/` by default. Set `SCREENSHOT_STORAGE_DIR` to
the path of a persistent private volume when deploying; local files on ephemeral
serverless filesystems will not survive restarts. Telegram screenshots use a
separate private Supabase Storage bucket. The app authorizes reads and serves
both types without caching them. Existing local screenshots stay in place;
objects in an older bucket are not migrated or deleted automatically.

### Screenshot uploads

Configure OpenAI in `.env.local`:

```dotenv
VISION_API_BASE_URL="https://api.openai.com/v1"
VISION_API_KEY="your-openai-api-key"
VISION_MODEL="gpt-4o-mini"
```

Restart the development server after changing `.env.local`. Upload JPEG, PNG,
WebP, or GIF images up to 20 MiB each. The upload area
shows whether each image was added, was not recognized as a movie or TV show,
or failed. Screenshots containing multiple distinct movies or series add each
title separately. TMDB verifies an English title and identity before saving;
unmatched titles are reported and not added. When several titles match a name,
a year visible in the screenshot selects a unique match automatically. If it
doesn't identify one match, choose the correct title in the app or via Telegram
buttons. A year mismatch alone never rejects a name match. The app skips titles
already on the shelf, including known translations. Existing records are not
renamed or removed. Deleting one title preserves the shared screenshot until
its last title is removed. Previously failed or unrecognized uploads must be
selected again.

### Telegram group screenshots

The optional Telegram integration adds photos and supported image documents sent
to one group to the same shelf. A Supabase Edge Function handles updates, so
the app and a local tunnel do not need to be running. It uses the screenshot
vision model configured above. Anyone who can post in the allowed group can
add items.

1. Create a bot with [@BotFather](https://t.me/BotFather), copy its token into
   `TELEGRAM_BOT_TOKEN` in `.env`, and disable its group privacy mode using
   `/setprivacy`. Add the bot to your group. It can now receive other group
   messages too; the shelf only processes image messages and choice buttons. Make sure group
   members agree to this and to the configured vision provider receiving images.
2. Before configuring a webhook, send a photo in the group and run the
   following from the project directory to print chat IDs from pending updates:

   ```bash
   node --env-file=.env -e 'fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/getUpdates`).then(r => r.json()).then(d => { if (!d.ok) throw new Error(d.description); for (const u of d.result) if (u.message?.chat) console.log(u.message.chat.type, u.message.chat.id); }).catch(e => { console.error(e.message); process.exitCode = 1; })'
   ```

   Set `TELEGRAM_CHAT_ID` to your group's negative numeric ID. `getUpdates`
   cannot be used while a webhook is active. If privacy mode was changed after
   the bot joined, remove and re-add the bot if it does not receive messages.
3. Generate a webhook secret with `openssl rand -hex 32`, put it in
   `TELEGRAM_WEBHOOK_SECRET` in `.env`, and keep all secrets out of Git.
   Apply the PostgreSQL migrations with `npx prisma migrate deploy`.
4. Create a **private** Supabase Storage bucket named
   `shelf-telegram-screenshots`, with a 20 MiB file limit and JPEG, PNG,
   WebP and GIF allowed MIME types. Set server-only `SUPABASE_URL` and
   `SUPABASE_SECRET_KEY` in the app environment so it can serve and delete
   these images. Browser uploads and older local images remain local.
5. In Supabase Edge Function secrets, set `TELEGRAM_BOT_TOKEN`,
   `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CHAT_ID`, `VISION_API_KEY`,
   `TMDB_READ_ACCESS_TOKEN`, and
   optionally `VISION_API_BASE_URL` and `VISION_MODEL`, matching the app's
   configuration. The vision endpoint must be reachable from Supabase.
   Link the Supabase CLI to the correct project, then deploy:

   ```bash
   supabase functions deploy telegram --no-verify-jwt
   ```

   JWT verification must be disabled because Telegram sends the webhook
   secret instead of a Supabase JWT; the function verifies that secret itself.
   When updating an existing deployment, apply migrations before redeploying
   the function.
6. Register the function URL as the Telegram webhook, substituting your
   Supabase project URL:

   ```bash
   SHELF_WEBHOOK_URL="https://your-project.supabase.co/functions/v1/telegram" node --env-file=.env -e 'fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/setWebhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: process.env.SHELF_WEBHOOK_URL, secret_token: process.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message", "callback_query"] }) }).then(r => r.json()).then(d => { if (!d.ok) throw new Error(d.description); console.log("Webhook registered"); }).catch(e => { console.error(e.message); process.exitCode = 1; })'
   ```

Re-register existing webhooks with `callback_query` enabled when upgrading.
The bot replies with the outcome. JPEG, PNG, WebP and GIF documents and normal
Telegram photos up to 20 MB are supported. Screenshots with multiple titles add
each recognized title to the shelf. Telegram compresses normal photos; send as
a file if text is difficult to recognize. The bot cannot fetch messages
from before it joined the group. Updates are deduplicated even if Telegram retries them, but the
best-effort reply can be lost if Telegram is unavailable. On recognition
failure, resend the screenshot. Processing runs during the webhook request, so
a slow model can result in repeated processing attempts; only one result
is saved for each Telegram update. Supabase plan limits and project availability
apply. Run `node --experimental-strip-types --test tests/telegram-edge.test.mjs`
to test the Edge Function with mocked services. The older Next.js webhook and
its integration test remain available, but Telegram sends updates only to the
registered endpoint.

### Add by name

The screenshot drop area and **Add by name** input sit side by side (stacked on
small screens). Type at least two characters in the name input to search TMDB
automatically after a short pause, then choose the matching movie or series from
the inline results using its title, year, and poster. There is no separate search
dialog or Search button. A TMDB token is
required, as for covers. The server verifies the selected identity and English
title directly with TMDB and saves its ID, title, year, and type, without creating a screenshot or
storing descriptive metadata. Re-adding the same selected TMDB title returns an
explicit duplicate notice. Details and galleries use the chosen ID so similarly
named titles cannot be substituted.

### Movie covers

Movie and TV covers come from TMDB. Obtain an API Read Access Token in your
[TMDB API settings](https://www.themoviedb.org/settings/api), add
`TMDB_READ_ACCESS_TOKEN="your-token"` to `.env`, and restart the server.
Movie Shelf searches TMDB using each saved title and media type
when loading the vault. Cyrillic titles are also checked against TMDB's Ukrainian
and Russian translations and alternative titles; matches depend on the titles
available there.
When several titles have the same name and no TMDB ID is saved, Movie Shelf
shows a placeholder rather than choosing a cover.
Movie details show a carousel of TMDB backdrops and posters instead of the
uploaded screenshot. Click a carousel image to open its original-resolution
version in a full-size modal; close it with the Close button or Escape.
Images fill the modal width without cropping. Navigation and counters overlay
the image; the full-size viewer also supports the left and right arrow keys.
The original upload is retained in the app server's local screenshot storage.

Details are read-only and loaded from TMDB each time the detail view opens:
synopsis, cast and roles, directors/creators, genres, runtime, release date,
countries, and TMDB user rating. Runtime appears below the rating.
Type is shown as Movie or Series. A Netflix icon badge at the bottom-right of
list covers and detail images appears only when
TMDB/JustWatch lists a Netflix subscription option in Ukraine, linking to
regional watch options. Availability is fetched live, not stored; no badge
means no Netflix listing was found, not a guarantee of unavailability.
The Netflix icon is from [Simple Icons](https://simpleicons.org/) (CC0).
Filmix badges appear alongside Netflix on covers and detail images, linking to
the matching Filmix title in the detail view. Checks use the public
`filmix.gg` suggestions catalog and the Filmix UHD Android TV guest catalog,
matching exact normalized title/original title, year when known, and movie/series
type. Ambiguous matches and known trailer-only results do not receive a badge.
These are catalog listings, not guarantees of playback, region access, quality,
or subscription entitlement. FilmixTV's authenticated web interface is not scraped,
and no Filmix account, playback URLs, or availability data are stored.

The Android catalog defaults to `http://filmixapp.cyou`, the origin shipped by
Filmix UHD. It serves public metadata over HTTP; no credentials are sent.
For alternate Filmix UHD API servers, set `FILMIX_API_ORIGINS` to a comma-separated
list of trusted HTTP(S) origins from the app's server settings (no paths,
credentials, query strings, or fragments), in fallback order. Prefer HTTPS when
the server supports it. The website is checked first, followed by configured
Android API origins when no match is found or a source fails. Dead/parked historical
domains are not treated as mirrors. Checks are live and independent of TMDB;
lookup failures show an explicit notice without hiding other metadata or badges.
UAFlix uses the same icon-badge styling, with live availability from
`https://app.uafix.net/v1/search`. Checks match the title, Ukrainian/original name,
release year when known, and movie/series type, and require an explicit
`has_playback: true` without an announcement flag. Paginated results are checked
for ambiguous matches before showing a badge. Detail badges link to the matching
`app.uafix.net/title/<id>` page; no account or playback streams are accessed.
UAFlix failures remain separate from Filmix and TMDB failures.
MEGOGO checks its public Ukrainian catalog for an exact title or original title,
year when known, type, and Ukrainian regional availability. Subscription,
rental, and purchase listings all count. The first search page with a matching
title is checked for ambiguity; at most five pages are searched, and an
incomplete check is reported as an error. Badges link to MEGOGO title pages;
availability and pricing can change, and playback may require payment.
MEGOGO search results depend on the lookup's network location: the server for
the web app, and the TV for the standalone Android app. If another region's
catalog is returned, a missing match is reported as an incomplete check rather
than unavailable in Ukraine.
Badges wrap on narrow covers rather than shrinking or overflowing.
Filmix, UAFlix, and MEGOGO badges use the images in `public/sources/`.
Ratings are from TMDB, not IMDb, and also appear with a star on list cards.
Unrated or unavailable titles do not show a fabricated rating.
Cast members appear in a horizontally scrollable row with TMDB headshots,
names, and roles. Missing or failed photos show a labeled placeholder.
Actor names and photos open Wikipedia in a new tab, using its name search to open an
exact-title article when available or show search results otherwise.
Only the title/year/type needed for matching, optional selected TMDB ID and source reference, watched status,
and record identifiers/timestamps are stored for saved movies; descriptive
metadata and OCR summaries are not stored. Search matches saved titles only.
The collection opens on **Unwatched** and **Availability: Available**, showing only
titles found on at least one of Netflix (Ukraine), Filmix, UAFlix, or MEGOGO.
Availability uses Available/All radio buttons; select **All** to include titles
with no confirmed availability, including pending or failed checks. Confirmed
titles appear as soon as any source responds positively, without waiting for
other sources. A loading message distinguishes pending checks from no matches.
**Sources** is a multi-select dropdown styled like Genre, offering Netflix,
Filmix, UAFlix, and MEGOGO. Selected sources match **any** checked source; **Any source**
clears the selection. A source selection requires confirmed availability on one
of those sources, even with Availability set to All. To include unchecked titles,
select All and clear Sources. Pending checks consider only the selected sources.
Combine availability, watched-status tabs, and title search with **Genre** and
**Type** filters. Type uses radio buttons for All, Movie,
or Series, based on saved identities. Genres come from the same live TMDB details used for list covers,
without being saved in the database. Genre offers only genres found in the saved
collection. Select multiple genres to match **any** of them; use **All genres**
to clear the selection. Genre badges also appear on collection cards using these
same live details; unavailable or missing genres produce no badges.
The type filter continues to apply alongside them.
Filter options cover the whole collection.
If a title's genres cannot be loaded, it remains visible without a genre filter,
but is excluded when a genre is selected; the vault displays a notice.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

Deploy the repository on [Vercel](https://vercel.com/new), and configure the
variables from `.env.local` in the Vercel project settings for the intended
environment. `DIRECT_URL` is needed during dependency installation because
Prisma generates the client in `postinstall`. Run the migration above separately
against the intended database before using the deployment; the build does not
apply migrations. Set `AUTH_ENABLED=true`, configure Google sign-in and
`AUTH_URL` for the public domain before exposing the app. Register the Telegram
webhook against the Supabase Edge Function as described above.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
