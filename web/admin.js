(() => {
  const cfg = window.PLAYGATE_CONFIG || {};
  const $ = (s) => document.querySelector(s);

  const state = {
    secret: sessionStorage.getItem("pg_admin_secret") || "",
    filter: "ALL",
    requests: [],
  };

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const fmtDate = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
  };

  async function postAdmin(payload) {
    if (!cfg.APPS_SCRIPT_URL) throw new Error("APPS_SCRIPT_URL is not configured.");
    const res = await fetch(cfg.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, admin_secret: state.secret }),
      redirect: "follow",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Request failed.");
    }
    return data;
  }

  function showFeedback(el, isOk, msg) {
    el.hidden = false;
    el.className = `feedback ${isOk ? "ok" : "err"}`;
    el.textContent = msg;
  }

  function showLogin() {
    $("#admin-dashboard").hidden = true;
    $("#admin-logout").hidden = true;
    $("#admin-login-section").hidden = false;
    $("#admin-secret").focus();
  }

  function showDashboard() {
    $("#admin-login-section").hidden = true;
    $("#admin-dashboard").hidden = false;
    $("#admin-logout").hidden = false;
  }

  function renderTable() {
    const rows = state.requests.filter(
      (r) => state.filter === "ALL" || r.status === state.filter
    );
    $("#requests-empty").hidden = rows.length > 0;

    const tbody = $("#requests-tbody");
    tbody.innerHTML = rows
      .map((r) => {
        const badgeCls =
          r.status === "APPROVED"
            ? "badge-approved"
            : r.status === "REJECTED"
            ? "badge-rejected"
            : "badge-pending";
        const isPending = r.status === "PENDING";
        return `
          <tr>
            <td><code>${esc(r.request_id)}</code></td>
            <td><strong>${esc(r.email)}</strong></td>
            <td class="muted">${r.note ? esc(r.note) : "<em>—</em>"}</td>
            <td><span class="badge ${badgeCls}">${esc(r.status)}</span></td>
            <td class="muted small">${esc(fmtDate(r.created_at))}</td>
            <td>
              <div class="req-actions">
                ${
                  isPending
                    ? `<button class="btn btn-primary btn-sm" data-approve="${esc(r.request_id)}" type="button">Approve &amp; Send Key</button>
                       <button class="btn btn-danger btn-sm" data-reject="${esc(r.request_id)}" type="button">Reject</button>`
                    : `<span class="muted small">—</span>`
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-approve]").forEach((btn) => {
      btn.addEventListener("click", () => handleApprove(btn.dataset.approve, btn));
    });
    tbody.querySelectorAll("[data-reject]").forEach((btn) => {
      btn.addEventListener("click", () => handleReject(btn.dataset.reject, btn));
    });
  }

  async function loadRequests() {
    const fb = $("#admin-feedback");
    const refreshBtn = $("#refresh-btn");
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Loading...";
    try {
      const data = await postAdmin({ action: "list_requests" });
      state.requests = data.requests || [];
      showDashboard();
      renderTable();
    } catch (err) {
      if (err.message.toLowerCase().includes("admin secret") || err.message.toLowerCase().includes("unauthorized")) {
        state.secret = "";
        sessionStorage.removeItem("pg_admin_secret");
        showLogin();
        showFeedback($("#admin-login-error"), false, err.message);
      } else {
        showFeedback(fb, false, err.message);
      }
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Refresh";
    }
  }

  async function handleApprove(requestId, btn) {
    const fb = $("#admin-feedback");
    fb.hidden = true;
    btn.disabled = true;
    btn.textContent = "Sending...";
    try {
      const data = await postAdmin({ action: "approve_request", request_id: requestId });
      showFeedback(
        fb,
        true,
        `Approved ${data.request_id}! Key ${data.key} emailed to ${data.email} (via ${data.email_via}).`
      );
      await loadRequests();
    } catch (err) {
      showFeedback(fb, false, err.message);
      btn.disabled = false;
      btn.textContent = "Approve & Send Key";
    }
  }

  async function handleReject(requestId, btn) {
    const fb = $("#admin-feedback");
    fb.hidden = true;
    btn.disabled = true;
    btn.textContent = "Rejecting...";
    try {
      await postAdmin({ action: "reject_request", request_id: requestId });
      showFeedback(fb, true, `Rejected ${requestId}.`);
      await loadRequests();
    } catch (err) {
      showFeedback(fb, false, err.message);
      btn.disabled = false;
      btn.textContent = "Reject";
    }
  }

  $("#admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("#admin-login-error");
    errEl.hidden = true;
    const secret = $("#admin-secret").value.trim();
    if (!secret) {
      showFeedback(errEl, false, "Please enter ADMIN_SECRET.");
      return;
    }
    const btn = $("#admin-login-btn");
    btn.disabled = true;
    btn.textContent = "Signing in...";
    state.secret = secret;
    try {
      const data = await postAdmin({ action: "list_requests" });
      sessionStorage.setItem("pg_admin_secret", secret);
      state.requests = data.requests || [];
      showDashboard();
      renderTable();
    } catch (err) {
      state.secret = "";
      showFeedback(errEl, false, err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign In";
    }
  });

  $("#admin-logout").addEventListener("click", () => {
    state.secret = "";
    state.requests = [];
    sessionStorage.removeItem("pg_admin_secret");
    $("#admin-secret").value = "";
    showLogin();
  });

  $("#refresh-btn").addEventListener("click", loadRequests);

  $("#filter-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.filter = btn.dataset.status;
    renderTable();
  });

  if (state.secret) {
    loadRequests();
  } else {
    showLogin();
  }
})();
