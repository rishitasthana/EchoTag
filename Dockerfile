# ============================================================
# EchoTag — Multi-stage production Dockerfile (Hardened Non-Root)
# ============================================================
# Builds the FastAPI backend + React frontend into a single
# container running as unprivileged user `echotag` with all
# offline ML models pre-cached & revision-pinned.

# ── Stage 1: Build frontend ──────────────────────────────────
FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS frontend-build

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --production=false
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Python runtime ──────────────────────────────────
FROM python:3.11-slim@sha256:7032841967d07aa3353905945dc186901c89b6b319c61425f4439f677a4a8a34 AS runtime

ENV HF_HOME=/opt/hf_cache \
    NLTK_DATA=/opt/nltk_data \
    PYTHONPATH=/app \
    PYTHONUNBUFFERED=1 \
    WHISPER_DEVICE=cpu \
    WHISPER_COMPUTE_TYPE=int8

# Install ffmpeg (required for audio normalisation, thumbnails, and highlight clips)
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/* && \
    mkdir -p /opt/hf_cache /opt/nltk_data

WORKDIR /app

# Install Python dependencies
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt

# Pre-cache NLTK tokenizers + pinned Whisper, MiniLM, and DistilBART models into /opt/*
RUN python -c "import nltk; nltk.download('punkt_tab', download_dir='/opt/nltk_data', quiet=True); nltk.download('punkt', download_dir='/opt/nltk_data', quiet=True)" && \
    HF_HUB_DISABLE_XET=1 python -c "\
import os, pathlib, shutil; \
from huggingface_hub import snapshot_download; \
from faster_whisper import WhisperModel; \
from sentence_transformers import SentenceTransformer; \
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer; \
PINNED = [ \
    ('Systran/faster-whisper-tiny', 'd90ca5fe260221311c53c58e660288d3deb8d356'), \
    ('Systran/faster-whisper-base', 'ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66'), \
    ('Systran/faster-whisper-small', '536b0662742c02347bc0e980a01041f333bce120'), \
    ('sentence-transformers/all-MiniLM-L6-v2', '1110a243fdf4706b3f48f1d95db1a4f5529b4d41'), \
]; \
hub = pathlib.Path('/opt/hf_cache/hub'); \
[snapshot_download(repo_id=repo, revision=rev) for repo, rev in PINNED]; \
[(lambda p: (p.parent.mkdir(parents=True, exist_ok=True), p.write_text(rev)))(hub / f'models--{repo.replace(\"/\", \"--\")}' / 'refs' / 'main') for repo, rev in PINNED]; \
bart_main = 'a4f8f3ea906ed274767e9906dbaede7531d660ff'; \
bart_safe = 'e9f0c28b06171c3fc52cd02cc8481cb7350fd32e'; \
p_cfg = pathlib.Path(snapshot_download('sshleifer/distilbart-cnn-12-6', revision=bart_main, ignore_patterns=['*.bin', '*.h5', '*.ot', '*.msgpack'])); \
p_sf = pathlib.Path(snapshot_download('sshleifer/distilbart-cnn-12-6', revision=bart_safe)); \
shutil.copy2(p_sf / 'model.safetensors', p_cfg / 'model.safetensors'); \
bart_refs = hub / 'models--sshleifer--distilbart-cnn-12-6' / 'refs'; \
(bart_refs / 'refs' / 'pr').mkdir(parents=True, exist_ok=True); \
(bart_refs / 'main').write_text(bart_main); \
(bart_refs / 'refs' / 'pr' / '29').write_text(bart_safe); \
os.environ['HF_HUB_OFFLINE'] = '1'; \
os.environ['TRANSFORMERS_OFFLINE'] = '1'; \
[WhisperModel(sz, device='cpu', compute_type='int8', local_files_only=True) for sz in ('tiny', 'base', 'small')]; \
SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2', local_files_only=True); \
AutoTokenizer.from_pretrained('sshleifer/distilbart-cnn-12-6', local_files_only=True); \
AutoModelForSeq2SeqLM.from_pretrained('sshleifer/distilbart-cnn-12-6', local_files_only=True); \
print('All pinned safetensors models pre-cached and verified offline.')"

# Create unprivileged service user before copying source
RUN groupadd -r echotag && useradd -r -g echotag -d /app -s /sbin/nologin echotag

# Copy backend source & built frontend assets
COPY backend/ ./
# Voice model for speaker labels
RUN python -m scripts.download_speaker_model
COPY --from=frontend-build /app/frontend/dist ./static

RUN mkdir -p uploads watch_dir /opt/hf_cache/hub/.locks && \
    chown -R echotag:echotag /app && \
    chown echotag:echotag /opt/hf_cache/hub/.locks && \
    chmod 775 /opt/hf_cache/hub/.locks

ENV MONGO_URI=mongodb://mongodb:27017 \
    REDIS_URL=redis://redis:6379/0 \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"]

USER echotag

# Default: run the API server
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
