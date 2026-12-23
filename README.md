# Gaming Zone Manager (Next.js)

PS5 station board, prepaid customer wallets, automatic play-time billing, admin dashboard and superadmin branch control.
Customer, employee, branch-admin, and superadmin accounts use MongoDB-backed authentication.
Gaming businesses can create a tenant account at `/signup`; registration creates a branch-admin login on the Basic plan (or the first available plan) with a 14-day trial and signs the owner in. A new branch workspace starts with one available default station.

## Run
```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start
```

## Desktop app
The Electron desktop app opens `https://gamezone.nenusoft.com/`.

```bash
npm install
npm run desktop
```

To build the Windows installer:

```bash
npm run desktop:build
```

The installer is created in `dist-electron/`.

## Structure
- `app/login` role picker (demo login)
- `app/(app)/board | customers | history | dashboard | stations | tenants` role pages inside the sidebar shell; employees and admins choose per-minute, 30-minute, or hourly billing, wallet funds are automatically applied at session end, and any remainder is payable at checkout; admins manage station rates
- Separate `loans`, `expenses`, and `revenue` pages keep customer credit, operating costs, and earned game/cafe sales distinct; admin and employee expenses are stored in separate ledgers
- Employees and admins can record expenses, convert unpaid session checkouts to customer loans, repay loans, and place paid cafe orders; employee cafe stock is read-only
- Admin inventory manages equipment, games and cafe stock
- `lib/store.jsx` client state and billing logic; branch operational data, including configurable prepaid packages, is stored in MongoDB and synchronized for staff/customer views. Admins can create, edit, activate, deactivate, and delete packages; package sales use the branch's saved package price and credit settings. 30-minute rates include 5 minutes grace, hourly rates include 10 minutes grace, and subsequent blocks are charged in 30-minute increments; each session keeps its starting rates
- Superadmins set a station limit for each branch; new branches default to one station. Branch admins cannot create stations beyond that limit and are asked to contact support to increase it.
- Station admins can pair one ESP32 relay controller to each station, monitor its online status, and request power on/off independently of station availability. The matching two-relay firmware is in `firmware/esp32-station-relay`; each board gets a one-time device key, and its setup hotspot at `http://192.168.4.1/setup` can save the router Wi-Fi name and password. Manual power-on requires a recently connected ESP32; manual power-off can be requested while offline and applies after reconnect. Manual power controls are locked during a session, which controls relay power automatically.
- Branch admin and employee workspaces cache the last server snapshot in Dexie and keep offline branch commands in a durable outbox. Actions update the local workspace immediately, then sync in order after the same account reconnects; server conflicts pause the queue until an admin/employee retries or discards the command. Offline event times are accepted for up to 24 hours (with a five-minute future-clock tolerance). Employee-account creation and password changes require an online connection.
- The app registers a service worker to pre-cache common branch workspace page shells and static assets, and cache other full-page navigations. Offline access requires opening the app on that browser at least once while online and a secure context (HTTPS, or localhost). The last branch user is restored locally only while their server session is unavailable; signing out online clears the cached workspace identity. IndexedDB is device-local and is not encrypted, so use offline access only on a trusted device.
- `components/` Shell, Modal/Icons, TopUp

## Superadmin authentication (MongoDB)
Superadmin sign-in is verified against MongoDB accounts. The platform supports both the primary and secondary Superadmin configured by `SUPERADMIN_USERNAME` / `SUPERADMIN_PASSWORD` and `SUPERADMIN_USERNAME2` / `SUPERADMIN_PASSWORD2`; each account is added on its first successful sign-in, and existing accounts are preserved. Branch records, plans, license payments, public downloads, demo videos, and platform audit entries are stored in MongoDB. Branch admins, employees, and customers are authenticated against tenant-scoped MongoDB data; passwords are stored as bcrypt hashes.

1. Copy `.env.example` to `.env.local`.
2. Set each configured Superadmin password to a unique password with at least 8 characters. Use a longer password for better security, especially on a public deployment.
3. Replace `AUTH_SECRET` with a random value of at least 32 characters. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
4. Ensure MongoDB is running locally, or set `MONGODB_URI` to your MongoDB connection string.
5. Restart the Next.js server. Each configured Superadmin account is created in MongoDB with a bcrypt-hashed password on its first successful sign-in; subsequent sign-ins use the stored account. Existing Superadmin accounts are not removed or overwritten. The first platform visit migrates the existing browser's branch, plan, payment, resource, audit, and branch-admin data into MongoDB. On the first branch-admin sign-in, that browser's branch operational data is initialized in MongoDB; subsequent branch changes synchronize with MongoDB and customer sessions can read only their own dashboard data.

For deployment, configure `MONGODB_URI`, `AUTH_SECRET`, and the bootstrap Superadmin username/password variables in your hosting provider's server-side environment settings, then restart or redeploy. `.env.local` is for local development and is not automatically deployed. On the first sign-in, the configured Superadmin password must be at least 8 characters; for a public deployment, use a unique password longer than the minimum. After the account is created, sign in and open **Account → Change password** to set a new password. Password changes are saved in MongoDB, so the new password continues to work after future deploys and does not need to match `SUPERADMIN_PASSWORD`. Keep the bootstrap variables configured for any additional Superadmin account that has not signed in yet.

Authentication sessions are stored in signed HTTP-only cookies and revalidated against active MongoDB accounts. Superadmin, branch-admin, and employee password changes are saved in MongoDB. Branch changes use authenticated server commands that validate permissions and perform billing and wallet updates on the server. The client reads MongoDB snapshots and refreshes them periodically; Dexie stores the branch snapshot and offline command outbox, while localStorage is used only during the one-time migration of existing platform or branch data.
Deleting a branch removes its platform listing, admin login, and associated payment history; the platform audit entry is retained.
Superadmins can edit a payment's amount, method, and reference or delete its record. These actions retain an audit entry and do not change branch renewal dates or access.
Superadmins can create, update, and delete plans; a plan cannot be deleted while branches are assigned to it.

The Employee and Admin demo buttons use `DEMO_EMPLOYEE_USERNAME`, `DEMO_EMPLOYEE_PASSWORD`, `DEMO_ADMIN_USERNAME`, and `DEMO_ADMIN_PASSWORD` from the server environment. These credentials are returned to the public login page to support the demo buttons, so configure demo-only credentials and do not use real staff credentials.

In development, the first sign-in with either configured demo account creates a `Gaming Zone Demo` tenant in MongoDB with sample branch data and working admin and employee accounts. Seeding is idempotent and does not replace existing platform or branch records. In production, demo seeding is disabled unless `DEMO_SEED_ENABLED=true` is explicitly set. Use unique demo-only credentials before enabling demo access publicly.

## Backend data and commands
MongoDB stores platform records and each tenant's branch workspace. Branch actions are sent to authenticated `/api/branch/commands` endpoints, validated against the current branch version, and saved with optimistic concurrency. Session billing is calculated on the server using the same rules as the live timer display. Configure a reachable MongoDB instance and a random `AUTH_SECRET` of at least 32 characters before running the app.

### ESP32 station relay
In **Stations & rates**, select **ESP32 setup** for a station and generate a pairing key. Each station requires a unique key and ESP32. Enter the key and router Wi-Fi details in the ESP32 setup page; no firmware reflash is needed to pair or update a key. The setup access point is `GameZone-Setup` (password `gamezone123`); connect to it and open `http://192.168.4.1/setup`. The relays use GPIO 22 and 23 with active-low logic by default; change those constants to match the board wiring. Starting a live-board session turns both relays on, pausing turns both off, resuming turns both on, and ending turns both off. The firmware polls `/api/esp32/desired` over verified HTTPS. Pairing keys are hashed for authentication and encrypted at rest so branch admins can copy the same key again. Encryption uses `AUTH_SECRET`; keep it stable to preserve key recovery. Existing keys created before encrypted storage was added must be rotated once before they can be copied again. Unpairing revokes the key.
