require("dotenv").config();

const path = require("path");
const express = require("express");
const cors = require("cors");
const { createClient } = require("@supabase/supabase-js");

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY in .env file."
  );
  process.exit(1);
}

const VALID_ROLES = new Set(["admin", "editor", "viewer"]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const app = express();
app.use(cors());
app.use(express.json());

// Never serve server secrets or backend source files as static assets
app.use((req, res, next) => {
  const blocked = ["/server.js", "/package.json", "/package-lock.json", "/.env", "/.env.example"];
  if (blocked.includes(req.path)) {
    return res.status(404).end();
  }
  next();
});

app.use(express.static(__dirname));

/**
 * Create a per-request Supabase client forwarding the caller's JWT
 * so Postgres Row Level Security (RLS) policies are enforced.
 */
function createUserSupabaseClient(accessToken) {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  return token || null;
}

/**
 * Authentication middleware: requires a valid Supabase Bearer token.
 */
async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: "Missing Authorization Bearer token." });
    }

    const supabase = createUserSupabaseClient(token);
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      console.error("[Auth] Token verification failed:", error?.message || "No user");
      return res.status(401).json({ error: error?.message || "Invalid or expired session token." });
    }

    req.accessToken = token;
    req.user = data.user;
    req.supabase = supabase;
    next();
  } catch (err) {
    console.error("[Auth] Unexpected middleware error:", err);
    res.status(500).json({ error: "Authentication check failed." });
  }
}

/**
 * Public client configuration for the browser frontend.
 */
app.get("/api/config", (_req, res) => {
  res.json({
    supabaseUrl: SUPABASE_URL,
    supabasePublishableKey: SUPABASE_PUBLISHABLE_KEY,
  });
});

/* ---------- Notes REST API ---------- */

app.get("/api/notes", requireAuth, async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("notes")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[GET /api/notes] Supabase error:", error);
      return res.status(400).json({ error: error.message, details: error });
    }

    res.json({ data: data || [] });
  } catch (err) {
    console.error("[GET /api/notes] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to fetch notes." });
  }
});

app.post("/api/notes", requireAuth, async (req, res) => {
  try {
    const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";

    if (!title) {
      return res.status(400).json({ error: "Note title is required." });
    }

    const { data, error } = await req.supabase
      .from("notes")
      .insert([{ title, content, user_id: req.user.id }])
      .select()
      .single();

    if (error) {
      console.error("[POST /api/notes] Supabase error:", error);
      return res.status(400).json({ error: error.message, details: error });
    }

    res.status(201).json({ data });
  } catch (err) {
    console.error("[POST /api/notes] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to create note." });
  }
});

app.put("/api/notes/:id", requireAuth, async (req, res) => {
  try {
    const noteId = req.params.id;
    const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";

    if (!title) {
      return res.status(400).json({ error: "Note title is required." });
    }

    const { data, error } = await req.supabase
      .from("notes")
      .update({ title, content })
      .eq("id", noteId)
      .select()
      .single();

    if (error) {
      console.error(`[PUT /api/notes/${noteId}] Supabase error:`, error);
      return res.status(400).json({ error: error.message, details: error });
    }

    res.json({ data });
  } catch (err) {
    console.error("[PUT /api/notes/:id] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to update note." });
  }
});

app.delete("/api/notes/:id", requireAuth, async (req, res) => {
  try {
    const noteId = req.params.id;
    const { error } = await req.supabase
      .from("notes")
      .delete()
      .eq("id", noteId);

    if (error) {
      console.error(`[DELETE /api/notes/${noteId}] Supabase error:`, error);
      return res.status(400).json({ error: error.message, details: error });
    }

    res.json({ data: { id: noteId } });
  } catch (err) {
    console.error("[DELETE /api/notes/:id] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to delete note." });
  }
});

/* ---------- Roles (RBAC) REST API ---------- */

app.get("/api/roles", requireAuth, async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("user_roles")
      .select("*");

    if (error) {
      console.error("[GET /api/roles] Supabase error:", error);
      return res.status(400).json({ error: error.message, details: error });
    }

    const roles = data || [];
    const ownEntry = roles.find((r) => r.user_id === req.user.id);

    res.json({
      data: roles,
      currentUserRole: ownEntry ? ownEntry.role : null,
      currentUserId: req.user.id,
    });
  } catch (err) {
    console.error("[GET /api/roles] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to fetch roles." });
  }
});

app.post("/api/roles", requireAuth, async (req, res) => {
  try {
    // 1. Check whether requester is an admin in public.user_roles
    const { data: requesterRoleRow, error: roleCheckError } = await req.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", req.user.id)
      .maybeSingle();

    if (roleCheckError) {
      console.error("[POST /api/roles] Role check error:", roleCheckError);
      return res.status(400).json({ error: roleCheckError.message, details: roleCheckError });
    }

    if (!requesterRoleRow || requesterRoleRow.role !== "admin") {
      return res.status(403).json({
        error: "Forbidden: only users with the 'admin' role can assign roles.",
      });
    }

    // 2. Validate payload
    const rawUserId = typeof req.body.user_id === "string" ? req.body.user_id.trim() : "";
    const role = typeof req.body.role === "string" ? req.body.role.trim().toLowerCase() : "";

    if (!VALID_ROLES.has(role)) {
      return res.status(400).json({
        error: "Invalid role. Allowed values: admin, editor, viewer.",
      });
    }

    if (!rawUserId || !UUID_REGEX.test(rawUserId)) {
      return res.status(400).json({
        error:
          "Please provide a valid user_id (UUID). You can copy it from Supabase Dashboard → Authentication → Users.",
      });
    }

    // 3. Upsert into public.user_roles under requester's JWT (RLS applies)
    const { data, error } = await req.supabase
      .from("user_roles")
      .upsert([{ user_id: rawUserId, role }], { onConflict: "user_id" })
      .select()
      .single();

    if (error) {
      console.error("[POST /api/roles] Supabase upsert error:", error);
      return res.status(400).json({ error: error.message, details: error });
    }

    res.status(200).json({ data });
  } catch (err) {
    console.error("[POST /api/roles] Unexpected error:", err);
    res.status(500).json({ error: err.message || "Failed to assign role." });
  }
});

// SPA fallback for non-API routes
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "API route not found." });
  }
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Notes server running at http://localhost:${PORT}`);
});
