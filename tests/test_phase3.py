"""Local development & scenario tests for Phase 3 core client modules."""

from __future__ import annotations

import base64
import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

from cryptography.fernet import Fernet

from app.config import get_destination_folder, set_destination_folder
from app.crypto import ActivationError, activate_and_deliver, decrypt_and_extract_b64
from app.fingerprint import get_device_fingerprint


def _make_encrypted_b64(files: dict[str, bytes]) -> tuple[str, str]:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    key = Fernet.generate_key()
    enc = Fernet(key).encrypt(buf.getvalue())
    return key.decode("utf-8"), base64.b64encode(enc).decode("ascii")


class Phase3Tests(unittest.TestCase):
    def test_fingerprint_is_consistent_sha256(self) -> None:
        fp1 = get_device_fingerprint()
        fp2 = get_device_fingerprint()
        self.assertEqual(len(fp1), 64)
        self.assertEqual(fp1, fp2)

    def test_config_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg = Path(tmp) / "config.json"
            self.assertIsNone(get_destination_folder(cfg))
            set_destination_folder(r"C:\Games\PlayGateTest", cfg)
            self.assertEqual(get_destination_folder(cfg), r"C:\Games\PlayGateTest")

    def test_decrypt_and_extract_success(self) -> None:
        key, b64 = _make_encrypted_b64({"readme.txt": b"hello", "sub/a.bin": b"\x01\x02"})
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "out"
            count = decrypt_and_extract_b64(b64, key, dest)
            self.assertEqual(count, 2)
            self.assertEqual((dest / "readme.txt").read_bytes(), b"hello")
            self.assertEqual((dest / "sub" / "a.bin").read_bytes(), b"\x01\x02")

    def test_decrypt_rejects_wrong_key(self) -> None:
        _, b64 = _make_encrypted_b64({"readme.txt": b"hello"})
        wrong_key = Fernet.generate_key().decode("utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ActivationError):
                decrypt_and_extract_b64(b64, wrong_key, Path(tmp) / "out")

    def test_decrypt_blocks_zip_slip(self) -> None:
        key, b64 = _make_encrypted_b64({"../../evil.txt": b"bad"})
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ActivationError):
                decrypt_and_extract_b64(b64, key, Path(tmp) / "out")

    @patch("app.crypto.requests.post")
    def test_activate_and_deliver_device_lock_scenarios(self, mock_post: MagicMock) -> None:
        key, b64 = _make_encrypted_b64({"file.txt": b"ok"})
        bound_device: str | None = None

        def fake_post(url, json, timeout, allow_redirects):
            nonlocal bound_device
            resp = MagicMock()
            resp.status_code = 200
            dev = json["device_hash"]
            if bound_device is None:
                bound_device = dev
                resp.json.return_value = {"ok": True, "decrypt_key": key, "bundle_b64": b64}
            elif bound_device == dev:
                resp.json.return_value = {"ok": True, "decrypt_key": key, "bundle_b64": b64}
            else:
                resp.json.return_value = {
                    "ok": False,
                    "error": "Key is already locked to another PC.",
                }
            return resp

        mock_post.side_effect = fake_post

        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "delivered"
            # PC 1 first login -> binds and extracts
            count = activate_and_deliver(
                "user@example.com", "PG-AAAA-BBBB-CCCC", dest, "https://example.invalid",
                device_hash="dev-pc-1",
            )
            self.assertEqual(count, 1)
            self.assertEqual((dest / "file.txt").read_bytes(), b"ok")

            # PC 2 with same key -> rejected
            with self.assertRaisesRegex(ActivationError, "locked to another PC"):
                activate_and_deliver(
                    "user@example.com", "PG-AAAA-BBBB-CCCC", dest, "https://example.invalid",
                    device_hash="dev-pc-2",
                )


if __name__ == "__main__":
    unittest.main()
