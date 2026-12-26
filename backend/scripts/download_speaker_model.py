"""
Download the voice model for speaker labels (29 MB, once), and check that the file is the expected one.

    python -m scripts.download_speaker_model

The model is WeSpeaker's CAM++, trained on VoxCeleb, in the ONNX version published by sherpa-onnx.
"""
import hashlib
from pathlib import Path

import httpx
from app.core.config import settings

URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
    "wespeaker_en_voxceleb_CAM%2B%2B.onnx"
)
SHA256 = "00eddc01af58afef93d870df1138e41711619b4b7c1c505b48106ee003daa833"


def main() -> None:
    target = Path(settings.SPEAKER_MODEL_PATH)
    if target.is_file():
        print(f"Already installed: {target}")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part")
    digest = hashlib.sha256()
    print(f"Downloading {URL}")
    with httpx.stream("GET", URL, follow_redirects=True, timeout=60) as response, partial.open("wb") as file:
        response.raise_for_status()
        for chunk in response.iter_bytes():
            digest.update(chunk)
            file.write(chunk)
    if digest.hexdigest() != SHA256:
        partial.unlink()
        raise SystemExit("The downloaded file is not the expected one, so it was deleted.")
    partial.replace(target)
    print(f"Installed: {target}")


if __name__ == "__main__":
    main()
