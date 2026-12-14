# Private Chat

A private, temporary, admin-controlled chat platform. There is **no public registration** —
only a single Admin exists. The Admin creates chat rooms and generates password-protected
invites that guests use to join. Multiple guests can share the same invite.
Everything (rooms, invites, messages, presence) lives in
PostgreSQL, and messaging happens in real time over Socket.IO.

---

## Tech Stack

| Layer          | Technology                              |
|----------------|------------------------------------------|
| Frontend       | React 18, TypeScript, Tailwind CSS, Vite |
| Backend        | Node.js, Express.js, Socket.IO           |
| Database       | PostgreSQL                                |
| Auth           | JWT (separate admin & guest tokens)      |

---

## Project Structure

```
private-chat/
├── backend/
│   ├── database/
│   │   ├── schema.sql          # Full DB schema (tables, indexes, triggers)
│   │   └── seed.js             # Creates/resets the single Admin account
│   ├── src/
│   │   ├── config/             # env.js, db.js (pg pool)
│   │   ├── controllers/        # auth, rooms, credentials, messages
│   │   ├── middleware/         # JWT auth, validation, error handling
│   │   ├── routes/             # Express routers
│   │   ├── sockets/            # Socket.IO connection/message handler
│   │   ├── utils/              # id/credential generators, logger
│   │   ├── app.js              # Express app (security, routes)
│   │   └── server.js           # HTTP + Socket.IO bootstrap
│   ├── .env.example
│   ├── Dockerfile
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/                # axios client, auth/rooms API calls, socket client
│   │   ├── components/         # Button, Input, Modal, MessageBubble, etc.
│   │   ├── context/            # AuthContext, ThemeContext
│   │   ├── hooks/               # useChatSocket
│   │   ├── pages/               # AdminLogin, AdminDashboard, ChatRoom, RoomLogin, Error
│   │   ├── types/                # Shared TypeScript interfaces
│   │   ├── App.tsx               # Router configuration
│   │   └── main.tsx
│   ├── .env.example
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
└── docker-compose.yml
```

---

## Option A — Run with Docker Compose (fastest)

Requires Docker + Docker Compose.

```bash
cd private-chat
cp backend/.env.example backend/.env   # optional, compose sets sane defaults
docker compose up --build
```

This starts PostgreSQL, applies `schema.sql` automatically (via the Postgres init
volume), builds the backend, and builds/serves the frontend with nginx.

- Frontend: http://localhost:8080
- Backend API: http://localhost:5000

Then seed the admin account (one-time):

```bash
docker compose exec backend node database/seed.js admin YourStrongPassword123
```

---

## Option B — Run manually (local development)

### 1. PostgreSQL

Create a database and apply the schema:

```bash
createdb private_chat
psql -d private_chat -f backend/database/schema.sql
```

### 2. Backend

```bash
cd backend
cp .env.example .env
# Edit .env: set DATABASE_URL and a strong JWT_SECRET (e.g. `openssl rand -hex 64`)
npm install
npm run db:seed -- admin YourStrongPassword123   # creates the Admin account
npm run dev                                       # starts on http://localhost:5000
```

### 3. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev     # starts on http://localhost:5173, proxies /api and /socket.io to :5000
```

Open http://localhost:5173, log in as admin at `/admin/login`, create a room, and
create an invite to share with guests.

---

## How It Works

**Admin flow**
1. Admin logs in at `/admin/login` with the one seeded account.
2. From `/admin/dashboard`, the Admin creates chat rooms, creates password-protected
   invites with optional expiry, views online users, removes
   users, and closes, reopens or deletes rooms.
3. Copy the invite link and room password from the invite dialog. The backend stores
   the bcrypt hash of the password.

**Room history and owner access**

- Chat history has no automatic expiry. Closing a room pauses access and preserves
  the conversation. Participants can still delete their own individual messages.
- Deleting a room removes its history, voice notes, invites and owner code. The
  owner can then create a new room using the same number and a new code.
- For an old access code without a room, verify the requester's mobile number
  before choosing **Review request** → **Clear access code**. An old request
  cannot be used to remove a room created later.

**Guest flow**
1. Guest opens the full invite link provided by the room owner.
2. Enters their display name and the room password.
3. On success, receives a short-lived guest JWT and is redirected into the live
   chat room, connecting over Socket.IO for real-time messaging, typing
   indicators, and presence.
4. Multiple guests can join with the same invite link and password.

---

## Security Notes

- Passwords (admin and guest credentials) are hashed with **bcrypt** — plaintext
  is never persisted.
- **JWT** tokens are role-scoped (`admin` vs `guest`) and validated on every
  REST call and Socket.IO connection.
- **express-validator** validates and sanitizes all inputs.
- **Parameterized SQL queries** (via `pg`) prevent SQL injection.
- **Helmet** sets secure HTTP headers; React's default escaping plus `helmet`'s
  CSP-friendly defaults mitigate XSS. All chat content is rendered as text, never
  raw HTML.
- **express-rate-limit** throttles login endpoints against brute-force attempts.
- Deploy behind HTTPS/TLS (terminate at nginx, a reverse proxy, or a load
  balancer) in production — the app is HTTPS-ready but does not terminate TLS
  itself.

---

## Environment Variables

See `backend/.env.example` and `frontend/.env.example` for the full list. At
minimum, set a strong, random `JWT_SECRET` before deploying anywhere real.
## Production messaging and media

Deploy the backend to Render and the frontend to Netlify. Set `DATABASE_URL` to the hosted PostgreSQL connection string. At startup the backend initializes an empty schema or applies additive media migrations to the existing schema. The `db:migrate` command runs the same schema setup without starting the server.

To create the first admin on a new database, set `BOOTSTRAP_ADMIN_HASH` to a bcrypt hash of a unique password. The startup routine creates the `admin` account only while the admin table is empty. Remove the variable after confirming the first sign-in.

- `CORS_ORIGIN` should be the Netlify site origin. Build the frontend with `VITE_API_URL` set to the Render origin.
- Calls use WebRTC with STUN by default. Set `WEBRTC_ICE_SERVERS` on Render to a JSON array of ICE servers with a TURN relay for networks that block peer-to-peer connections.
- Guests can enable **Room notifications** in chat settings. Alerts appear while the room is open in a background tab or another app is in focus. For delivery when the room tab is closed or suspended, generate VAPID keys with `cd backend && npm exec -- web-push generate-vapid-keys --json`. Set `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`, and `PUSH_SUBJECT` (a `mailto:` contact) on Render. On supported iPhones and iPads, add the app to the Home Screen first.
- Owners sign in with their mobile number and a 6–12 digit access code they choose. One room is allowed per registered number. Only its owner can create or revoke guest invites. Admins can view and moderate rooms from the dashboard. The app stores a stable owner key secret in PostgreSQL. On the first upgrade it adopts the existing `PHONE_OWNER_SECRET` if configured. Owners who forget their code can send a deletion request to the admin. An approved request closes the old room and releases the number for a new access code.
- Voice notes live in PostgreSQL and follow room history deletion. The original file attachment storage still uses the backend filesystem. Use persistent storage if attachments must survive a server restart.
