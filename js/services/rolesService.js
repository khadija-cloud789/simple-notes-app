/**
 * RolesService — Calls the Node.js + Express REST API (/api/roles)
 * with the Supabase Bearer access token.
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
      console.error("[RolesService] Missing session token:", err);
      throw err;
    }

    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    };
  }

  const RolesService = {
    async getRoles() {
      const headers = await getAuthHeaders();
      console.log("[RolesService] GET /api/roles");
      const res = await fetch("/api/roles", { method: "GET", headers });
      const payload = await res.json().catch(() => null);

      if (!res.ok) {
        const err = {
          message: payload?.error || `Request failed (${res.status})`,
          status: res.status,
          details: payload?.details || null,
        };
        console.error("[RolesService] getRoles error:", err);
        return { data: [], currentUserRole: null, error: err };
      }

      return {
        data: payload?.data || [],
        currentUserRole: payload?.currentUserRole || null,
        error: null,
      };
    },

    async assignRole({ user_id, role }) {
      const headers = await getAuthHeaders();
      console.log("[RolesService] POST /api/roles", { user_id, role });
      const res = await fetch("/api/roles", {
        method: "POST",
        headers,
        body: JSON.stringify({ user_id, role }),
      });
      const payload = await res.json().catch(() => null);

      if (!res.ok) {
        const err = {
          message: payload?.error || `Request failed (${res.status})`,
          status: res.status,
          details: payload?.details || null,
        };
        console.error("[RolesService] assignRole error:", err);
        return { data: null, error: err };
      }

      return { data: payload?.data || null, error: null };
    },
  };

  window.RolesService = RolesService;
})();
