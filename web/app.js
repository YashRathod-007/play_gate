(() => {
  const cfg = window.PLAYGATE_CONFIG || {};
  const $ = (s) => document.querySelector(s);

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = cfg.VERSION || "v1.0.0";
  });
  document.querySelectorAll("[data-size]").forEach((el) => {
    el.textContent = cfg.EXE_SIZE_MB || "23.91 MB";
  });
  document.querySelectorAll("[data-version-size]").forEach((el) => {
    el.textContent = `${cfg.VERSION || "v1.0.0"} • ${cfg.EXE_SIZE_MB || "23.91 MB"}`;
  });

  $("#exe-sha256").textContent = cfg.EXE_SHA256 || "";
  $("#download-btn").href = cfg.DOWNLOAD_URL || "#";

  const emailInput = $("#buyer-email");
  const emailHint = $("#email-hint");

  function validateEmailField() {
    const val = emailInput.value.trim();
    emailInput.classList.remove("is-valid", "is-invalid");
    emailHint.className = "field-hint";
    if (!val) {
      emailHint.textContent = "";
      return false;
    }
    if (EMAIL_RE.test(val)) {
      emailInput.classList.add("is-valid");
      emailHint.classList.add("ok");
      emailHint.textContent = "Valid email";
      return true;
    }
    emailInput.classList.add("is-invalid");
    emailHint.classList.add("err");
    emailHint.textContent = "Enter a valid email address";
    return false;
  }

  emailInput.addEventListener("input", validateEmailField);

  async function postToBackend(payload) {
    if (!cfg.APPS_SCRIPT_URL) {
      throw new Error("Backend URL is not configured.");
    }
    const res = await fetch(cfg.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Request failed. Please try again.");
    }
    return data;
  }

  function showFeedback(el, isOk, text) {
    el.hidden = false;
    el.className = `feedback ${isOk ? "ok" : "err"}`;
    el.textContent = text;
  }

  $("#order-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const feedback = $("#order-feedback");
    feedback.hidden = true;

    if (!validateEmailField()) {
      showFeedback(feedback, false, "Please enter a valid email address.");
      return;
    }

    const submitBtn = $("#order-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting Request...";

    const email = emailInput.value.trim().toLowerCase();
    const note = $("#buyer-note").value.trim();

    try {
      const data = await postToBackend({
        action: "create_request",
        email,
        note,
        website: $("#hp-website").value,
      });
      showFeedback(
        feedback,
        true,
        `Request ${data.request_id} submitted (${data.status}). Once approved, your key will be emailed to ${email}.`
      );
      $("#order-form").reset();
      emailInput.classList.remove("is-valid");
      emailHint.textContent = "";
    } catch (err) {
      showFeedback(feedback, false, err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit Request";
    }
  });

  $("#status-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const feedback = $("#status-feedback");
    feedback.hidden = true;

    const email = $("#status-email").value.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      showFeedback(feedback, false, "Please enter a valid email address.");
      return;
    }

    const btn = $("#status-btn");
    btn.disabled = true;
    btn.textContent = "Checking...";

    try {
      const data = await postToBackend({ action: "order_status", email });
      showFeedback(
        feedback,
        true,
        `Request ${data.request_id}: Status is ${data.status}.`
      );
    } catch (err) {
      showFeedback(feedback, false, err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Check Status";
    }
  });
})();
