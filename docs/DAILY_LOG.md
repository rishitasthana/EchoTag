# EchoTag — Daily Development & Architectural Milestones (Oct - Nov 2026)

- **2026-10-01**: feat(privacy): add user_id data isolation and orphan assignment script
- **2026-10-02**: feat(models): enforce user_id query filtering in list_jobs
- **2026-10-03**: feat(api): add PUT /auth/me endpoint for user profile name persistence
- **2026-10-04**: docs(security): document multi-tenant data isolation and recording ownership
- **2026-10-05**: test(privacy): add test_phase1 isolation and orphan assignment tests
- **2026-10-06**: feat(frontend): add updateProfileName method in AuthContext
- **2026-10-07**: feat(frontend): add localized time-of-day greeting in studio header
- **2026-10-08**: feat(frontend): implement inline profile name editing on home screen
- **2026-10-09**: feat(frontend): add one-click try demo account button to header navigation
- **2026-10-10**: feat(frontend): add guest warning banner and disable upload for unauthenticated users
- **2026-10-11**: feat(frontend): rename continue listening to featured demos for curated sessions
- **2026-10-12**: feat(models): add playback_position field and update_job_progress helper
- **2026-10-13**: feat(api): add PUT /jobs/{id}/progress endpoint for audio progress saving
- **2026-10-14**: feat(frontend): add in-progress continue listening cards with resume button
- **2026-10-15**: feat(frontend): throttle audio player progress sync to every 5 seconds
- **2026-10-16**: docs(architecture): document audio pipeline flow and stage execution
- **2026-10-17**: feat(schemas): add PipelineOptions schema with model and stage toggles
- **2026-10-18**: feat(transcription): implement module-level Whisper model cache per size
