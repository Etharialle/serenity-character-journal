# Serenity Character Journal

A lightweight WoW Forever addon, a dependency-free Python SavedVariables watcher, and a static GitHub Pages dashboard.

## Install locally

From PowerShell run `./Install-CharacterJournal.ps1`. It installs only the SerenityCharacterJournal addon, starts a user-level watcher, and registers it at Windows login. Open WoW Forever, enable the addon, enter a character and run `/reload` or log out normally. The game writes SavedVariables to disk; the watcher refreshes `docs/data/characters.json` within a few seconds. A crash or forced kill is not a reliable SavedVariables flush.

Preview: `python -m http.server 8788 --bind 127.0.0.1 --directory docs`, then open http://127.0.0.1:8788/. Do not expose the local HTTP server publicly. One-shot sync: `python sync.py`; continuous sync: `python sync.py --watch`. Logs are in .local when installed. Stop watcher / disable login startup: `./Stop-CharacterJournal.ps1`. Game data, addon files and local JSON are preserved.

## GitHub Pages publishing (explicit opt-in)

The local data is ignored by Git until explicitly published. A public GitHub Pages site exposes character names, realm, equipment, talents and exact quest progression to anyone. Git history can retain older gear and quest snapshots. Account IDs, GUIDs, credentials and filesystem paths are not included. Only enable if comfortable with this visibility. A dedicated repository and valid GitHub authentication are required. Configure Pages from main /docs. After the initial code-only commit, run `./Install-CharacterJournal.ps1 -Publish -Remote https://github.com/OWNER/REPO.git` to opt into automatic pushes. The watcher only stages the designated character JSON and refuses unrelated staged changes or a mismatched origin. Existing git credentials are used; no tokens belong in this project.

## Data scope

Completed quest IDs come from the client API and include all IDs it returns, rather than only journal dungeon quests. Completed names are best effort dependent on available game metadata; unknown names retain their quest IDs. Active quests include objectives and completion state. Gear item details or talent data may be unavailable until client data has loaded; the coverage flags document missing API data. Quest completion history may exclude repeatable quests or historical progress not returned by the server. Exported snapshots are per character, retained across logouts and aggregated across the selected Forever installation. Each character needs to log in with the addon at least once. No game memory reading, automation of gameplay, or network access from the addon itself.

Run tests with `python -m unittest discover -s tests -v`.

### Equipment and talent icons

The static dashboard resolves the exported numeric game texture IDs using `docs/data/icon-index.json`, a compact filename lookup derived from the public [wowdev/wow-listfile interface index](https://github.com/wowdev/wow-listfile/blob/master/parts/interface.csv). Image pixels are not copied or hosted in this repository. The browser displays Blizzard's publicly hosted icon render when available, with a Wowhead CDN fallback and a letter placeholder if neither image is available. Only these two fixed image hosts and validated local asset paths are allowed; the image requests have no referrer. All game artwork belongs to its respective owners.

To update the index, download the interface CSV from the source above and run `python build_icon_index.py path/to/interface.csv`. Existing numeric IDs, valid client icon paths, and missing icon IDs are supported.

### Attunements and access keys

The Attunements & keys section derives quest progress from each character's recorded completed quest IDs and active quest log. It filters faction-specific chains, displays level and prerequisite gates, and treats alternative quest IDs as a single step. Optional introductions are excluded from the required-step denominator. The catalog records the Forever-specific Onyxia and Dalaran chains, dungeon keys/shortcuts, and unannounced legacy raid quest data separately; see the source links in `docs/data/attunements.json`. No raid readiness is inferred from an unannounced chain or from completion of a quest when the key itself has not been observed.

Addon 1.0.6 records only a fixed allowlist of access-key item counts from the character's carried inventory, never the rest of their bags or bank. Older snapshots remain valid; they show quest progression with key ownership unavailable. The section updates with the existing public export flow.
