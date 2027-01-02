# Music database design

The existing gcc-database schema stores folder references, track metadata and playlists in version 6. Version 8 adds music_activity keyed by provider and track ID, with favorite, play count and last-played timestamp. Migration is transactional.

The existing music command uses gaming_ocd.sqlite3 in the application-local data directory. The game database uses gaming-ocd.sqlite3. Consolidation requires a tested migration preserving playlist IDs and existing data.

Paths are stored by reference. Folder scans restrict traversal to the selected canonical root and reuse unchanged metadata.
