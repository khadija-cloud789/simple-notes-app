/**
 * AuthService — Thin wrapper around window.supabaseClient.auth.
 * No localStorage, mock users, or fallback logic.
 */
(function () {
  function getClient() {
    if (!window.supabaseClient) {
      throw new Error(
        "Supabase client is not initialized. Make sure app.js loaded correctly."
      );
    }
    return window.supabaseClient;
  }

  const AuthService = {
    async getCurrentUser() {
      const { data, error } = await getClient().auth.getUser();
      if (error) {
        console.error("AuthService.getCurrentUser error:", error);
      }
      return { data: { user: data?.user ?? null }, error };
    },

    async getSession() {
      const { data, error } = await getClient().auth.getSession();
      if (error) {
        console.error("AuthService.getSession error:", error);
      }
      return { data, error };
    },

    async signUp({ name, email, password }) {
      const { data, error } = await getClient().auth.signUp({
        email,
        password,
        options: name ? { data: { name } } : undefined,
      });
      if (error) {
        console.error("AuthService.signUp error:", error);
      }
      return { data, error };
    },

    async signIn({ email, password }) {
      const { data, error } = await getClient().auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        console.error("AuthService.signIn error:", error);
      }
      return { data, error };
    },

    async signOut() {
      const { error } = await getClient().auth.signOut();
      if (error) {
        console.error("AuthService.signOut error:", error);
      }
      return { error };
    },

    onAuthStateChange(callback) {
      return getClient().auth.onAuthStateChange(callback);
    },
  };

  window.AuthService = AuthService;
})();
