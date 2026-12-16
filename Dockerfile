# ============================================================
# EchoTag — Multi-stage production Dockerfile
# ============================================================
# Builds the FastAPI backend + React frontend into a single
# container with all offline ML models pre-cached & revision-pinned.

# ── Stage 1: Build frontend ──────────────────────────────────
FROM node:20-alpine AS frontend-build

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --production=false
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Python runtime ──────────────────────────────────
FROM python:3.11-slim AS runtime

# Install ffmpeg (required for audio normalisation, thumbnails, and highlight clips)
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt

# Pre-cache NLTK tokenizers + pinned Whisper, MiniLM, and DistilBART models for offline execution
RUN python -c "import nltk; nltk.download('punkt_tab', quiet=True); nltk.download('punkt', quiet=True)" && \
    python -c "\
import os, pathlib; \
from huggingface_hub import snapshot_download; \
from faster_whisper import WhisperModel; \
from sentence_transformers import SentenceTransformer; \
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer; \
PINNED = [ \
    ('Systran/faster-whisper-tiny', 'd90ca5fe260221311c53c58e660288d3deb8d356'), \
    ('Systran/faster-whisper-base', 'ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66'), \
    ('Systran/faster-whisper-small', '536b0662742c02347bc0e980a01041f333bce120'), \
    ('sentence-transformers/all-MiniLM-L6-v2', '1110a243fdf4706b3f48f1d95db1a4f5529b4d41'), \
    ('sshleifer/distilbart-cnn-12-6', 'a4f8f3ea906ed274767e9906dbaede7531d660ff'), \
]; \
hub = pathlib.Path.home() / '.cache' / 'huggingface' / 'hub'; \
[snapshot_download(repo_id=repo, revision=rev) for repo, rev in PINNED]; \
[(lambda p: (p.parent.mkdir(parents=True, exist_ok=True), p.write_text(rev)))(hub / f'models--{repo.replace(\"/\", \"--\")}' / 'refs' / 'main') for repo, rev in PINNED]; \
os.environ['HF_HUB_OFFLINE'] = '1'; \
os.environ['TRANSFORMERS_OFFLINE'] = '1'; \
[WhisperModel(sz, device='cpu', compute_type='int8', local_files_only=True) for sz in ('tiny', 'base', 'small')]; \
SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2', local_files_only=True); \
AutoTokenizer.from_pretrained('sshleifer/distilbart-cnn-12-6', local_files_only=True); \
AutoModelForSeq2SeqLM.from_pretrained('sshleifer/distilbart-cnn-12-6', local_files_only=True); \
print('All pinned models pre-cached and verified offline.')"

# Copy backend source
COPY backend/ ./

# Copy built frontend into static serving directory
COPY --from=frontend-build /app/frontend/dist ./static

# Create uploads directory
RUN mkdir -p uploads

# Environment defaults (offline-first by default at runtime)
ENV PYTHONPATH=/app
ENV MONGO_URI=mongodb://mongodb:27017
ENV REDIS_URL=redis://redis:6379/0
ENV WHISPER_DEVICE=cpu
ENV WHISPER_COMPUTE_TYPE=int8
ENV HF_HUB_OFFLINE=1
ENV TRANSFORMERS_OFFLINE=1

EXPOSE 8000

# Default: run the API server
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
