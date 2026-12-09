"""PlayGate Desktop GUI (Phase 4) built with customtkinter."""

from __future__ import annotations

import re
import sys
import threading
from pathlib import Path
from tkinter import filedialog

import customtkinter as ctk
from PIL import Image

from app.config import (
    clear_saved_credentials,
    get_destination_folder,
    get_saved_credentials,
    set_destination_folder,
    set_saved_credentials,
)
from app.constants import APP_NAME, APPS_SCRIPT_URL, COLORS, LOGO_RELATIVE_PATH
from app.crypto import ActivationError, decrypt_and_extract_b64, request_activation
from app.fingerprint import get_device_fingerprint


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_SPINNER_FRAMES = ("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏")


def is_valid_email(email: str) -> bool:
    """Return True if email matches a standard user@domain.tld format."""
    return bool(_EMAIL_RE.match(email.strip()))


def resource_path(relative_path: str) -> Path:
    """Resolve asset paths for both local dev and PyInstaller/Nuitka bundles."""
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidate = Path(meipass) / "app" / relative_path
        if candidate.exists():
            return candidate
        return Path(meipass) / relative_path
    return Path(__file__).resolve().parent / relative_path


def load_logo_image(max_size: tuple[int, int]) -> ctk.CTkImage | None:
    """Load the PlayGate logo scaled cleanly within max_size, or return None."""
    logo_path = resource_path(LOGO_RELATIVE_PATH)
    if not logo_path.exists():
        return None
    try:
        with Image.open(logo_path) as img:
            copy = img.copy()
            copy.thumbnail(max_size, Image.Resampling.LANCZOS)
            return ctk.CTkImage(light_image=copy, dark_image=copy, size=copy.size)
    except OSError:
        return None


class PlayGateApp(ctk.CTk):
    """Two-screen PlayGate desktop application."""

    def __init__(self, endpoint_url: str = APPS_SCRIPT_URL) -> None:
        super().__init__()
        self.endpoint_url = endpoint_url
        self._session: dict[str, str] = {"email": "", "decrypt_key": "", "bundle_b64": ""}
        self._busy = False
        self._spinner_after_id: str | None = None
        self._spinner_idx = 0

        ctk.set_appearance_mode("light")
        self.title(APP_NAME)
        self.geometry("760x580")
        self.minsize(680, 540)
        self.configure(fg_color=COLORS["bg"])
        self.protocol("WM_DELETE_WINDOW", self._on_close)

        self._logo_lg = load_logo_image((72, 72))
        self._logo_sm = load_logo_image((32, 32))

        self._container = ctk.CTkFrame(self, fg_color="transparent")
        self._container.pack(fill="both", expand=True)

        self._show_login_view()

    def _clear_session(self) -> None:
        self._session = {"email": "", "decrypt_key": "", "bundle_b64": ""}

    def _clear_container(self) -> None:
        for child in self._container.winfo_children():
            child.destroy()

    def _on_close(self) -> None:
        self._clear_session()
        self.destroy()

    # ------------------------------------------------------------------
    # Screen 1: Login / Activation
    # ------------------------------------------------------------------
    def _show_login_view(self) -> None:
        self._clear_container()

        wrapper = ctk.CTkFrame(self._container, fg_color=COLORS["bg"])
        wrapper.pack(fill="both", expand=True)
        wrapper.grid_rowconfigure(0, weight=1)
        wrapper.grid_columnconfigure(0, weight=1)

        card = ctk.CTkFrame(
            wrapper,
            fg_color=COLORS["card"],
            corner_radius=12,
            border_width=1,
            border_color=COLORS["border"],
            width=420,
        )
        card.grid(row=0, column=0, padx=24, pady=24)
        card.grid_propagate(False)

        inner = ctk.CTkFrame(card, fg_color="transparent")
        inner.pack(fill="both", expand=True, padx=32, pady=28)

        if self._logo_lg:
            ctk.CTkLabel(inner, image=self._logo_lg, text="").pack(anchor="w", pady=(0, 12))

        ctk.CTkLabel(
            inner,
            text=f"Welcome to {APP_NAME}",
            font=ctk.CTkFont(size=22, weight="bold"),
            text_color=COLORS["text"],
        ).pack(anchor="w")

        ctk.CTkLabel(
            inner,
            text="Enter your email and activation key to unlock your files.",
            font=ctk.CTkFont(size=13),
            text_color=COLORS["text_muted"],
        ).pack(anchor="w", pady=(2, 18))

        ctk.CTkLabel(
            inner, text="Email", font=ctk.CTkFont(size=13, weight="bold"), text_color=COLORS["text"]
        ).pack(anchor="w", pady=(0, 4))
        self._email_entry = ctk.CTkEntry(
            inner,
            height=40,
            placeholder_text="you@gmail.com",
            border_color=COLORS["border"],
            fg_color="#FFFFFF",
            text_color=COLORS["text"],
        )
        self._email_entry.pack(fill="x", pady=(0, 2))
        self._email_entry.bind("<KeyRelease>", self._on_email_change)
        self._email_entry.bind("<FocusOut>", self._on_email_change)

        self._email_hint = ctk.CTkLabel(
            inner,
            text="",
            font=ctk.CTkFont(size=11),
            text_color=COLORS["text_muted"],
        )
        self._email_hint.pack(anchor="w", pady=(0, 8))

        ctk.CTkLabel(
            inner,
            text="Activation Key",
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=COLORS["text"],
        ).pack(anchor="w", pady=(0, 4))
        self._key_entry = ctk.CTkEntry(
            inner,
            height=40,
            placeholder_text="PG-XXXX-XXXX-XXXX",
            border_color=COLORS["border"],
            fg_color="#FFFFFF",
            text_color=COLORS["text"],
        )
        self._key_entry.pack(fill="x", pady=(0, 8))
        self._key_entry.bind("<Return>", lambda _e: self._on_login_click())

        self._saved_creds = get_saved_credentials()
        self._autofill_btn = ctk.CTkButton(
            inner,
            text="",
            height=26,
            corner_radius=6,
            font=ctk.CTkFont(size=12),
            fg_color=COLORS["purple_light"],
            hover_color=COLORS["border"],
            text_color=COLORS["purple"],
            command=self._apply_autofill,
        )

        self._remember_var = ctk.BooleanVar(value=True)
        self._remember_cb = ctk.CTkCheckBox(
            inner,
            text="Remember email & key on this PC",
            variable=self._remember_var,
            font=ctk.CTkFont(size=12),
            text_color=COLORS["text_muted"],
            fg_color=COLORS["purple"],
            hover_color=COLORS["purple_hover"],
            border_color=COLORS["border"],
            checkbox_width=18,
            checkbox_height=18,
        )
        self._remember_cb.pack(anchor="w", pady=(2, 8))

        self._login_error = ctk.CTkLabel(
            inner,
            text="",
            font=ctk.CTkFont(size=12),
            text_color=COLORS["danger"],
            wraplength=350,
            justify="left",
        )
        self._login_error.pack(anchor="w", pady=(0, 8))

        self._login_btn = ctk.CTkButton(
            inner,
            text="Sign In & Continue",
            height=40,
            corner_radius=6,
            font=ctk.CTkFont(size=14, weight="bold"),
            fg_color=COLORS["purple"],
            hover_color=COLORS["purple_hover"],
            text_color="#FFFFFF",
            command=self._on_login_click,
        )
        self._login_btn.pack(fill="x")

        self._login_progress = ctk.CTkProgressBar(
            inner,
            mode="indeterminate",
            height=6,
            progress_color=COLORS["purple"],
            fg_color=COLORS["purple_light"],
        )

        card.configure(height=505)
        if self._saved_creds:
            saved_email, saved_key = self._saved_creds
            self._email_entry.insert(0, saved_email)
            self._key_entry.insert(0, saved_key)
            self._on_email_change()
        self._email_entry.focus()

    def _apply_autofill(self) -> None:
        if not self._saved_creds or self._busy:
            return
        saved_email, saved_key = self._saved_creds
        self._email_entry.delete(0, "end")
        self._email_entry.insert(0, saved_email)
        self._key_entry.delete(0, "end")
        self._key_entry.insert(0, saved_key)
        self._autofill_btn.pack_forget()
        self._on_email_change()

    def _update_autofill_suggestion(self, typed_email: str) -> None:
        if not self._saved_creds:
            self._autofill_btn.pack_forget()
            return
        saved_email, saved_key = self._saved_creds
        cur_key = self._key_entry.get().strip().upper()
        already_filled = typed_email.lower() == saved_email and cur_key == saved_key
        if not already_filled and (not typed_email or saved_email.startswith(typed_email.lower())):
            self._autofill_btn.configure(text=f"Autofill saved: {saved_email}")
            self._autofill_btn.pack(anchor="w", before=self._remember_cb, pady=(0, 8))
        else:
            self._autofill_btn.pack_forget()

    def _on_email_change(self, _event: object | None = None) -> None:
        raw = self._email_entry.get().strip()
        self._update_autofill_suggestion(raw)
        if not raw:
            self._email_entry.configure(border_color=COLORS["border"])
            self._email_hint.configure(text="")
            return
        if is_valid_email(raw):
            self._email_entry.configure(border_color=COLORS["ok"])
            self._email_hint.configure(text="Valid email", text_color=COLORS["ok"])
        else:
            self._email_entry.configure(border_color=COLORS["danger"])
            self._email_hint.configure(
                text="Enter a valid email address", text_color=COLORS["danger"]
            )

    def _tick_login_spinner(self) -> None:
        if not self._busy:
            return
        frame = _SPINNER_FRAMES[self._spinner_idx % len(_SPINNER_FRAMES)]
        self._spinner_idx += 1
        self._login_btn.configure(text=f"{frame}  Verifying PC & Key...")
        self._spinner_after_id = self.after(90, self._tick_login_spinner)

    def _start_login_loader(self) -> None:
        self._busy = True
        self._spinner_idx = 0
        self._login_error.configure(text="")
        self._email_entry.configure(state="disabled")
        self._key_entry.configure(state="disabled")
        self._login_btn.configure(state="disabled")
        self._login_progress.pack(fill="x", pady=(10, 0))
        self._login_progress.start()
        self._tick_login_spinner()

    def _stop_login_loader(self) -> None:
        self._busy = False
        if self._spinner_after_id is not None:
            try:
                self.after_cancel(self._spinner_after_id)
            except ValueError:
                pass
            self._spinner_after_id = None
        if self._login_progress.winfo_exists():
            self._login_progress.stop()
            self._login_progress.pack_forget()
        if self._email_entry.winfo_exists():
            self._email_entry.configure(state="normal")
        if self._key_entry.winfo_exists():
            self._key_entry.configure(state="normal")
        if self._login_btn.winfo_exists():
            self._login_btn.configure(state="normal", text="Sign In & Continue")

    def _on_login_click(self) -> None:
        if self._busy:
            return
        email = self._email_entry.get().strip()
        key = self._key_entry.get().strip()
        if not email or not key:
            self._login_error.configure(text="Please enter both your email and activation key.")
            return
        if not is_valid_email(email):
            self._on_email_change()
            self._login_error.configure(text="Please enter a valid email address.")
            return

        self._start_login_loader()

        def worker() -> None:
            try:
                fp = get_device_fingerprint()
                decrypt_key, bundle_b64 = request_activation(
                    email=email,
                    key=key,
                    device_hash=fp,
                    endpoint_url=self.endpoint_url,
                )
            except (ActivationError, RuntimeError) as exc:
                self.after(0, lambda msg=str(exc): self._on_login_failed(msg))
                return
            self.after(
                0,
                lambda: self._on_login_success(
                    email.lower(), key.upper(), decrypt_key, bundle_b64
                ),
            )

        threading.Thread(target=worker, daemon=True).start()

    def _on_login_failed(self, message: str) -> None:
        self._stop_login_loader()
        self._login_error.configure(text=message)

    def _on_login_success(
        self, email: str, key: str, decrypt_key: str, bundle_b64: str
    ) -> None:
        self._stop_login_loader()
        if self._remember_var.get():
            set_saved_credentials(email, key)
        else:
            clear_saved_credentials()
        self._session = {
            "email": email,
            "decrypt_key": decrypt_key,
            "bundle_b64": bundle_b64,
        }
        self._show_delivery_view()

    # ------------------------------------------------------------------
    # Screen 2: Destination Folder & Extraction
    # ------------------------------------------------------------------
    def _show_delivery_view(self) -> None:
        self._clear_container()

        shell = ctk.CTkFrame(self._container, fg_color=COLORS["bg"])
        shell.pack(fill="both", expand=True)

        # Left Sidebar
        sidebar = ctk.CTkFrame(
            shell,
            width=220,
            corner_radius=0,
            fg_color=COLORS["card"],
            border_width=1,
            border_color=COLORS["border"],
        )
        sidebar.pack(side="left", fill="y")
        sidebar.pack_propagate(False)

        brand = ctk.CTkFrame(sidebar, fg_color="transparent")
        brand.pack(fill="x", padx=16, pady=(20, 16))
        if self._logo_sm:
            ctk.CTkLabel(brand, image=self._logo_sm, text="").pack(side="left", padx=(0, 8))
        ctk.CTkLabel(
            brand,
            text=APP_NAME,
            font=ctk.CTkFont(size=16, weight="bold"),
            text_color=COLORS["text"],
        ).pack(side="left")

        nav_pill = ctk.CTkFrame(sidebar, fg_color=COLORS["purple_light"], corner_radius=6)
        nav_pill.pack(fill="x", padx=12, pady=4)
        ctk.CTkLabel(
            nav_pill,
            text="File Delivery",
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=COLORS["purple"],
        ).pack(anchor="w", padx=12, pady=8)

        foot = ctk.CTkFrame(sidebar, fg_color="transparent")
        foot.pack(side="bottom", fill="x", padx=14, pady=16)

        ctk.CTkLabel(
            foot,
            text="Signed in as",
            font=ctk.CTkFont(size=11),
            text_color=COLORS["text_muted"],
        ).pack(anchor="w")
        ctk.CTkLabel(
            foot,
            text=self._session["email"],
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color=COLORS["text"],
            wraplength=188,
            justify="left",
        ).pack(anchor="w", pady=(0, 12))

        ctk.CTkButton(
            foot,
            text="Sign Out",
            height=36,
            corner_radius=6,
            fg_color="#FFFFFF",
            hover_color=COLORS["bg"],
            border_width=1,
            border_color=COLORS["border"],
            text_color=COLORS["text"],
            command=self._on_sign_out,
        ).pack(fill="x")

        # Main Content
        main_area = ctk.CTkFrame(shell, fg_color=COLORS["bg"])
        main_area.pack(side="left", fill="both", expand=True, padx=28, pady=24)

        ctk.CTkLabel(
            main_area,
            text="Extract Your Files",
            font=ctk.CTkFont(size=22, weight="bold"),
            text_color=COLORS["text"],
        ).pack(anchor="w")
        ctk.CTkLabel(
            main_area,
            text="This PC is verified. Choose where to extract your licensed files.",
            font=ctk.CTkFont(size=13),
            text_color=COLORS["text_muted"],
        ).pack(anchor="w", pady=(2, 20))

        card = ctk.CTkFrame(
            main_area,
            fg_color=COLORS["card"],
            corner_radius=10,
            border_width=1,
            border_color=COLORS["border"],
        )
        card.pack(fill="x")

        card_inner = ctk.CTkFrame(card, fg_color="transparent")
        card_inner.pack(fill="both", expand=True, padx=24, pady=22)

        ctk.CTkLabel(
            card_inner,
            text="Destination Folder",
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=COLORS["text"],
        ).pack(anchor="w")

        saved = get_destination_folder()
        self._folder_var = ctk.StringVar(value=saved or "No folder selected yet")
        ctk.CTkLabel(
            card_inner,
            textvariable=self._folder_var,
            font=ctk.CTkFont(size=13),
            text_color=COLORS["text_muted"],
            wraplength=440,
            justify="left",
        ).pack(anchor="w", pady=(4, 16))

        btn_row = ctk.CTkFrame(card_inner, fg_color="transparent")
        btn_row.pack(fill="x", pady=(0, 14))

        self._change_btn = ctk.CTkButton(
            btn_row,
            text="Change Folder" if saved else "Choose Folder",
            height=40,
            corner_radius=6,
            fg_color="#FFFFFF",
            hover_color=COLORS["bg"],
            border_width=1,
            border_color=COLORS["border"],
            text_color=COLORS["text"],
            command=self._on_choose_folder,
        )
        self._change_btn.pack(side="left", padx=(0, 10))

        self._extract_btn = ctk.CTkButton(
            btn_row,
            text="Extract Files",
            height=40,
            corner_radius=6,
            font=ctk.CTkFont(size=14, weight="bold"),
            fg_color=COLORS["purple"],
            hover_color=COLORS["purple_hover"],
            text_color="#FFFFFF",
            command=self._on_extract_click,
        )
        self._extract_btn.pack(side="left")

        self._progress = ctk.CTkProgressBar(
            card_inner,
            mode="indeterminate",
            progress_color=COLORS["purple"],
            fg_color=COLORS["purple_light"],
        )

        self._status_label = ctk.CTkLabel(
            card_inner,
            text="",
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=COLORS["ok"],
            wraplength=440,
            justify="left",
        )
        self._status_label.pack(anchor="w", pady=(4, 0))

    def _on_choose_folder(self) -> str | None:
        if self._busy:
            return None
        current = get_destination_folder()
        chosen = filedialog.askdirectory(
            title="Choose Destination Folder",
            initialdir=current if current and Path(current).exists() else None,
        )
        if chosen:
            set_destination_folder(chosen)
            self._folder_var.set(chosen)
            self._change_btn.configure(text="Change Folder")
            return chosen
        return None

    def _on_extract_click(self) -> None:
        if self._busy:
            return
        dest = get_destination_folder()
        if not dest:
            dest = self._on_choose_folder()
            if not dest:
                return

        self._busy = True
        self._extract_btn.configure(state="disabled", text="Extracting...")
        self._change_btn.configure(state="disabled")
        self._status_label.configure(text="", text_color=COLORS["ok"])
        self._progress.pack(fill="x", pady=(0, 10))
        self._progress.start()

        decrypt_key = self._session["decrypt_key"]
        bundle_b64 = self._session["bundle_b64"]

        def worker() -> None:
            try:
                count = decrypt_and_extract_b64(bundle_b64, decrypt_key, Path(dest))
            except (ActivationError, OSError) as exc:
                self.after(0, lambda msg=str(exc): self._on_extract_done(False, msg))
                return
            self.after(
                0,
                lambda: self._on_extract_done(
                    True, f"Extracted {count} file(s) into {dest}"
                ),
            )

        threading.Thread(target=worker, daemon=True).start()

    def _on_extract_done(self, ok: bool, message: str) -> None:
        self._busy = False
        self._progress.stop()
        self._progress.pack_forget()
        self._extract_btn.configure(state="normal", text="Extract Files")
        self._change_btn.configure(state="normal")
        self._status_label.configure(
            text=message,
            text_color=COLORS["ok"] if ok else COLORS["danger"],
        )

    def _on_sign_out(self) -> None:
        if self._busy:
            return
        self._clear_session()
        self._show_login_view()


def main() -> None:
    app = PlayGateApp()
    app.mainloop()


if __name__ == "__main__":
    main()
