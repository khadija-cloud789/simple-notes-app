/**
 * NotesService — Calls the Node.js + Express REST API (/api/notes)
 * forwarding the authenticated Supabase Bearer access token so RLS applies.
 */
(function () {
  function getClient() {
    if (!window.supabaseClient) {
      throw new Error("Supabase client is not initialized.");
    }
    return window.supabaseClient;
  }

  async function getAuthHeaders() {
    const { data, error } = await getClient().auth.getSession();
    if (error || !data?.session?.access_token) {
      const err = error || new Error("No active session. Please log in again.");
      console.error("[NotesService] Missing session token:", err);
      throw err;
    }

    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    };
  }

  async function parseResponse(res, label) {
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const message =
        payload?.error || `Request failed (${res.status} ${res.statusText})`;
      const err = { message, status: res.status, details: payload?.details || null };
      console.error(`[NotesService] ${label} error:`, err);
      return { data: null, error: err };
    }

    return { data: payload?.data ?? null, error: null };
  }

  const NotesService = {
    async getNotes() {
      const headers = await getAuthHeaders();
      console.log("[NotesService] GET /api/notes");
      const res = await fetch("/api/notes", { method: "GET", headers });
      return parseResponse(res, "getNotes");
    },

    async createNote({ title, content }) {
      const headers = await getAuthHeaders();
      console.log("[NotesService] POST /api/notes", { title });
      const res = await fetch("/api/notes", {
        method: "POST",
        headers,
        body: JSON.stringify({ title, content }),
      });
      return parseResponse(res, "createNote");
    },

    async updateNote(noteId, { title, content }) {
      const headers = await getAuthHeaders();
      console.log(`[NotesService] PUT /api/notes/${noteId}`, { title });
      const res = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ title, content }),
      });
      return parseResponse(res, "updateNote");
    },

    async deleteNote(noteId) {
      const headers = await getAuthHeaders();
      console.log(`[NotesService] DELETE /api/notes/${noteId}`);
      const res = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
        method: "DELETE",
        headers,
      });
      return parseResponse(res, "deleteNote");
    },
  };

  window.NotesService = NotesService;
})();
