# Playback Position Synchronization
EchoTag tracks user playback position in seconds (`playback_position: float`), saved via `PUT /jobs/{id}/progress` throttled to every 5 seconds.
