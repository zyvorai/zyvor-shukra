# Users

People sign in to the console with a name and a password. The shared API keys stay for tools: `shukractl`, Prometheus and scripts.

There is **no default account and no default password**. A new daemon has no users. The first admin is created with the admin API key, so only someone who already controls the daemon can make one.

## Turn it on

Run the daemon with a data directory (`-data-dir`). Users are saved there in `users.json` (mode 0600, replaced atomically). Without `-data-dir` the console shows the API token form only and the user endpoints answer `503`.

## Create the first admin

On the daemon host, or anywhere `shukractl` can reach it with the admin key (`SHUKRA_API_KEY` or `~/.shukra/api-key`):

```
shukractl user add alice --role admin
```

It asks for the password twice without echo. In a script: `printf '%s\n' "$PW" | shukractl user add alice --role admin --password-stdin`. A password is never a flag, so it stays out of shell history and the process list.

After that, an admin can add people from the console's **Users** page, or with `shukractl`:

| Command | What it does |
|---|---|
| `shukractl user list` | Name, role, who made it, last sign-in |
| `shukractl user add <name> [--role admin\|readonly]` | Create a user (role defaults to `readonly`) |
| `shukractl user passwd <name>` | Reset someone's password |
| `shukractl user role <name> admin\|readonly` | Change a role |
| `shukractl user remove <name>` | Remove a user |

## Rules

- A name starts with a lowercase letter and has 1 to 32 lowercase letters, digits, `.`, `-` or `_`.
- A password is 12 to 128 characters.
- **admin** can do everything, including manage users. **readonly** can read everything and change nothing, except sign out and change its own password.
- You cannot remove yourself, change your own role, or reset your own password from the Users page (use the account menu, which asks for the current password). That keeps the last admin from locking itself out.
- Removing a user, changing a role or resetting a password ends that user's sessions at once.

## How it is kept safe

- Passwords are hashed with PBKDF2-HMAC-SHA256 (600,000 rounds, a random salt per user) from the Go standard library. The plain password is never saved or logged. Each record stores its own round count, so raising it later still verifies old hashes.
- A wrong password and an unknown name give the same answer, in about the same time.
- 5 failed sign-ins for one name, or from one address, in 5 minutes block further tries for that name or address (`429` with `Retry-After`).
- A session is a random 256-bit token, kept only as a hash in memory. It ends after 12 hours, or 2 hours without a request. A daemon restart signs everyone out.
- Actions a user takes are recorded with `user:<name>` as the actor, like an API key's id.
- Serve the console over TLS when it leaves loopback: the password and token travel in requests.

## API

| Call | Who | Answer |
|---|---|---|
| `GET /api/v1/auth/methods` | anyone | `{available, password, bootstrap}` |
| `POST /api/v1/auth/login` `{username, password}` | anyone | `{token, user, role, expiresAt}` |
| `GET /api/v1/auth/me` | signed in | `{user, role, via, expiresAt?}` |
| `POST /api/v1/auth/logout` | signed in | `204` |
| `POST /api/v1/auth/password` `{current, new}` | a user | `204` |
| `GET /api/v1/users` | admin | `{users: [...]}` |
| `POST /api/v1/users` `{name, password, role}` | admin | `201` |
| `PATCH /api/v1/users/{name}` `{role?, password?}` | admin | `200` |
| `DELETE /api/v1/users/{name}` | admin | `204` |

Send the session token as `Authorization: Bearer <token>`, exactly like a key.
