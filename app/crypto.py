"""Backend activation, Base64 bundle decoding, Fernet decryption, and safe extraction."""

from __future__ import annotations

import base64
import binascii
import io
import zipfile
from pathlib import Path

import requests
from cryptography.fernet import Fernet, InvalidToken

from app.fingerprint import get_device_fingerprint


class ActivationError(Exception):
    """Raised when backend validation, download, or decryption fails."""


def request_activation(
    email: str,
    key: str,
    device_hash: str,
    endpoint_url: str,
    timeout: int = 60,
) -> tuple[str, str]:
    """Validate email, key, and device_hash with the backend.

    Returns (decrypt_key, bundle_b64).
    """
    payload = {
        "action": "activate",
        "email": email.strip().lower(),
        "key": key.strip().upper(),
        "device_hash": device_hash.strip(),
    }
    if not payload["email"] or not payload["key"]:
        raise ActivationError("Please enter both your email and activation key.")

    try:
        response = requests.post(
            endpoint_url,
            json=payload,
            timeout=timeout,
            allow_redirects=True,
        )
    except requests.Timeout as exc:
        raise ActivationError("Connection timed out. Please try again.") from exc
    except requests.RequestException as exc:
        raise ActivationError(f"Network error: {exc}") from exc

    if response.status_code >= 400:
        raise ActivationError(f"Server returned HTTP {response.status_code}.")

    try:
        data = response.json()
    except ValueError as exc:
        raise ActivationError("Invalid response from server.") from exc

    if not data.get("ok"):
        raise ActivationError(data.get("error") or "Activation rejected by server.")

    decrypt_key = data.get("decrypt_key")
    bundle_b64 = data.get("bundle_b64")
    if not decrypt_key or not bundle_b64:
        raise ActivationError("Server response is missing bundle data.")

    return str(decrypt_key), str(bundle_b64)


def decrypt_and_extract_b64(bundle_b64: str, decrypt_key: str, dest_dir: Path) -> int:
    """Decode Base64 bundle, Fernet-decrypt in memory, and extract safely to dest_dir.

    Returns the number of extracted files.
    """
    encrypted_bytes = b""
    zip_bytes = b""
    try:
        try:
            encrypted_bytes = base64.b64decode(bundle_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ActivationError("Corrupted bundle payload received from server.") from exc

        try:
            fernet = Fernet(decrypt_key.encode("utf-8"))
            zip_bytes = fernet.decrypt(encrypted_bytes)
        except (InvalidToken, ValueError) as exc:
            raise ActivationError("Decryption failed: invalid key or corrupted bundle.") from exc

        dest_dir.mkdir(parents=True, exist_ok=True)
        dest_root = dest_dir.resolve()
        extracted = 0

        try:
            with zipfile.ZipFile(io.BytesIO(zip_bytes), mode="r") as zf:
                for member in zf.infolist():
                    target_path = (dest_root / member.filename).resolve()
                    if not target_path.is_relative_to(dest_root):
                        raise ActivationError(f"Blocked unsafe path in archive: {member.filename}")
                    if member.is_dir():
                        target_path.mkdir(parents=True, exist_ok=True)
                    else:
                        target_path.parent.mkdir(parents=True, exist_ok=True)
                        with zf.open(member, "r") as src, open(target_path, "wb") as dst:
                            dst.write(src.read())
                        extracted += 1
        except zipfile.BadZipFile as exc:
            raise ActivationError("Decrypted archive is not a valid ZIP file.") from exc

        return extracted
    finally:
        encrypted_bytes = b""
        zip_bytes = b""


def activate_and_deliver(
    email: str,
    key: str,
    dest_dir: str | Path,
    endpoint_url: str,
    device_hash: str | None = None,
) -> int:
    """Full client delivery flow: fingerprint -> validate -> decrypt -> extract.

    Pass device_hash only in automated dev/test scripts; normal runs compute it
    from the local Windows hardware.
    """
    hw_hash = device_hash or get_device_fingerprint()
    decrypt_key, bundle_b64 = request_activation(
        email=email,
        key=key,
        device_hash=hw_hash,
        endpoint_url=endpoint_url,
    )
    return decrypt_and_extract_b64(bundle_b64, decrypt_key, Path(dest_dir))
