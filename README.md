# Notes — Node.js + Express + Supabase

Multi-user note-taking web app backed by Node.js, Express, and Supabase with:

- **Supabase Auth** (Sign Up, Log In, Log Out, session persistence)
- **In-app 2FA (TOTP MFA)** using Google Authenticator (`enroll`, `challenge`, `verify`, `getAuthenticatorAssuranceLevel`)
- **Role-Based Access Control (RBAC)** backed by `public.user_roles` (`admin`, `editor`, `viewer`)
- **Supabase Realtime** live sync on `public.notes`
- **Express REST API** forwarding each request's `Authorization: Bearer <access_token>` to Supabase so Postgres **RLS** is preserved

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Verify `.env` has your Supabase project values (see `.env.example`):
   ```env
   PORT=3000
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open **http://localhost:3000** in your browser.

## REST API Endpoints

All `/api/notes` and `/api/roles` routes require `Authorization: Bearer <supabase_access_token>`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/notes` | List notes (RLS enforced) |
| `POST` | `/api/notes` | Create a new note |
| `PUT` | `/api/notes/:id` | Update an existing note |
| `DELETE` | `/api/notes/:id` | Delete a note |
| `GET` | `/api/roles` | List user roles from `public.user_roles` |
| `POST` | `/api/roles` | Assign `'admin' \| 'editor' \| 'viewer'` to a `user_id` (admin only) |

## Supabase Setup Checklist

Your existing `public.notes` table and RLS policies stay untouched. Make sure the following are enabled for the new features:

1. **Realtime on `public.notes`**:
   In Supabase Dashboard → **Database → Publications → `supabase_realtime`**, toggle on **`notes`**.
2. **2FA (MFA TOTP)**:
   Enabled by default in Supabase Auth. Click **Enable 2FA** in the dashboard header, scan the QR code with Google Authenticator, and verify the 6-digit code.
3. **`public.user_roles` table** (if not already created):
   ```sql
   create table if not exists public.user_roles (
     user_id uuid primary key references auth.users(id) on delete cascade,
     role text not null check (role in ('admin', 'editor', 'viewer')),
     created_at timestamptz not null default now()
   );

   alter table public.user_roles enable row level security;

   create policy "Authenticated users can view roles"
     on public.user_roles for select
     to authenticated
     using (true);

   create policy "Admins can insert roles"
     on public.user_roles for insert
     to authenticated
     with check (
       exists (
         select 1 from public.user_roles
         where user_id = auth.uid() and role = 'admin'
       )
     );

   create policy "Admins can update roles"
     on public.user_roles for update
     to authenticated
     using (
       exists (
         select 1 from public.user_roles
         where user_id = auth.uid() and role = 'admin'
       )
     );
   ```
   To make your first account an admin, run once in Supabase SQL Editor:
   ```sql
   insert into public.user_roles (user_id, role)
   values ('YOUR-USER-UUID-FROM-AUTH-USERS', 'admin')
   on conflict (user_id) do update set role = 'admin';
   ```
