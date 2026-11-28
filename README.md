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
