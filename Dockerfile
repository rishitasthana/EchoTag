# ============================================================
# EchoTag — Multi-stage production Dockerfile
# ============================================================
# Builds the FastAPI backend + React frontend into a single
# container. The Celery worker should run as a separate service
# using the same image with a different entrypoint.
#
# Build:
#   docker build -t echotag .
#
# Run API server:
#   docker run -p 8000:8000 echotag
#
# Run Celery worker:
#   docker run echotag celery -A app.worker.celery_app worker --loglevel=info
# ============================================================

# ── Stage 1: Build frontend ──────────────────────────────────
FROM node:20-alpine AS frontend-build

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --production=false
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Python runtime ──────────────────────────────────
FROM python:3.11-slim AS runtime

# Install ffmpeg (required for audio normalisation and highlight clips)
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt

# Download NLTK data
RUN python -c "import nltk; nltk.download('punkt_tab', quiet=True); nltk.download('punkt', quiet=True)"

# Copy backend source
COPY backend/ ./

# Copy built frontend into static serving directory
COPY --from=frontend-build /app/frontend/dist ./static

# Create uploads directory
RUN mkdir -p uploads

# Environment defaults (override at runtime)
ENV PYTHONPATH=/app
ENV MONGO_URI=mongodb://mongodb:27017
ENV REDIS_URL=redis://redis:6379/0
ENV WHISPER_DEVICE=cpu
ENV WHISPER_COMPUTE_TYPE=int8

EXPOSE 8000

# Default: run the API server
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
