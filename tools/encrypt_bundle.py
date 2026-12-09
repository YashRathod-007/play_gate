"""Owner-side tool to zip and Fernet-encrypt a content folder into bundle.enc."""

from __future__ import annotations

import argparse
import io
import sys
import zipfile
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken


def zip_folder_to_bytes(source_dir: Path) -> tuple[bytes, int]:
    """Zip all files inside source_dir into an in-memory buffer.

    Returns (zip_bytes, file_count).
    """
    if not source_dir.exists() or not source_dir.is_dir():
        raise ValueError(f"Source folder does not exist or is not a directory: {source_dir}")

    buffer = io.BytesIO()
    file_count = 0

    with zipfile.ZipFile(buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(source_dir.rglob("*")):
            if file_path.is_file():
                arcname = file_path.relative_to(source_dir).as_posix()
                zf.write(file_path, arcname=arcname)
                file_count += 1

    if file_count == 0:
        raise ValueError(f"Source folder is empty: {source_dir}")

    return buffer.getvalue(), file_count


def load_zip_bytes(source: Path) -> tuple[bytes, int]:
    """Return (zip_bytes, file_count) from either a folder or an existing .zip file."""
    if source.is_file() and source.suffix.lower() == ".zip":
        zip_bytes = source.read_bytes()
        with zipfile.ZipFile(io.BytesIO(zip_bytes), mode="r") as zf:
            file_count = sum(1 for m in zf.infolist() if not m.is_dir())
        if file_count == 0:
            raise ValueError(f"Zip file contains no files: {source}")
        return zip_bytes, file_count

    return zip_folder_to_bytes(source)


def encrypt_folder(
    source_dir: Path,
    output_file: Path,
    key: str | None = None,
) -> tuple[str, int, int]:
    """Zip (if needed) and Fernet-encrypt source_dir (folder or .zip) into output_file.

    Generates a new Fernet key if key is None.
    Returns (key_str, file_count, encrypted_byte_size).
    """
    zip_bytes, file_count = load_zip_bytes(source_dir)

    key_bytes = key.encode("utf-8") if key else Fernet.generate_key()
    fernet = Fernet(key_bytes)
    encrypted_bytes = fernet.encrypt(zip_bytes)

    output_file.parent.mkdir(parents=True, exist_ok=True)
    output_file.write_bytes(encrypted_bytes)

    return key_bytes.decode("utf-8"), file_count, len(encrypted_bytes)


def decrypt_bundle(enc_file: Path, dest_dir: Path, key: str) -> int:
    """Decrypt enc_file using key and safely extract its contents into dest_dir.

    Returns the number of extracted files.
    """
    if not enc_file.exists() or not enc_file.is_file():
        raise ValueError(f"Encrypted bundle not found: {enc_file}")

    fernet = Fernet(key.encode("utf-8"))
    try:
        zip_bytes = fernet.decrypt(enc_file.read_bytes())
    except InvalidToken as exc:
        raise ValueError("Decryption failed: invalid DECRYPT_KEY or corrupted bundle.") from exc

    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_root = dest_dir.resolve()
    extracted = 0

    with zipfile.ZipFile(io.BytesIO(zip_bytes), mode="r") as zf:
        for member in zf.infolist():
            target_path = (dest_root / member.filename).resolve()
            if not target_path.is_relative_to(dest_root):
                raise ValueError(f"Unsafe zip entry path detected: {member.filename}")
            if member.is_dir():
                target_path.mkdir(parents=True, exist_ok=True)
            else:
                target_path.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member, "r") as src, open(target_path, "wb") as dst:
                    dst.write(src.read())
                extracted += 1

    return extracted


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Zip and Fernet-encrypt a folder for PlayGate delivery."
    )
    parser.add_argument(
        "source",
        type=Path,
        help="Path to the source folder (or .enc file when --decrypt is used).",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=Path("bundle.enc"),
        help="Output encrypted file path (or destination folder when --decrypt is used).",
    )
    parser.add_argument(
        "-k",
        "--key",
        type=str,
        default=None,
        help="Optional existing Fernet key (required when --decrypt is used).",
    )
    parser.add_argument(
        "--decrypt",
        action="store_true",
        help="Decrypt an existing .enc bundle into --output folder to verify contents.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)

    if args.decrypt:
        if not args.key:
            print("Error: --key is required with --decrypt.", file=sys.stderr)
            return 1
        count = decrypt_bundle(args.source, args.output, args.key)
        print(f"Decrypted {count} file(s) into: {args.output.resolve()}")
        return 0

    key_str, file_count, size_bytes = encrypt_folder(args.source, args.output, args.key)
    print(f"Encrypted {file_count} file(s) -> {args.output.resolve()} ({size_bytes} bytes)")
    print(f"DECRYPT_KEY (copy this into Google Apps Script):\n{key_str}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
