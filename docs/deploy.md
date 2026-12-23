# Deploy

One image, one port, one directory.

```
ghcr.io/reeywhaar/taskio:latest
```

## Environment

| variable | default | meaning |
| --- | --- | --- |
| `TASKIO_PUBLIC_URL` | *required* | The address you open in a browser |
| `TASKIO_DATA_DIR` | `/data` | Where `taskio.db` lives. Fixed in the image; a variable for local runs |
| `TASKIO_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `TASKIO_BACKUP_URL` | — | A backup agent to post archives to. Unset, taskio takes none |
| `TASKIO_TRUSTED_PROXIES` | `private` | Whose `X-Forwarded-For` is believed. See [Behind a proxy](#behind-a-proxy) |

**There is no config file.** Five variables do not want one, and the two things an operator
actually adjusts — the mail relay and the asset limits — live in the database, where they are a
form field and a test send rather than a redeploy. The environment is for what must be true
before the process starts; neither of those is.

**The web directory is a constant and the data directory is a variable**, which looks
inconsistent and is not. Both are fixed at one path inside the image, so neither is something an
operator changes. The difference is what happens when the path is wrong: a missing bundle is the
placeholder page, so a checkout that never builds the frontend runs perfectly well against a
`/srv/web` that does not exist — while a missing data directory refuses to start, by design,
which would make a bare `go run .` impossible without somewhere to point it. The variable exists
for that, and for tests.

## Behind a proxy

Two things read the caller's address: the rate limiters, which bucket on it, and a token, which
records where it was last used. Behind a proxy the connection comes from the proxy, so the caller
is read from `X-Forwarded-For` — but only when the connection comes from a trusted proxy, since
from anybody else the header is the caller's own claim, and believing it would let them pick a
fresh rate-limit bucket on every request.

`TASKIO_TRUSTED_PROXIES` names the trusted proxies: addresses, ranges, `private`, or `none`,
separated by commas or spaces.

| setup | value |
| --- | --- |
| Proxy on the same host or Docker network | `private`, the default |
| Proxy on another machine | its address, e.g. `198.51.100.3` |
| A CDN in front of that proxy | `private` plus the CDN's published ranges |
| No proxy, or the port is reachable without it | `none` |

`private` is 10/8, 172.16/12, 192.168/16, fc00::/7 and loopback. It assumes every caller with
such an address is yours; where that is not so, name the proxy itself instead.

The header is read right to left. Each proxy appends who it accepted, so the first hop that is
not a trusted proxy is the caller, and anything before it is whatever the caller sent. Your proxy
must set the header: Caddy does by default, nginx needs
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`. `X-Real-IP` is never read: a
proxy that does not set it passes the caller's along.

Rootless Docker and Podman can deliver every connection from one private address, so a caller
reaching the port directly looks like the proxy. Keep that port unpublished, or set `none`.

## Banning with fail2ban

Every refusal at the door is one `WARN` line with the caller's address first, read the same way
as above, so it is only right once the proxy is trusted:

```
time=2026-11-22T09:14:03.120Z level=WARN msg="sign-in refused" ip=203.0.113.9
time=2026-11-22T09:14:05.871Z level=WARN msg="token refused" ip=203.0.113.9
```

| message | when |
| --- | --- |
| `sign-in refused` | a wrong password, or an account that does not exist; the two read the same |
| `sign-in rate limited` | too many tries for one account, or for the whole instance |
| `token refused` | a token that is not one of ours, or its account disabled. One of ours that was revoked or has expired is not here: whoever holds it was given it, and is not guessing |
| `token rate limited` | too many token requests from one address |
| `link refused` | an invitation or recovery link that is not one of ours |
| `link rate limited` | recovery links being tried faster than sign-ins are allowed |

The username that was tried is never written: it is sometimes a password typed into the wrong
field. A recovery link that was ours, used or out of date, is not counted; a used invitation is,
once.

A filter, `/etc/fail2ban/filter.d/taskio.conf`. The optional backslashes match the same line inside
Docker's JSON log, which escapes the quotes:

```ini
[Definition]
failregex = msg=\\?"(?:sign-in refused|sign-in rate limited|token refused|token rate limited|link refused|link rate limited)\\?" ip=<HOST>
```

And a jail, `/etc/fail2ban/jail.d/taskio.local`:

```ini
[taskio]
enabled  = true
filter   = taskio
logpath  = /var/lib/docker/containers/*/*-json.log
maxretry = 10
findtime = 10m
bantime  = 1h
```

With the container logging to journald instead, `backend = systemd` and
`journalmatch = CONTAINER_NAME=taskio` replace `logpath`.

The ban has to land where the caller's packets do. With the proxy on the same host the default
works, since it is the proxy's port that is blocked. A port Docker publishes straight from the
container goes around the host's `INPUT` chain, and wants `chain = DOCKER-USER`. Behind a proxy
on another machine or a CDN, a firewall here never sees the caller at all: run fail2ban there,
or have the CDN do the banning.

## `TASKIO_PUBLIC_URL`

Required, validated at startup, and never inferred from a request. `Host` and
`X-Forwarded-Host` are both client-supplied, so an invitation link built from one is an
invitation link a stranger controls.

It decides four things: whether the session cookie carries `Secure`, what invitation links say,
what recovery mail says, and the base URL `/docs` hands an agent.

A trailing slash is trimmed. A path is refused — taskio serves from the root, and a prefix
would produce links that half work.

## The data directory

```sh
docker run -d --name taskio \
  -e TASKIO_PUBLIC_URL=https://taskio.example.com \
  -v taskio-data:/data \
  -p 8080:80 \
  ghcr.io/reeywhaar/taskio:latest
```

**The image declares no `VOLUME`, and a missing data directory refuses to start.**

A `VOLUME` directive makes docker invent an anonymous volume whenever nobody mounts anything.
That litters the host with orphaned volumes nobody can name, and — worse — it hides the
mistake: the container runs, the database is written somewhere, and the data disappears the
next time the container is replaced. Silently, and noticed once the accounts are gone.

So there is no directive, and `serve` checks the directory exists before it opens anything. A
forgotten `-v` is a startup error naming the flag.

**taskio never creates the directory.** Mounting it is the operator's statement about where the
data lives. Inventing one would be taskio guessing at that, quietly and wrongly.

## Port

`:80` inside the container, not configurable. Remap it with `-p`. A port number inside a
container is not a thing an operator should have to think about twice.

## Getting back in

Three ways, and the last one needs nothing but a shell on the host:

```
docker exec taskio taskio invite --role admin   # a link that makes an account
docker exec taskio taskio recover <username>    # a link that sets a password on one
```

`recover` prints a link to `/recover/<token>`, good for a week and usable once. It changes
nothing when it is issued — the account carries on with the password it has until somebody
walks through the link — so it is safe to mint for somebody who turns out to have been fine.
Spending one ends every session that account had, which is the point: the likeliest reason to
be here is that somebody else has one.

The same link can be issued from the admin page, per person, and read once. Where a relay is
configured, somebody locked out can also ask for one themselves at the login form; it goes to
the address their account has proved, and nowhere else. An instance with no relay offers
nothing there, and the two commands above are the whole of it.

## The image

Multi-stage, and the stages do not depend on each other.

- **Go stage** cross-compiles: `CGO_ENABLED=0`, `-trimpath`, version stamped through
  `-ldflags`. `modernc.org/sqlite` is pure Go, which is what keeps this static.
- **Node stage** builds the bundle and the docs page. It arrives with `web/`.
- **`COPY` path by path**, not a `.dockerignore`. An allowlist cannot accidentally admit
  `web/node_modules` or a local `data/`.
- **Alpine runtime with `ca-certificates`** — the mail relay and the backup agent are both
  reached over TLS.
- **`HEALTHCHECK` runs `taskio healthcheck`**, a second process asking the first, so the image
  needs no HTTP client and a wedged server fails it.

## Tags

A push to `main` that passes the tests moves two tags onto one image:

| tag | what it means |
| --- | --- |
| `:latest` | whatever was published last. Fine for a first look, and a pin to nothing |
| `:v1` | this line of the software, fixes included. What a deployment pins to |

A rollback names an earlier image by its digest, `ghcr.io/reeywhaar/taskio@sha256:…`, which the
package's page lists for every version pushed.

There is no release number to keep in step with. If something ever breaks compatibility, `:v2`
is what it would be published under, beside a `:v1` that keeps getting fixes.

What the binary says it is, is the commit it was built from: stamped through `-ldflags`, printed
by `taskio version`, and on the startup line. It is the one fact about a build that is true
without anybody maintaining it.

## The bundle is read from disk, not embedded

`serve` hands the static server an `os.DirFS` over `/srv/web`, walked once at startup.

Embedding would make every stylesheet an input to the Go compiler, so a one-line CSS change
would invalidate the layer that compiles and relinks the binary. Reading from disk is what lets
the two image stages be independent, and what lets `go test ./...` pass with no frontend build
present.

A missing bundle is the placeholder page rather than a failure.

## CI

`test` → `publish` → `notify`, on push to `main` and by `workflow_dispatch`.

Publishing on every push is safe because `publish` needs `test`: a red build skips it rather
than shipping a broken image as `latest`. That dependency is the whole gate.

`publish` pushes `:latest` and `:v1`, then smoke-tests the image by the digest it pushed.

## Backups

Set `TASKIO_BACKUP_URL` to a backup agent and taskio posts it a gzipped `VACUUM INTO` snapshot
of the database. Leave it unset and taskio takes no backups at all. The snapshot is written to a
`backup-*` folder in the data directory and removed once sent; one left by a process killed
mid-pass is removed on the next start.

```
taskio ──POST archive──▶ agent ──▶ wherever the agent was told
       (no credential)    (holds the token, names the file, prunes old ones)
```

**taskio holds no credential, no provider, no bucket and no retention policy.** It decides when
to back up and what goes in the archive; everything after that belongs to the agent. A
compromised taskio container cannot read, overwrite or delete a single existing backup — it has
nothing to authenticate with and nothing to point at. It can only hand over one more archive.

### A copy goes out on meaningful content change, and at no other time

The loop looks every twelve hours and sends only when something was actually written since the
last archive the agent accepted. Tasks come and go, so at most half a day of them is at stake.

Meaningful excludes four things. A session's `last_seen_at` and address and a token's
`last_used_at` are the process noticing itself rather than somebody writing something down.
Agent access is throwaway: issuing, extending, narrowing, revoking or sweeping an access link or
its token sends nothing. So is a room and what is said in it, which is kept a week. And a save that sets identical values is not a change: content updates
carry their own comparison in the `WHERE` clause, so `RowsAffected` is zero when nothing
differed.

A restart sends one archive, because a process that has just started may be on a volume nobody
has a copy of yet.

### There is no heartbeat

An archive is never sent to say *nothing happened*. An instance nobody has touched since Tuesday
sends nothing, for as long as that lasts.

The case against: an agent receiving copies only when somebody adds a task cannot tell a broken
taskio from a quiet one. That is answered by `/healthz`, which says whether this instance is up,
continuously, to anything that asks. (It also names the frontend build it serves, which is how an
open tab learns it is older than the server.) A periodic archive would be a second liveness signal
carrying one bit in a few hundred megabytes, on a schedule too coarse to alert from. *Is it
running* is monitoring; *is there a copy of what it holds* is answered by the copy being current.

### Restoring

Stop the container, extract the archive into the data directory, start it again. Everybody stays
signed in, because sessions are in the same file.

The archive carries every password hash on the instance and every image anybody has pasted, so
it is worth the same care as the directory itself.

## With a backup agent

```yaml
services:
  taskio:
    image: ghcr.io/reeywhaar/taskio:latest
    environment:
      TASKIO_PUBLIC_URL: https://taskio.example.com
      TASKIO_BACKUP_URL: http://backup:8080/backup
    volumes: [taskio-data:/data]
    ports: ["8080:80"]

  backup:
    # The agent holds the token and decides where archives end up.
    image: ghcr.io/reeywhaar/backio-agent:latest
    environment:
      # …destination and credential, which are the agent's business

volumes:
  taskio-data:
```

**An example shows the smallest thing that works.** Everything else — the log level, the data
directory, anything that exists for a checkout rather than a deployment — is in the table above
and stays out of here. An example carrying a variable nobody needs teaches that it is required,
and it gets copied into every deployment thereafter.
