// app.js
const SUPABASE_URL = window.AppConfig?.SUPABASE_URL || 'https://iehumjgweormkcmxuxky.supabase.co';
const SUPABASE_ANON_KEY = window.AppConfig?.SUPABASE_ANON_KEY || 'sb_publishable_i5KYpSiTgWi7kexQkStP1Q_AzgJvH28';

const { createClient } = supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
window.supabaseClient = supabaseClient;

console.log('Supabase client ready (Realtime enabled):', supabaseClient);

/**
 * Main application controller.
 * - Auth + 2FA (MFA TOTP) via Supabase Auth
 * - Notes CRUD via Node.js /api/notes (with Bearer token forwarding)
 * - Roles (RBAC) via Node.js /api/roles (with Bearer token forwarding)
 * - Live updates via Supabase Realtime on public.notes
 */
(function () {
  const { NotesService, RolesService, UI } = window;

  const state = {
    authMode: "login", // "login" | "signup"
    user: null,
    currentUserRole: "viewer",
    roles: [],
    rolesMap: {},
    notes: [],
    searchQuery: "",
    editingNoteId: null,
    deletingNoteId: null,
    mfaEnrolled: false,
    enrollFactorId: null,
    challengeFactorId: null,
    realtimeChannel: null,
    loadedForUserId: null,
  };

  function formatAuthUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email || "",
      name: user.user_metadata?.name || "",
    };
  }

  /* ---------- Supabase Authentication ---------- */
  async function signUp(email, password, name = "") {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: name ? { data: { name } } : undefined,
    });
    if (error) {
      console.error("Sign up error:", error.message);
    } else {
      console.log("User signed up:", data);
    }
    return { data, error };
  }

  async function signIn(email, password) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      console.error("Sign in error:", error.message);
    } else {
      console.log("User signed in:", data);
    }
    return { data, error };
  }

  async function signOut() {
    unsubscribeRealtime();
    const { error } = await supabaseClient.auth.signOut();
    if (error) {
      console.error("Sign out error:", error.message);
    }
    return { error };
  }

  // Cache DOM references
  const els = {
    authView: document.getElementById("auth-view"),
    mfaView: document.getElementById("mfa-view"),
    dashboardView: document.getElementById("dashboard-view"),

    authHeading: document.getElementById("auth-heading"),
    authSubtitle: document.getElementById("auth-subtitle"),
    tabLogin: document.getElementById("tab-login"),
    tabSignup: document.getElementById("tab-signup"),
    authForm: document.getElementById("auth-form"),
    nameField: document.getElementById("name-field"),
    authName: document.getElementById("auth-name"),
    authEmail: document.getElementById("auth-email"),
    authPassword: document.getElementById("auth-password"),
    authError: document.getElementById("auth-error"),
    authSubmit: document.getElementById("auth-submit"),

    mfaVerifyForm: document.getElementById("mfa-verify-form"),
    mfaLoginCode: document.getElementById("mfa-login-code"),
    mfaLoginError: document.getElementById("mfa-login-error"),
    mfaLoginSubmit: document.getElementById("mfa-login-submit"),
    mfaLogoutBtn: document.getElementById("mfa-logout-btn"),

    realtimePill: document.getElementById("realtime-pill"),
    realtimeLabel: document.getElementById("realtime-label"),
    userDisplay: document.getElementById("user-display"),
    userRoleBadge: document.getElementById("user-role-badge"),
    mfaStatusBtn: document.getElementById("mfa-status-btn"),
    logoutBtn: document.getElementById("logout-btn"),

    notesCount: document.getElementById("notes-count"),
    toggleRolesBtn: document.getElementById("toggle-roles-btn"),
    newNoteBtn: document.getElementById("new-note-btn"),

    rolesPanel: document.getElementById("roles-panel"),
    panelCurrentRole: document.getElementById("panel-current-role"),
    panelCurrentUserId: document.getElementById("panel-current-user-id"),
    copyUserIdBtn: document.getElementById("copy-user-id-btn"),
    closeRolesPanelBtn: document.getElementById("close-roles-panel-btn"),
    assignRoleForm: document.getElementById("assign-role-form"),
    roleUserId: document.getElementById("role-user-id"),
    roleSelect: document.getElementById("role-select"),
    assignRoleBtn: document.getElementById("assign-role-btn"),
    roleError: document.getElementById("role-error"),
    nonAdminNote: document.getElementById("non-admin-note"),
    rolesTableBody: document.getElementById("roles-table-body"),

    searchInput: document.getElementById("search-input"),
    notesGrid: document.getElementById("notes-grid"),
    emptyState: document.getElementById("empty-state"),
    emptyTitle: document.getElementById("empty-title"),
    emptySubtitle: document.getElementById("empty-subtitle"),
    emptyCtaBtn: document.getElementById("empty-cta-btn"),

    noteModal: document.getElementById("note-modal"),
    noteModalTitle: document.getElementById("note-modal-title"),
    noteModalClose: document.getElementById("note-modal-close"),
    noteForm: document.getElementById("note-form"),
    noteId: document.getElementById("note-id"),
    noteTitle: document.getElementById("note-title"),
    noteContent: document.getElementById("note-content"),
    noteError: document.getElementById("note-error"),
    noteDeleteInline: document.getElementById("note-delete-inline"),
    noteCancelBtn: document.getElementById("note-cancel-btn"),
    noteSaveBtn: document.getElementById("note-save-btn"),

    mfaEnrollModal: document.getElementById("mfa-enroll-modal"),
    mfaEnrollClose: document.getElementById("mfa-enroll-close"),
    mfaEnrollCancel: document.getElementById("mfa-enroll-cancel"),
    mfaQrContainer: document.getElementById("mfa-qr-container"),
    mfaSecretText: document.getElementById("mfa-secret-text"),
    mfaEnrollForm: document.getElementById("mfa-enroll-form"),
    mfaEnrollCode: document.getElementById("mfa-enroll-code"),
    mfaEnrollError: document.getElementById("mfa-enroll-error"),
    mfaEnrollSubmit: document.getElementById("mfa-enroll-submit"),

    confirmModal: document.getElementById("confirm-modal"),
    confirmMessage: document.getElementById("confirm-message"),
    confirmCancelBtn: document.getElementById("confirm-cancel-btn"),
    confirmDeleteBtn: document.getElementById("confirm-delete-btn"),
  };

  /* ---------- Views ---------- */
  function setAuthMode(mode) {
    state.authMode = mode;
    const isSignup = mode === "signup";

    els.tabLogin.classList.toggle("is-active", !isSignup);
    els.tabLogin.setAttribute("aria-selected", String(!isSignup));
    els.tabSignup.classList.toggle("is-active", isSignup);
    els.tabSignup.setAttribute("aria-selected", String(isSignup));

    els.nameField.classList.toggle("is-hidden", !isSignup);
    els.authHeading.textContent = isSignup ? "Create your account" : "Welcome back";
    els.authSubtitle.textContent = isSignup
      ? "Sign up to start taking notes."
      : "Sign in to access your notes.";
    els.authSubmit.textContent = isSignup ? "Create account" : "Log in";
    els.authPassword.setAttribute(
      "autocomplete",
      isSignup ? "new-password" : "current-password"
    );
    els.authError.textContent = "";
  }

  function showAuthView() {
    els.dashboardView.classList.add("is-hidden");
    els.mfaView.classList.add("is-hidden");
    els.authView.classList.remove("is-hidden");
    els.authForm.reset();
    els.authError.textContent = "";
  }

  function showMfaView() {
    els.authView.classList.add("is-hidden");
    els.dashboardView.classList.add("is-hidden");
    els.mfaView.classList.remove("is-hidden");
    els.mfaVerifyForm.reset();
    els.mfaLoginError.textContent = "";
    setTimeout(() => els.mfaLoginCode.focus(), 0);
  }

  function showDashboardView() {
    els.authView.classList.add("is-hidden");
    els.mfaView.classList.add("is-hidden");
    els.dashboardView.classList.remove("is-hidden");
    els.userDisplay.textContent = state.user.name
      ? `${state.user.name} (${state.user.email})`
      : state.user.email;
    els.panelCurrentUserId.textContent = state.user.id;
  }

  /* ---------- Auth Form ---------- */
  async function handleAuthSubmit(event) {
    event.preventDefault();
    els.authError.textContent = "";

    const name = els.authName.value.trim();
    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      els.authError.textContent = "Please enter a valid email address.";
      els.authEmail.focus();
      return;
    }

    if (password.length < 6) {
      els.authError.textContent = "Password must be at least 6 characters.";
      els.authPassword.focus();
      return;
    }

    els.authSubmit.disabled = true;
    try {
      const result =
        state.authMode === "signup"
          ? await signUp(email, password, name)
          : await signIn(email, password);

      if (result.error) {
        els.authError.textContent = result.error.message;
        return;
      }

      if (state.authMode === "signup" && !result.data.session) {
        UI.showToast("Account created! Check your email to confirm.");
        setAuthMode("login");
        els.authPassword.value = "";
        return;
      }

      UI.showToast(
        state.authMode === "signup" ? "Account created!" : "Signed in."
      );
    } finally {
      els.authSubmit.disabled = false;
    }
  }

  /* ---------- 2FA / MFA ---------- */
  async function checkMfaStatus() {
    try {
      const { data: factorsData, error: factorsError } =
        await supabaseClient.auth.mfa.listFactors();

      if (factorsError) {
        console.error("[MFA] listFactors error:", factorsError);
        return { enrolled: false, verifiedFactor: null };
      }

      const verifiedTotp = (factorsData?.totp || []).find(
        (f) => f.status === "verified"
      );

      state.mfaEnrolled = Boolean(verifiedTotp);
      updateMfaButton();
      return { enrolled: Boolean(verifiedTotp), verifiedFactor: verifiedTotp || null };
    } catch (err) {
      console.error("[MFA] checkMfaStatus error:", err);
      return { enrolled: false, verifiedFactor: null };
    }
  }

  function updateMfaButton() {
    if (state.mfaEnrolled) {
      els.mfaStatusBtn.textContent = "2FA Enabled";
      els.mfaStatusBtn.classList.add("mfa-enabled-pill");
    } else {
      els.mfaStatusBtn.textContent = "Enable 2FA";
      els.mfaStatusBtn.classList.remove("mfa-enabled-pill");
    }
  }

  function renderQrCode(qrData) {
    els.mfaQrContainer.innerHTML = "";
    if (!qrData) return;

    const img = document.createElement("img");
    img.alt = "2FA QR Code";
    img.src = qrData.startsWith("data:")
      ? qrData
      : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrData)}`;
    els.mfaQrContainer.appendChild(img);
  }

  async function openMfaEnrollModal() {
    if (state.mfaEnrolled) {
      UI.showToast("2FA is already enabled on this account.");
      return;
    }

    els.mfaEnrollError.textContent = "";
    els.mfaEnrollCode.value = "";
    els.mfaStatusBtn.disabled = true;

    try {
      const { data, error } = await supabaseClient.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Notes Authenticator",
      });

      if (error) {
        console.error("[MFA] enroll error:", error);
        UI.showToast(error.message || "Could not start 2FA setup.", "error");
        return;
      }

      state.enrollFactorId = data.id;
      renderQrCode(data.totp.qr_code);
      els.mfaSecretText.textContent = data.totp.secret;
      els.mfaEnrollModal.classList.remove("is-hidden");
      setTimeout(() => els.mfaEnrollCode.focus(), 0);
    } finally {
      els.mfaStatusBtn.disabled = false;
    }
  }

  function closeMfaEnrollModal() {
    els.mfaEnrollModal.classList.add("is-hidden");
    els.mfaEnrollForm.reset();
    els.mfaEnrollError.textContent = "";
    state.enrollFactorId = null;
  }

  async function handleMfaEnrollSubmit(event) {
    event.preventDefault();
    els.mfaEnrollError.textContent = "";

    const code = els.mfaEnrollCode.value.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code)) {
      els.mfaEnrollError.textContent = "Please enter a valid 6-digit code.";
      els.mfaEnrollCode.focus();
      return;
    }

    if (!state.enrollFactorId) {
      els.mfaEnrollError.textContent = "Enrollment session expired. Please reopen Enable 2FA.";
      return;
    }

    els.mfaEnrollSubmit.disabled = true;
    try {
      const { data: challengeData, error: challengeError } =
        await supabaseClient.auth.mfa.challenge({
          factorId: state.enrollFactorId,
        });

      if (challengeError) {
        console.error("[MFA] enroll challenge error:", challengeError);
        els.mfaEnrollError.textContent = challengeError.message;
        return;
      }

      const { error: verifyError } = await supabaseClient.auth.mfa.verify({
        factorId: state.enrollFactorId,
        challengeId: challengeData.id,
        code,
      });

      if (verifyError) {
        console.error("[MFA] enroll verify error:", verifyError);
        els.mfaEnrollError.textContent = verifyError.message || "Invalid 6-digit code.";
        return;
      }

      state.mfaEnrolled = true;
      updateMfaButton();
      closeMfaEnrollModal();
      UI.showToast("Two-factor authentication enabled!");
    } finally {
      els.mfaEnrollSubmit.disabled = false;
    }
  }

  async function handleMfaLoginVerify(event) {
    event.preventDefault();
    els.mfaLoginError.textContent = "";

    const code = els.mfaLoginCode.value.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code)) {
      els.mfaLoginError.textContent = "Please enter a valid 6-digit verification code.";
      els.mfaLoginCode.focus();
      return;
    }

    els.mfaLoginSubmit.disabled = true;
    try {
      let factorId = state.challengeFactorId;
      if (!factorId) {
        const { verifiedFactor } = await checkMfaStatus();
        factorId = verifiedFactor?.id || null;
      }

      if (!factorId) {
        els.mfaLoginError.textContent = "No verified authenticator factor found.";
        return;
      }

      const { data: challengeData, error: challengeError } =
        await supabaseClient.auth.mfa.challenge({ factorId });

      if (challengeError) {
        console.error("[MFA] login challenge error:", challengeError);
        els.mfaLoginError.textContent = challengeError.message;
        return;
      }

      const { error: verifyError } = await supabaseClient.auth.mfa.verify({
        factorId,
        challengeId: challengeData.id,
        code,
      });

      if (verifyError) {
        console.error("[MFA] login verify error:", verifyError);
        els.mfaLoginError.textContent = verifyError.message || "Incorrect 6-digit code.";
        return;
      }

      UI.showToast("2FA verified!");
      const { data: sessionData } = await supabaseClient.auth.getSession();
      await enterDashboard(sessionData.session);
    } finally {
      els.mfaLoginSubmit.disabled = false;
    }
  }

  /* ---------- Roles (RBAC) ---------- */
  function updateRoleBadgeEl(el, role) {
    const safeRole = ["admin", "editor", "viewer"].includes(role) ? role : "viewer";
    el.textContent = safeRole;
    el.className = `role-badge role-${safeRole}`;
  }

  async function loadRoles() {
    try {
      const { data, currentUserRole, error } = await RolesService.getRoles();
      if (error) {
        console.error("[Roles] Failed to load roles:", error);
        UI.showToast(error.message || "Could not load user roles.", "error");
        return;
      }

      state.roles = data || [];
      state.rolesMap = {};
      state.roles.forEach((entry) => {
        state.rolesMap[entry.user_id] = entry.role;
      });

      state.currentUserRole = currentUserRole || "viewer";
      updateRoleBadgeEl(els.userRoleBadge, state.currentUserRole);
      updateRoleBadgeEl(els.panelCurrentRole, state.currentUserRole);

      const isAdmin = state.currentUserRole === "admin";
      els.assignRoleForm.classList.toggle("is-hidden", !isAdmin);
      els.nonAdminNote.classList.toggle("is-hidden", isAdmin);

      UI.renderRolesTable(els.rolesTableBody, state.roles);
      renderNotes();
    } catch (err) {
      console.error("[Roles] Unexpected error:", err);
    }
  }

  async function handleAssignRoleSubmit(event) {
    event.preventDefault();
    els.roleError.textContent = "";

    const user_id = els.roleUserId.value.trim();
    const role = els.roleSelect.value;

    if (!user_id) {
      els.roleError.textContent = "Please enter a user ID (UUID).";
      els.roleUserId.focus();
      return;
    }

    els.assignRoleBtn.disabled = true;
    try {
      const { error } = await RolesService.assignRole({ user_id, role });
      if (error) {
        els.roleError.textContent = error.message;
        UI.showToast(error.message || "Could not assign role.", "error");
        return;
      }

      els.roleUserId.value = "";
      UI.showToast(`Assigned '${role}' role.`);
      await loadRoles();
    } finally {
      els.assignRoleBtn.disabled = false;
    }
  }

  /* ---------- Realtime Subscription ---------- */
  function setRealtimeStatus(statusText, isLive = false) {
    els.realtimeLabel.textContent = statusText;
    els.realtimePill.classList.toggle("is-live", isLive);
  }

  function handleRealtimeChange(payload) {
    console.log("[Realtime] public.notes change:", payload);
    const { eventType, new: newRow, old: oldRow } = payload;

    if (eventType === "INSERT" && newRow) {
      const exists = state.notes.some((n) => String(n.id) === String(newRow.id));
      if (!exists) {
        state.notes.unshift(newRow);
        renderNotes();
      }
    } else if (eventType === "UPDATE" && newRow) {
      const idx = state.notes.findIndex((n) => String(n.id) === String(newRow.id));
      if (idx !== -1) {
        state.notes[idx] = newRow;
        renderNotes();
      } else {
        state.notes.unshift(newRow);
        renderNotes();
      }
    } else if (eventType === "DELETE" && oldRow) {
      state.notes = state.notes.filter((n) => String(n.id) !== String(oldRow.id));
      renderNotes();
    }
  }

  function subscribeRealtime() {
    if (state.realtimeChannel) return;

    setRealtimeStatus("Connecting", false);
    state.realtimeChannel = supabaseClient
      .channel("notes-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notes" },
        handleRealtimeChange
      )
      .subscribe((status) => {
        console.log("[Realtime] subscription status:", status);
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("Live", true);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("Offline", false);
        }
      });
  }

  function unsubscribeRealtime() {
    if (state.realtimeChannel) {
      supabaseClient.removeChannel(state.realtimeChannel);
      state.realtimeChannel = null;
    }
    setRealtimeStatus("Offline", false);
  }

  /* ---------- Notes Dashboard ---------- */
  function getFilteredNotes() {
    const query = state.searchQuery.trim().toLowerCase();
    if (!query) return state.notes;
    return state.notes.filter(
      (note) =>
        (note.title || "").toLowerCase().includes(query) ||
        (note.content || "").toLowerCase().includes(query)
    );
  }

  function renderNotes() {
    const filtered = getFilteredNotes();
    const total = state.notes.length;

    els.notesCount.textContent = total === 1 ? "1 note" : `${total} notes`;

    if (filtered.length === 0) {
      els.notesGrid.innerHTML = "";
      els.emptyState.classList.remove("is-hidden");

      if (state.searchQuery.trim()) {
        els.emptyTitle.textContent = "No matching notes";
        els.emptySubtitle.textContent = `Nothing matched "${state.searchQuery.trim()}".`;
        els.emptyCtaBtn.classList.add("is-hidden");
      } else {
        els.emptyTitle.textContent = "No notes yet";
        els.emptySubtitle.textContent = "Create your first note to get started.";
        els.emptyCtaBtn.classList.remove("is-hidden");
      }
      return;
    }

    els.emptyState.classList.add("is-hidden");
    UI.renderNotesGrid(els.notesGrid, filtered, state.rolesMap);
  }

  async function loadNotes() {
    if (!state.user) return;
    try {
      const { data, error } = await NotesService.getNotes();
      if (error) {
        console.error("Failed to load notes:", error);
        UI.showToast(error.message || "Failed to load notes.", "error");
        return;
      }
      state.notes = data || [];
      renderNotes();
    } catch (err) {
      console.error("Unexpected error loading notes:", err);
      UI.showToast(err.message || "Failed to load notes.", "error");
    }
  }

  /* ---------- Note Modal (Create / Edit) ---------- */
  function openNoteModal(note = null) {
    state.editingNoteId = note ? note.id : null;
    els.noteId.value = note ? note.id : "";
    els.noteTitle.value = note ? note.title : "";
    els.noteContent.value = note ? note.content : "";
    els.noteError.textContent = "";

    els.noteModalTitle.textContent = note ? "Edit note" : "New note";
    els.noteSaveBtn.textContent = note ? "Save changes" : "Create note";
    els.noteDeleteInline.classList.toggle("is-hidden", !note);

    els.noteModal.classList.remove("is-hidden");
    setTimeout(() => els.noteTitle.focus(), 0);
  }

  function closeNoteModal() {
    els.noteModal.classList.add("is-hidden");
    state.editingNoteId = null;
    els.noteForm.reset();
    els.noteError.textContent = "";
  }

  async function handleNoteSubmit(event) {
    event.preventDefault();
    els.noteError.textContent = "";

    const title = els.noteTitle.value.trim();
    const content = els.noteContent.value;

    if (!title) {
      els.noteError.textContent = "Please enter a title for your note.";
      els.noteTitle.focus();
      return;
    }

    els.noteSaveBtn.disabled = true;
    try {
      const isEditing = state.editingNoteId !== null && state.editingNoteId !== undefined;
      const result = isEditing
        ? await NotesService.updateNote(state.editingNoteId, { title, content })
        : await NotesService.createNote({ title, content });

      if (result.error) {
        console.error("Failed to save note:", result.error);
        els.noteError.textContent = result.error.message;
        UI.showToast(result.error.message || "Could not save note.", "error");
        return;
      }

      closeNoteModal();
      await loadNotes();
      UI.showToast(isEditing ? "Note updated." : "Note created.");
    } catch (err) {
      console.error("Unexpected error saving note:", err);
      els.noteError.textContent = err.message || "Could not save note.";
      UI.showToast(err.message || "Could not save note.", "error");
    } finally {
      els.noteSaveBtn.disabled = false;
    }
  }

  /* ---------- Delete Confirmation Modal ---------- */
  function openConfirmDelete(noteId) {
    const note = state.notes.find((n) => String(n.id) === String(noteId));
    if (!note) return;

    state.deletingNoteId = note.id;
    els.confirmMessage.textContent = `"${note.title}" will be permanently deleted.`;
    els.confirmModal.classList.remove("is-hidden");
    setTimeout(() => els.confirmDeleteBtn.focus(), 0);
  }

  function closeConfirmDelete() {
    els.confirmModal.classList.add("is-hidden");
    state.deletingNoteId = null;
  }

  async function handleConfirmDelete() {
    if (state.deletingNoteId === null || state.deletingNoteId === undefined || !state.user) return;

    const noteId = state.deletingNoteId;
    els.confirmDeleteBtn.disabled = true;
    try {
      const { error } = await NotesService.deleteNote(noteId);
      if (error) {
        console.error("Failed to delete note:", error);
        UI.showToast(error.message || "Could not delete note.", "error");
        return;
      }

      closeConfirmDelete();
      if (String(state.editingNoteId) === String(noteId)) {
        closeNoteModal();
      }
      await loadNotes();
      UI.showToast("Note deleted.");
    } catch (err) {
      console.error("Unexpected error deleting note:", err);
      UI.showToast(err.message || "Could not delete note.", "error");
    } finally {
      els.confirmDeleteBtn.disabled = false;
    }
  }

  /* ---------- Session Orchestration ---------- */
  async function enterDashboard(session) {
    state.user = formatAuthUser(session.user);
    showDashboardView();

    const userId = state.user.id;
    if (state.loadedForUserId !== userId) {
      state.loadedForUserId = userId;
      state.searchQuery = "";
      els.searchInput.value = "";
      await Promise.all([loadNotes(), loadRoles(), checkMfaStatus()]);
      subscribeRealtime();
    }
  }

  async function applySession(session) {
    if (!session?.user) {
      state.user = null;
      state.loadedForUserId = null;
      state.notes = [];
      state.roles = [];
      state.rolesMap = {};
      state.mfaEnrolled = false;
      state.challengeFactorId = null;
      state.searchQuery = "";
      els.searchInput.value = "";
      els.rolesPanel.classList.add("is-hidden");
      unsubscribeRealtime();
      closeNoteModal();
      closeMfaEnrollModal();
      closeConfirmDelete();
      showAuthView();
      return;
    }

    // Check AAL (Authenticator Assurance Level) for enrolled 2FA
    const { data: aalData, error: aalError } =
      await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();

    if (aalError) {
      console.error("[MFA] getAuthenticatorAssuranceLevel error:", aalError);
    }

    if (aalData && aalData.currentLevel === "aal1" && aalData.nextLevel === "aal2") {
      const { verifiedFactor } = await checkMfaStatus();
      state.challengeFactorId = verifiedFactor?.id || null;
      state.user = formatAuthUser(session.user);
      showMfaView();
      return;
    }

    await enterDashboard(session);
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    els.tabLogin.addEventListener("click", () => setAuthMode("login"));
    els.tabSignup.addEventListener("click", () => setAuthMode("signup"));
    els.authForm.addEventListener("submit", handleAuthSubmit);

    els.mfaVerifyForm.addEventListener("submit", handleMfaLoginVerify);
    els.mfaLogoutBtn.addEventListener("click", async () => {
      await signOut();
      UI.showToast("Logged out.");
    });

    els.mfaStatusBtn.addEventListener("click", openMfaEnrollModal);
    els.mfaEnrollClose.addEventListener("click", closeMfaEnrollModal);
    els.mfaEnrollCancel.addEventListener("click", closeMfaEnrollModal);
    els.mfaEnrollForm.addEventListener("submit", handleMfaEnrollSubmit);
    els.mfaEnrollModal.addEventListener("click", (event) => {
      if (event.target === els.mfaEnrollModal) closeMfaEnrollModal();
    });

    els.logoutBtn.addEventListener("click", async () => {
      const { error } = await signOut();
      if (error) {
        UI.showToast(error.message || "Could not log out.", "error");
        return;
      }
      UI.showToast("Logged out.");
    });

    els.toggleRolesBtn.addEventListener("click", () => {
      els.rolesPanel.classList.toggle("is-hidden");
      if (!els.rolesPanel.classList.contains("is-hidden")) {
        loadRoles();
      }
    });
    els.closeRolesPanelBtn.addEventListener("click", () => {
      els.rolesPanel.classList.add("is-hidden");
    });
    els.copyUserIdBtn.addEventListener("click", async () => {
      if (!state.user?.id) return;
      try {
        await navigator.clipboard.writeText(state.user.id);
        UI.showToast("User ID copied.");
      } catch {
        UI.showToast("Could not copy automatically.", "error");
      }
    });
    els.assignRoleForm.addEventListener("submit", handleAssignRoleSubmit);

    els.newNoteBtn.addEventListener("click", () => openNoteModal(null));
    els.emptyCtaBtn.addEventListener("click", () => openNoteModal(null));

    els.searchInput.addEventListener("input", (event) => {
      state.searchQuery = event.target.value;
      renderNotes();
    });

    els.notesGrid.addEventListener("click", (event) => {
      const card = event.target.closest("[data-note-id]");
      if (!card) return;
      const actionEl = event.target.closest("[data-action]");
      if (!actionEl) return;

      const noteId = card.dataset.noteId;
      const action = actionEl.dataset.action;

      if (action === "edit") {
        const note = state.notes.find((n) => String(n.id) === String(noteId));
        if (note) openNoteModal(note);
      } else if (action === "delete") {
        openConfirmDelete(noteId);
      }
    });

    els.notesGrid.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const cardBody = event.target.closest(".note-card-body[data-action='edit']");
      if (!cardBody) return;
      event.preventDefault();
      const card = cardBody.closest("[data-note-id]");
      const note = state.notes.find((n) => String(n.id) === String(card.dataset.noteId));
      if (note) openNoteModal(note);
    });

    els.noteForm.addEventListener("submit", handleNoteSubmit);
    els.noteModalClose.addEventListener("click", closeNoteModal);
    els.noteCancelBtn.addEventListener("click", closeNoteModal);
    els.noteDeleteInline.addEventListener("click", () => {
      if (state.editingNoteId !== null) openConfirmDelete(state.editingNoteId);
    });

    els.noteModal.addEventListener("click", (event) => {
      if (event.target === els.noteModal) closeNoteModal();
    });

    els.noteForm.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        els.noteForm.requestSubmit();
      }
    });

    els.confirmCancelBtn.addEventListener("click", closeConfirmDelete);
    els.confirmDeleteBtn.addEventListener("click", handleConfirmDelete);
    els.confirmModal.addEventListener("click", (event) => {
      if (event.target === els.confirmModal) closeConfirmDelete();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!els.confirmModal.classList.contains("is-hidden")) {
        closeConfirmDelete();
      } else if (!els.mfaEnrollModal.classList.contains("is-hidden")) {
        closeMfaEnrollModal();
      } else if (!els.noteModal.classList.contains("is-hidden")) {
        closeNoteModal();
      }
    });

    supabaseClient.auth.onAuthStateChange(async (_event, session) => {
      await applySession(session);
    });
  }

  /* ---------- Bootstrap ---------- */
  function init() {
    bindEvents();
    setAuthMode("login");

    supabaseClient.auth.getSession().then(async ({ data: { session }, error }) => {
      if (error) {
        console.error("Get session error:", error.message);
      }
      await applySession(session);
    });
  }

  init();
})();
