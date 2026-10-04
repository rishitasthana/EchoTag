# EchoTag — Data Isolation & Security Architecture

EchoTag enforces strict multi-tenant boundary isolation across all audio recordings, transcripts, summaries, and action items:
1. **User Recording Isolation**: Each uploaded recording document carries `user_id` bound to the authenticated JWT identity.
2. **Orphan Exclusion**: Unowned recordings (null or missing `user_id`) are excluded from all query projections.
3. **Guest Session Protection**: Logged-out users receive an empty library list (0 recordings returned).
4. **Data Ownership Migration**: The `assign_orphan_recordings.py` script migrates legacy demo uploads into specific user profiles.
