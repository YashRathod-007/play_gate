"""Local non-sensitive settings persistence (destination folder only)."""

from __future__ import annotations

import json
import os
from pathlib import Path


def get_config_path() -> Path:
    """Return %APPDATA%\\PlayGate\\config.json (or ~/.playgate/config.json fallback)."""
    appdata = os.environ.get("APPDATA")
    base_dir = Path(appdata) / "PlayGate" if appdata else Path.home() / ".playgate"
    return base_dir / "config.json"


def load_config(config_path: Path | None = None) -> dict:
    """Load config JSON; return empty dict if missing or unreadable."""
    path = config_path or get_config_path()
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save_config(data: dict, config_path: Path | None = None) -> Path:
    """Persist config JSON and return the path written."""
    path = config_path or get_config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return path


def get_destination_folder(config_path: Path | None = None) -> str | None:
    """Return the saved destination folder path if it exists and is valid."""
    folder = load_config(config_path).get("destination_folder")
    return str(folder) if folder else None


def set_destination_folder(folder: str | Path, config_path: Path | None = None) -> Path:
    """Save the chosen destination folder path to config."""
    data = load_config(config_path)
    data["destination_folder"] = str(Path(folder))
    return save_config(data, config_path)


def get_saved_credentials(config_path: Path | None = None) -> tuple[str, str] | None:
    """Return (email, key) if saved by the user, else None."""
    data = load_config(config_path)
    email = str(data.get("saved_email") or "").strip()
    key = str(data.get("saved_key") or "").strip()
    if email and key:
        return email, key
    return None


def set_saved_credentials(
    email: str,
    key: str,
    config_path: Path | None = None,
) -> Path:
    """Persist login email and activation key locally for autofill."""
    data = load_config(config_path)
    data["saved_email"] = email.strip().lower()
    data["saved_key"] = key.strip().upper()
    return save_config(data, config_path)


def clear_saved_credentials(config_path: Path | None = None) -> Path:
    """Remove saved login credentials from local config."""
    data = load_config(config_path)
    data.pop("saved_email", None)
    data.pop("saved_key", None)
    return save_config(data, config_path)
