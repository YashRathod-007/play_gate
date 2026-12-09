"""Windows hardware fingerprinting for 1-PC key locking."""

from __future__ import annotations

import hashlib
import subprocess
import sys

if sys.platform == "win32":
    import winreg


def _read_machine_guid() -> str:
    """Read the Windows MachineGuid from the 64-bit registry view."""
    if sys.platform != "win32":
        return ""
    try:
        access = winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0)
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Cryptography",
            0,
            access,
        ) as key:
            value, _ = winreg.QueryValueEx(key, "MachineGuid")
            return str(value).strip()
    except OSError:
        return ""


def _read_board_uuid() -> str:
    """Read the motherboard/system UUID via PowerShell CIM (Win 10/11 safe)."""
    if sys.platform != "win32":
        return ""
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        result = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-CimInstance -ClassName Win32_ComputerSystemProduct).UUID",
            ],
            capture_output=True,
            text=True,
            timeout=8,
            creationflags=creationflags,
        )
        if result.returncode == 0:
            uuid_val = result.stdout.strip()
            # Ignore generic placeholder UUIDs sometimes set by OEMs
            if uuid_val and uuid_val.upper() not in {
                "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
                "00000000-0000-0000-0000-000000000000",
            }:
                return uuid_val
    except (OSError, subprocess.SubprocessError):
        pass
    return ""


def get_device_fingerprint() -> str:
    """Return a consistent SHA-256 hex digest identifying this Windows PC."""
    machine_guid = _read_machine_guid()
    board_uuid = _read_board_uuid()

    if not machine_guid and not board_uuid:
        raise RuntimeError("Unable to read Windows hardware identifiers for device lock.")

    raw_identity = f"playgate|{machine_guid}|{board_uuid}"
    return hashlib.sha256(raw_identity.encode("utf-8")).hexdigest()
