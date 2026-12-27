# Deployment

The portfolio demo runs on a VPS behind Cloudflare and Caddy. The private
updater polls `demo` when enabled. It tests a candidate before switching the
proxy, so a successful push alone does not confirm a running release.

The production image:

- installs backend Python dependencies
- builds the React frontend
- serves the built frontend from FastAPI
- includes the committed `data/demo` snapshot when built from `demo`
- rebuilds the demo manifest and the pitcher and team indexes inside the image, without fetching data
- uses same-origin API requests in production

## Local Production Check

From the repo root on `demo`:

```powershell
docker build -t relay-demo .
docker run --rm -p 8000:8000 relay-demo
```

Then open:

```txt
http://localhost:8000
```

Useful checks:

```txt
http://localhost:8000/health
http://localhost:8000/pitchers
http://localhost:8000/cache/metadata
```

## VPS

Install changes to the private updater before releasing code that depends on
them. Merge tested `main` into `demo` to retain the snapshot. After promotion,
check the active revision, `/health`, `/pitchers` and `/cache/metadata` on
the public site, then open a pitcher profile. For hosted AI, see
[Optional Cloudflare AI](#optional-cloudflare-ai).

## Legacy Render Setup

The Render Blueprint (`render.yaml`) targets `demo` and checks `/pitchers`.
For a web service created manually, set these values in the existing service's
dashboard. Editing the Blueprint alone does not change a standalone service.

Recommended setup:

1. Make sure the GitHub `demo` branch includes the verified app and snapshot.
2. Under Settings, set Branch to `demo`. Leave Root Directory empty so the
   repository-root Dockerfile can copy `data/demo/`. Save and, if needed, use
   Manual Deploy > Deploy latest commit.
3. Confirm `/pitchers` returns a nonempty list, then set Health Check Path to
   `/pitchers`. The bundled demo opens the Parquet file at startup. The route
   can serve a prebuilt index, so also verify a real query. `/health` only
   checks the process.
4. Check `/cache/metadata` against the snapshot counts in
   [the demo README](../data/demo/README.md). Expect `source: "manifest"` in
   the packaged demo. Open a known pitcher profile and run an Ask Relay example.

If `/health` succeeds but `/pitchers` reports a missing `statcast_sample.parquet`,
that filename is the last fallback. Check the live deploy's commit against
`demo`, the Docker build context, and any mount hiding `/app/data`. Do not
rename the snapshot or add a legacy sample file.

The app does not need a separate frontend deployment when using this Docker path.

## Optional Cloudflare AI

**Built with Llama.** The hosted option uses [Llama 3.3 70B](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
via Workers AI ([model license](https://www.llama.com/llama3_3/license/)). The model runs at Cloudflare, not on the VPS.

1. Check that the account uses **Workers Free**, not Workers Paid. Use a separate
   free account if necessary. Keep prepaid credits and paid upgrades off. The
   [free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)
   is 10,000 Neurons per day across the account, not 10,000 questions. On Free,
   exhaustion means requests fail; Paid allows overages. Relay cannot verify or
   enforce your Cloudflare plan. VPS hosting is separate.
2. Follow [Workers AI REST API setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
   to create a dedicated Workers AI token scoped to that account and get its
   32-character Account ID. Do not use a Global API Key.
3. Set these backend variables at runtime. The managed VPS loads an optional
   root-only environment file when creating each Relay container. A missing
   file or incomplete credentials leave built-in parsing available. Changes
   require container recreation; installing the updater alone does not change
   the running container.

   | Name | Value |
   | --- | --- |
   | `RELAY_NL_PARSER` | `cloudflare` (already the managed VPS default) |
   | `CLOUDFLARE_ACCOUNT_ID` | Account ID |
   | `CLOUDFLARE_API_TOKEN` | Dedicated token, without a Bearer prefix |

   Never put credentials in Git, the Blueprint, the frontend, or a `VITE_` variable.
4. Check `GET /query/capabilities` for `{"cloudflare_enabled":true}`. This checks
   configuration, not account permissions or provider availability. Reload Home,
   check **Allow hosted AI**, and try **Which offerings did Tarik Skubal prefer
   with two strikes against lefties in August 2025?** Look for
   `parser: "cloudflare"` on the browser's `POST /query` response. Verify the
   view and filters separately: the parser label alone does not prove the model
   chose correctly. A pitch mix result should have 29 pitches, including 12
   four-seamers. **What was Tarik Skubal reaching for with two strikes against
   lefties in August 2025?** uses `rule_based` with either checkbox setting.
5. To disable, set `RELAY_NL_PARSER=rule_based` and redeploy. Remove the token
   and revoke it in Cloudflare if no longer needed.

The app limits *attempts* to five per visitor per rolling minute, 100 per UTC
day per process, and one in flight. This is not a billing cap: counters reset
on backend restarts and are not shared across multiple workers.
Visitor IPs are a best-effort fairness signal, not authentication. Provider
timeouts and temporary capacity errors pause calls for a minute, authorization
failures for 15 minutes, and [free allocation exhaustion](https://developers.cloudflare.com/workers-ai/platform/errors/)
for the rest of the UTC day in the running process. During these pauses,
normal searches continue. No automatic retries.

### Proxy and rate limits

Keep `RELAY_TRUST_CADDY` unset for standalone deployments. The VPS publishes
only on loopback, uses a dedicated Docker network and one worker, and sets
`FORWARDED_ALLOW_IPS` to the empty string so Uvicorn preserves its socket peer.
With `RELAY_TRUST_CADDY=1`, a local peer may supply a single
[Caddy-replaced X-Forwarded-For](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers).
Only when that address belongs to a [known Cloudflare edge](https://www.cloudflare.com/ips/)
does Relay use a single valid `CF-Connecting-IP`. Direct requests cannot pick a
visitor bucket with that header. Review the ranges in `backend/app/api/nl_query.py`
when the provider changes them. Unknown edges can share a limit. Reassess
this trust boundary before changing Caddy's proxy settings or exposing the port.

## Data

`demo` serves the committed snapshot at:

```txt
data/demo/statcast.parquet
data/demo/statcast_manifest.json
```

`main` does not include a pitch cache. Local development on either branch can use the ignored active cache:

```txt
data/statcast.parquet
data/statcast_manifest.json
```

If the active local cache is missing, the backend falls back to the demo cache
when present. To run a `main` image with a cache already available on the local
host:

```powershell
docker build -t relay .
docker run --rm -p 8000:8000 --mount "type=bind,source=$((Resolve-Path data).Path),target=/app/data,readonly" relay
```

Merge code from `main` into `demo` when releasing the portfolio build. Keep
snapshot updates on `demo` and do not merge that branch back into `main`.
