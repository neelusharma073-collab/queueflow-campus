# QueueFlow — University Digital Queue Management System

QueueFlow is a full-stack, real-time digital queue management platform built for university campuses using **React, Vite, TypeScript, Tailwind CSS, shadcn/ui, Lucide Icons, and Supabase (PostgreSQL, Auth, Realtime)**.

---

## Key Features

- **Role-Based Access Control (Visitor / Counter Staff / Administrator)** enforced via PostgreSQL Row Level Security (RLS) and `SECURITY DEFINER` RPC functions.
- **Join Queue (`/queues`)**: Live department cards (*Examination Department, Accounts Department, Admission Office, Student Support, Library*) showing currently serving token, waiting count, estimated wait time, and status.
- **My Token (`/my-token`)**: Real-time digital ticket card displaying formatted token code (`EXM-001`), people ahead, estimated wait, progress bar, counter call alerts, and cancellation while waiting.
- **Live Queue Board (`/board`)**: Full-screen TV-ready display with large typography, currently serving tokens, recently called history, next waiting queue, and live Realtime sync indicator.
- **Counter Console (`/counter`)**: Staff-only workspace with FIFO **Call Next Visitor** (using PostgreSQL `FOR UPDATE SKIP LOCKED`), **Start Serving**, **Mark as Served**, and **Skip Visitor** (with confirmation dialog).
- **Admin Dashboard (`/admin`)**: Campus-wide analytics, queue creation/activation/pausing, staff-to-counter assignments, and user role management.
- **Queue Assistant**: Clearly labelled mock AI assistant combining rule-based campus guidance with live database queue counts, structured behind a clean provider interface for future LLM API integration.

---

## 1. Creating the Supabase Project

1. Sign in at [supabase.com](https://supabase.com) and click **New Project**.
2. Choose your organization, name the project `queueflow-campus`, set a strong database password, and select a region.
3. Wait for the project to finish provisioning.
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`VITE_SUPABASE_URL`)
   - **anon public key** (`VITE_SUPABASE_ANON_KEY`)

---

## 2. Database Setup (Schema, RLS, Atomic RPCs, Seed Data)

1. Open **SQL Editor** in your Supabase Dashboard.
2. Copy and run the entire contents of [`supabase/schema.sql`](supabase/schema.sql).
   - Creates `profiles`, `queues`, `tokens`, and `staff_assignments`.
   - Adds unique constraint `(queue_id, day, sequence)` and performance indexes.
   - Configures Row Level Security (RLS) policies and role-protection triggers.
   - Creates atomic RPCs: `issue_token`, `cancel_my_token`, `call_next_token`, `update_token_status_staff`, `admin_update_user_role`, and `admin_rollover_default_queues`.
   - Enables Supabase Realtime on `queues`, `tokens`, and `staff_assignments`.
3. Copy and run [`supabase/seed.sql`](supabase/seed.sql) to populate the 5 campus department queues for today.
4. (Optional for quick testing) Under **Authentication → Providers → Email**, you may disable *Confirm email* during local university demos so newly registered test accounts can sign in immediately.

---

## 3. Local Development Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Edit .env and paste VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY

# 3. Start development server
npm run dev
```

Run unit tests and production build checks:

```bash
npm test
npm run build
```

---

## 4. Demo Instructions: Two Simultaneous Visitors

To demonstrate atomic sequential token generation during a viva or live presentation:

1. Open two separate browser sessions (e.g., **Normal Window** signed in as `student1@university.edu` and **Incognito Window** signed in as `student2@university.edu`).
2. Navigate both windows to **Join Queue (`/queues`)** and locate **Examination Department**.
3. Click **Join Queue** in both windows simultaneously.
4. PostgreSQL's `issue_token(p_queue_id)` RPC acquires a row-level lock (`SELECT ... FOR UPDATE`) on the target queue row, serializing concurrent transactions so Student 1 receives e.g. **`EXM-001`** and Student 2 receives **`EXM-002`** — never the same sequence number.
5. Open a third window on **Live Queue Board (`/board`)** and a fourth window signed in as Counter Staff on **Counter Console (`/counter`)**.
6. Click **Call Next Visitor** in the Counter Console — the staff console claims `EXM-001` in strict FIFO order while both **My Token** and **Live Queue Board** update instantaneously via Supabase Realtime.

### Automated 6-Scenario Verification Script

```bash
# Temporarily supply your project's service_role key to create & clean up isolated test users
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key node scripts/verify-scenarios.mjs
```

---

## 5. Deploying to Vercel

1. Push this repository to **GitHub**.
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import your GitHub repository.
3. Vercel automatically detects **Vite** (`npm run build`, output directory `dist`). `vercel.json` is already included for SPA client-side routing.
4. Under **Environment Variables**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Click **Deploy**.
6. In Supabase Dashboard → **Authentication → URL Configuration**, add your Vercel deployment URL (e.g., `https://queueflow-campus.vercel.app`) to **Site URL** and **Redirect URLs**.

