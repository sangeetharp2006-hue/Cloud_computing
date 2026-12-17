const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

let pendingResetEmail = "";

function clearMessages() {
  $("#authError").classList.add("hidden");
  $("#authNotice").classList.add("hidden");
}

function showError(message) {
  $("#authNotice").classList.add("hidden");
  const el = $("#authError");
  el.textContent = message;
  el.classList.remove("hidden");
}

function showNotice(message) {
  $("#authError").classList.add("hidden");
  const el = $("#authNotice");
  el.textContent = message;
  el.classList.remove("hidden");
}

function showPanel(panel) {
  clearMessages();
  $("#loginPanel").classList.toggle("hidden", panel !== "login");
  $("#registerPanel").classList.toggle("hidden", panel !== "register");
  $("#forgotPanel").classList.toggle("hidden", panel !== "forgot");
  if (panel === "forgot") {
    $("#forgotRequestForm").classList.remove("hidden");
    $("#resetConfirmForm").classList.add("hidden");
  }
}

document.addEventListener("click", (e) => {
  const pwBtn = e.target.closest("[data-toggle-pw]");
  if (pwBtn) {
    const input = document.getElementById(pwBtn.dataset.togglePw);
    if (!input) return;
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    pwBtn.innerHTML = isPassword ? EYE_OFF_SVG : EYE_OPEN_SVG;
    pwBtn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
    return;
  }

  if (e.target.closest("[data-back-login]")) {
    showPanel("login");
  }
});

$("#openRegisterBtn").addEventListener("click", () => showPanel("register"));
$("#openForgotBtn").addEventListener("click", () => showPanel("forgot"));

$("#commonLoginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessages();
  const btn = $("#loginSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Signing in...";

  const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    const data = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    setSession(data.user, data.token);
    toast(`Welcome, ${data.user.name}`);
    redirectByRole(data.user);
  } catch (err) {
    showError(err.message);
    btn.disabled = false;
    btn.textContent = "Login";
  }
});

$("#commonRegisterForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessages();
  const btn = $("#registerSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Creating account...";

  const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    const data = await api("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    setSession(data.user, data.token);
    toast(`Welcome, ${data.user.name}`);
    redirectByRole(data.user);
  } catch (err) {
    showError(err.message);
    btn.disabled = false;
    btn.textContent = "Create Account";
  }
});

$("#forgotRequestForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessages();
  const btn = $("#forgotRequestBtn");
  btn.disabled = true;
  btn.textContent = "Sending...";

  const email = $("#forgotEmail").value.trim().toLowerCase();
  try {
    const res = await api("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email })
    });
    pendingResetEmail = email;
    $("#forgotRequestForm").classList.add("hidden");
    $("#resetConfirmForm").classList.remove("hidden");
    showNotice(res.reset_code ? `${res.message} Code: ${res.reset_code}` : res.message);
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Send Reset Code";
  }
});

$("#resetConfirmForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessages();
  const btn = $("#resetConfirmBtn");
  btn.disabled = true;
  btn.textContent = "Updating...";

  const code = $("#resetCodeInput").value.trim();
  const newPassword = $("#resetNewPassword").value;
  try {
    const res = await api("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email: pendingResetEmail, code, newPassword })
    });
    showPanel("login");
    $("#loginEmail").value = pendingResetEmail;
    showNotice(res.message);
    e.currentTarget.reset();
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Update Password";
  }
});

(async function redirectIfAlreadySignedIn() {
  if (!state.token) return;
  try {
    const user = await api("/auth/me");
    setSession(user, state.token);
    redirectByRole(user);
  } catch {
    clearSession();
  }
})();
