# 2-Hour Duration Ceiling Guard

Audio duration exceeding 14400s (4 hours, set by `MAX_DURATION_S`) raises `AudioTooLongError`, setting job status='failed' with explicit stage detail.
