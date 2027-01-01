# Travel Logbook

Travel Logbook is an offline-first trip journal. Save notes, photos, rides, transit details and stays in the browser. No account or server setup is required for local use.

## Run locally

Serve the project directory over HTTP on localhost or over HTTPS.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [Travel Logbook](http://127.0.0.1:8080/). After the first successful service worker install, reopen the same address offline. The app includes its fonts, icons, sample images and JavaScript dependencies. There is no build step.

## Appearance

Use the brush in the header to choose Light, Dark or System and one of ten colour palettes. The default is Mallard. Dot grid and Liquid glass are independent switches. Choices stay on this device. Glass controls fall back to solid surfaces when transparency is reduced or unsupported.

## Start a journal

1. Select **New trip**. Only the name is required. You can add destinations, dates, currency, a budget, a cover photo and companions. Sample trips are fictional. Choose a day to add an activity, expense, photo or ride. Saving your first entry or importing photos creates a personal copy. Cancelling leaves your library unchanged.
2. Open **Add entry**. Choose Visit, Transit, Local or Lodging. A visit needs no journey. Use Camera for a new photo and optionally check Use my location before capture. Type a name or notes, use the current location, search for a city center or select a photo with GPS. Activities support a note, one compressed photo, location, category, duration, cost and rating. Use the pencil to edit an entry or complete a draft.
3. Select **Import photos** on a trip or **Add entry → Auto-fill**. Choose photos, adjust the date range and review the GPS count. Visits only is the default for photos. Optionally request drafts of journeys and stays. JPEG timestamps and GPS are supported, with best-effort HEIC support. Every selected photo in the date range gets its own card, even at the same stop.
4. Search and filter the timeline, browse **Photos**, or check **Expenses** against your budget. Each trip uses one currency. Changing it relabels amounts without converting them. Per-night stays count each night between check-in and check-out, with one night assumed if the check-out is missing.

**Journey tags** hang from the rail above a trip’s timeline in chronological order. Swipe or use the arrows to scroll, tap or press Enter to flip a tag and use **Pause motion** to stop swaying. Filters apply to both the tags and the entry list. The rail respects reduced motion.

## Plan a trip offline

Open a saved trip → **Plan**. Adding a plan to a sample creates a local copy. Leave the date blank to collect ideas, or set a day to schedule a stop. Use **Edit** to reschedule it. Choose **Checklist** for tasks such as packing. **Export calendar** saves dated stops as all-day events in an ICS file, without checklist items or undated ideas.

**Log visit** opens a journal draft. Confirm the actual date before saving. Removing a plan leaves journal entries untouched. Plans are included in trip JSON backups and any encrypted trip backup you already enabled. They require no account or network.

## Photos and location history

On Android, choose **Photos → Import album → Open Google Photos** or select images inside Google Photos and use **Share → Travel Logbook**. Send the images themselves. Choose an existing trip or create a new one and review before saving. If Google Photos cannot open as a picker, the app falls back to the system picker. Album browsing and bulk selection depend on the provider. Sharing a Google Photos link does not grant access to the album. [Google's picker](https://developers.google.com/photos/picker/guides/picking-experience) shares a selection once. [Library access](https://developers.google.com/photos/support/updates) cannot track additions to your existing Google Photos albums.

To automatically update Places, open **a saved trip → Photos → Link device folder** on Android or in a browser with directory access. Choose a dedicated folder containing just that trip. The app imports existing and new dated images directly inside the folder as compact visits. It checks on launch, on return and every minute while Photos or Places is visible. **Check now** retries missing permissions and undated files. Use **Import album** to set a missing date manually. **Unlink** stops updates and keeps existing photos. The app never deletes originals or mirrors removals. Folder permissions stay on this device. Imported entries follow the trip's backup settings.

Exact repeats of photos imported with this version are skipped within the same trip. Edited or re-encoded files and imports made before this version may appear again. Photos without coordinates stay in the gallery until you add a location.

**Photos → Import album** starts a trip from one Google Photos album ZIP or a local folder. From a trip’s Photos tab it appends to that trip. On the Google Photos website, open the album and use Download all. For missing metadata, try a Google Takeout ZIP containing only that album. ZIP imports read supported images in subfolders. The Android folder picker reads direct children of the chosen folder. Videos are excluded. Only import trusted files. A cloud link or Google sign-in alone does not grant automatic access to an album.

**Photos → Places** shows an offline map with a heat layer, photo clusters and thumbnails by date. Pan or zoom to change the grid. Tap a place to focus or Fit all to reset. The view rebuilds from saved photos, including newly imported or edited ones. It does not monitor the camera roll. No location is guessed from nearby photos. Labels use nearby cities or rounded coordinates. The optional Streets button requests tiles for viewed areas from OpenStreetMap after confirmation.

Choose **Import trip → Create trip from photos** to start a journal from an album. Select photos in the system picker, or choose **Google Drive / Files** to select originals and extracted Google Takeout JSON companions together. The app matches companions by filename. Supply a fallback date for photos without capture times. Compact mode resizes images, using smaller previews for large batches. Original mode preserves JPEG, PNG and WebP data, including any private metadata. Imports are limited to 64 MB of encoded photos per batch. Use smaller batches or compact mode for large albums.

**Map & stats → Photo places** displays the density of photos with coordinates, including manually located activities. Select a place to zoom to it. A travel mode filter includes photos from trips using that mode. No map is inferred from missing photo coordinates.

The app reads only the files, folders or archives you select. The native Android picker can show Google Photos if available on your device. Some providers strip location or date metadata. In that case try original JPEG files or **Choose Google data**. For Choose Google data, select one or more extracted JSON files. Use Import album for ZIPs. Supported formats include Android Maps Timeline semantic segments, iOS Timeline arrays, classic Takeout locations, semantic location history and Google Photos metadata with a capture date and coordinates. A metadata file provides locations, not the image itself.

Timeline defaults to the trip dates. Clear or change them to include other dates. Choose a shorter interval for exports with more than 500 stops. Activity modes, nearby city names and stays are estimates. Check them before sharing. Import runs locally. If you explicitly enabled encrypted cloud backup for the trip, saved drafts participate in that backup.

## On your phone

Open the [install guide](https://adityogi.github.io/travel-logbook/#install) or tap **Install** next to Settings. On Android, tap **Download Android APK** and open the file. If your existing APK has no **App updates** section in Settings, install the latest APK over it once. Keep the app installed to retain your trips. You can also choose the web app through your browser. On iPhone and iPad, open the guide in Safari and use **Share → Add to Home Screen**. Enable **Open as Web App** if available, then tap **Add**. From a computer, select **Install** to scan the phone QR code.

The direct APK checks for updates when opened, on return or reconnection after five minutes, and hourly while visible. Failed checks retry on reconnection. Only public version information is requested during a check. No journal data is sent. Choose **Update now** to download the APK. If prompted, enable **Allow from this source** for Travel Logbook, return to the app and confirm the Android update. **Later** defers the same release for a day. **Settings → Check for updates** works at any time.

The [direct Android installer](https://adityogi.github.io/travel-logbook/downloads/Travel-Logbook.apk) is public. Each push to the private main branch builds and signs an APK. The site serves the highest verified build and keeps its previous download if a build fails. The [release metadata](https://adityogi.github.io/travel-logbook/downloads/android.json) includes the current version, file size and SHA-256 checksum. Android requires you to confirm installation and updates.

Launch the web app from its home-screen icon while online once so it can save the offline files. Installation doesn’t transfer journals between devices. If your trips aren’t visible, use **Back up trip** in the original browser and **Import trip** in the installed app.

Use the bottom tabs to switch views. Tap the current tab again to return to the top. While scrolling a trip, use **Add entry** (the **+** on small screens) to capture a moment. Swipe across an open photo to move through the current timeline or filtered gallery.

On the map, drag sideways to rotate, pinch to zoom, or use the zoom and compass buttons. A vertical swipe scrolls the page. Rotate your phone during a recap to move playback controls beside the animation. Video exports stay in portrait format.

## Photo moments and music profiles

In **Map & stats**, scroll to **Travel Wrapped → Play moments**. Choose a year and a travel mode above the map to change the selection. With All years selected, Wrapped uses the latest matching year. Your 24-second story combines travel statistics and up to seven highlights. It prioritizes different trips, days and higher ratings, then plays them in date order. A trip cover can fill in for a trip with no activity photos. A mode filter selects photos from trips that used that mode during the year.

Tap a thumbnail to omit it from this recap. Preview a track or select **No music**. **Save video** records a portrait MP4 or WebM with the selected music when supported. Keep the player visible while it records. The original acoustic, electronic and lo-fi instrumentals are bundled with the app. Photos, audio mixing and video rendering stay on your device.

Open **Settings → Travel profile** or **Music profile** in the player setup. Your optional first name is included in exports. Pick a favorite or let the app choose based on your last six soundtrack selections and the most common travel mode. **Forget listening history** clears those picks. No external listening account is required.

Tap the account icon in the top bar for Google sign-in on Android and the web, email/password sign-in, or a local profile. Firebase verifies online accounts. Signing in does not upload journals, link your entire photo library or grant Drive access. You can use the guest profile or create a password-protected device profile. A device profile uses an email address as a local label. Its name and music preferences are encrypted on this device. It has no email verification or password recovery. Sign in again after restarting the app. Deleting a profile leaves the journal intact. Profiles personalize recaps and share the same local trip library. Use separate devices or browser profiles to keep journals separate.

## Travel map and yearly recap

Choose **Map & stats** to explore a rotating globe. Drag or use arrow keys to turn it. Select a place or journey to center it. An empty library shows a labeled demo that never contributes to your own totals.

- For best results, enter airport codes such as `DEL` and `LHR` under **Add entry → Transit**. City names work too. Choose a suggestion with a country suffix to distinguish places with the same name.
- Select your home country on the map to compare domestic and international trips. A trip that touches any country outside the selected home country counts once as international. This includes connections. Unclassified trips are excluded from the percentage. The home country stays in local preferences.
- Choose a year and **All travel** or a mode such as flight, car, scooter, motorbike, bicycle, train, bus, ship, ferry or walking. Add both endpoints to local rides to map them. Legs count in their departure year, GPS stops use their logged dates and destination tags use the trip start year. Future dates are excluded. A cross-year trip can appear in both years. The library links to the most recent past year with travel details.
- **Travel Wrapped** uses the selected year, or the latest year with matching logs. **Save poster** exports a PNG in a portrait layout on phones and a wide layout on larger screens. The heatmap and longest streak count calendar days with entries. The month and weekday highlights count entries. Transport percentages count logged journeys, including rides without coordinates. They do not represent distance shares.
- **Play recap** follows mapped routes and updates distance, cities, countries and flags. Tap the globe to pause or resume, swipe to skip, or use the arrow keys and the progress slider. **Save card** downloads a PNG. **Save video** records a silent portrait MP4 or WebM on browsers that support canvas recording. Keep the tab open and visible during recording. Review place labels and routes before sharing.

Distances are great-circle estimates between airports, city centers or recorded GPS endpoints. If no transit was recorded, the app connects GPS stops inside a trip or uses the destination order when two or more cities are listed. It never connects unrelated trips or calculates distance from country names alone. Place matching is approximate, especially near borders and for smaller towns. Unmatched routes are listed for correction.

The offline map uses [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) outlines simplified from [world-atlas](https://github.com/topojson/world-atlas), [OurAirports](https://ourairports.com/data/) and a selection of [GeoNames](https://www.geonames.org/export/) cities from the cities15000 dataset, adapted to compact name, country and coordinate records under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [geography library licenses](js/vendor/geo-LICENSE.txt). No coordinates are sent to a map service.

## Back up and share

Trips live in IndexedDB for the current browser profile and origin. Clearing site data or losing the device can erase them. Keep backups somewhere safe, especially before changing devices.

Open **Share & export** on a saved trip.

- **Back up trip** downloads an unencrypted JSON file containing your records, photos and private details such as booking references. Use **Import trip** on the home screen to create a separate, local copy. Restoring leaves other trips untouched and does not import cloud settings or credentials.
- **Download journal** creates a standalone, printable HTML file with embedded photos, highlights, costs and links to recorded locations. The recipient needs only a browser.
- **Download spreadsheet** creates a UTF-8 CSV with numeric total costs and a separate currency column.
- **Back up to Google Drive** opens Android’s system document picker. Choose a private Drive folder, or save in Files. On desktop select a synced Drive folder. Browsers without writable file handles download a file for manual transfer. Use **Import trip → Restore from Drive or Files** to create a fresh local copy. Backups include all stored photos and are unencrypted.
- The trash button offers device-only deletion and, where supported, backup before removal. The app reads back the new file, compares its checksum, and checks the local trip again before removal. Confirm the provider has finished uploading before proceeding. Deleting the local trip leaves existing backups in place unless you choose **Delete everywhere**.
- For linked backups, delete just the backups or delete everywhere. Only files created and linked by this install and the configured encrypted sync copy are included. Other exports, original library images and backups on other devices are outside this action. A changed or inaccessible backup blocks deletion of the local trip. If deleting several backups fails partway through, earlier deletions may already be complete. Some providers require manual deletion in Files.

Review exported content before sharing. Entries may include precise locations, contact information, names and photos.

## Optional encrypted cloud backup

Set an endpoint in **Settings** and select **Edit trip → Privacy → Cloud sync**. Set a passphrase or unlock the session, then save. The app queues encrypted snapshots while offline. After a reload, unlock and save the trip to back up changes made while locked. Returning to local storage queues a request to remove the remote copy.

The endpoint must accept PUT and DELETE requests at `/trips/{accountId}/{tripId}`. The app sends an IV and ciphertext on PUT. You supply the backend, access controls and CORS configuration. This repository provides outbound backup only. Use JSON backups for restores.

## Development

- `index.html`, `css/style.css`, `css/experience.css` and `js/views.js` define the app shell and views.
- `js/install.js` handles browser installation and manual setup. The bundled QR code points to the public Pages install guide and is hidden on other origins.
- `js/app.js` handles navigation, trips, settings and sharing. `js/entries.js` handles entry forms and imports.
- `js/journal.js` contains calendar, timeline, spending and backup validation rules.
- `js/travel.js` matches places and calculates travel statistics. `js/globe.js` draws the map and recap. `js/stats.js` connects the filters, playback and exports.
- `js/db.js` defines the Dexie schema. `js/sync.js` and `js/crypto.js` manage optional encrypted backups.
- `js/publish.js`, `js/csv-export.js` and `js/storage.js` handle exports and backup management.
- `sw.js` lists offline resources. Update the cache version when changing cached files.

Run `node --test` with a recent Node.js version. For timezone coverage run the suite with `TZ=America/Los_Angeles` and `TZ=Asia/Tokyo`. To check offline behavior, use a fresh browser profile, wait for service worker activation, switch to offline mode, reload and try editing a copy of a sample trip.

See [artwork notes](docs/artwork.md), [Lucide license](icons/Lucide-LICENSE.txt) and the [font licenses](assets/fonts/).

The offline Places view uses Leaflet 1.9.4 and album ZIPs use zip.js 2.8.11. License notices are included in js/vendor.
