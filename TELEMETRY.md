# Rosetta DBT Studio Telemetry

Rosetta DBT Studio is open-source (AGPL-3.0) and built on a **privacy-first, lightweight** telemetry model that sends compact, allowlisted **JSON event batches** over HTTPS with **zero third-party telemetry SDKs**.

## Summary

- **Enabled by default (easy opt-out)**: Anonymous usage and scrubbed crash diagnostics are enabled by default in production releases and can be turned off during Setup, anytime in **Settings -> Privacy & Telemetry**, via `DO_NOT_TRACK=1` / `ROSETTA_TELEMETRY_DISABLED=1`, or fleet-wide via enterprise `policy.json`.
- **Two independent controls**:
  - **Anonymous Usage Analytics** (default: **On**) — app lifecycle, updates, OS/arch/distribution, startup timing, setup completion, and managed runtime install outcomes.
  - **Crash & Error Diagnostics** (default: **On**) — scrubbed IPC handler failures, uncaught exceptions, renderer/child process crashes, and unhandled renderer errors.
- **Inspect every payload**: View the last 200 transmitted JSON batches in **Settings -> Privacy & Telemetry -> Telemetry Audit Log** (stored locally at `<userData>/telemetry/audit.jsonl`).
- **Strictly anonymous identity**: Uses a random UUID v4 (`installationId`) stored locally under `<userData>/telemetry/state.json`. It is never linked to your Rosetta Cloud account or email, and you can reset it at any time in Settings.
- **No raw IP storage**: Our edge ingestion proxy strips client IP addresses before forwarding to our self-hosted collector and retains at most a 2-letter ISO country code.

---

## Strictly Never Collected

Rosetta DBT Studio **never** collects:

- SQL queries, dbt model SQL/Jinja, YAML files, or query result rows.
- Database hostnames, ports, connection strings, database/schema/table/column names.
- Passwords, API keys, OAuth tokens, SSH/GPG keys, or keystore entries.
- Local file paths, folder names, project names, git remote URLs, branch names, or commit messages.
- AI prompts, system prompts, attachments, model responses, or tool inputs/outputs.
- Machine hostnames (`os.hostname()`), OS usernames, email addresses, Rosetta Cloud user IDs, MAC addresses, or hardware serial numbers.
- DOM autocapture, keystrokes, or screen/session recordings.

All events are validated against strict allowlisted Zod schemas and passed through an automated PII/path/secret scrubber before export.

---

## Exact Data Collected (When Enabled)

### Shared Environment Resource Fields

| Field | Example | Notes |
| :--- | :--- | :--- |
| `app_version` | `2.0.0` | App version |
| `env` | `production` | Environment |
| `os` | `darwin`, `win32`, `linux` | OS family |
| `os_version` | `15.2` | Major.minor version only |
| `arch` | `arm64`, `x64` | CPU architecture |
| `distribution` | `dmg`, `nsis`, `deb`, `rpm`, `flatpak`, `targz` | Package format |
| `cpu_bucket` | `1-3`, `4-7`, `8-15`, `16+` | Coarse CPU bucket |
| `memory_gb_bucket` | `<8`, `8-15`, `16-31`, `32+` | Coarse RAM bucket |

### Events

| Event Name | Category | Properties |
| :--- | :--- | :--- |
| `app.installed` | `usage` | `version`, `distribution` |
| `app.updated` | `usage` | `version`, `previous_version`, `distribution` |
| `app.launched` | `usage` | `is_first_run`, `startup_ms`, `startup_bucket_ms` |
| `app.session_ended` | `usage` | `duration_bucket_min`, `quit_reason` |
| `setup.started`, `setup.completed`, `setup.skipped` | `usage` | `duration_bucket_s`, `selected_runtimes_count`, `skipped` |
| `runtime.install_completed` | `usage` | `runtime_type`, `success`, `cancelled`, `duration_bucket_ms` |
| `runtime.install_failed` | `usage` / `crash` | `runtime_type`, `cancelled`, `duration_bucket_ms`, `error_code`, `error_name` |
| `daily.summary` | `usage` | `date_utc`, `counters` |
| `app.update_check_failed` | `crash` | `error_name`, `error_code`, `stage` |
| `error.ipc_failed` | `crash` | `ipc_channel`, `error_name`, `error_code`, `sanitized_message` |
| `error.uncaught_main`, `error.unhandled_rejection` | `crash` | `error_name`, `error_code`, `sanitized_message`, `top_app_frame` |
| `error.process_gone` | `crash` | `process_type`, `reason`, `exit_code` |
| `error.renderer_unhandled` | `crash` | `route_group`, `error_name`, `sanitized_message` |

---

## Endpoint & Payload Format

- **Default endpoint**: `https://telemetry.rosettadb.io/v1/events` (configurable via `ROSETTA_TELEMETRY_ENDPOINT` or enterprise `policy.json`).
- **Batching & offline resilience**: Events are buffered in memory (up to 50 events, flushed every 60s and within a 1500ms shutdown budget). When enabled and offline, failed JSON batches are buffered locally in `<userData>/telemetry/queue.jsonl` (capped at 500 batches / 2 MiB / 7-day TTL) and retried with exponential backoff. Disabling either toggle immediately purges buffered and queued events for that category.
- **Factory Reset**: Running **Settings -> General -> Factory Reset** deletes `<userData>/telemetry/` completely.

Example `POST /v1/events` batch:
```json
{
  "schema_version": 1,
  "sent_at": "2026-12-21T10:55:00.000Z",
  "resource": {
    "app_version": "2.0.0",
    "env": "production",
    "os": "darwin",
    "os_version": "15.2",
    "arch": "arm64",
    "distribution": "dmg",
    "cpu_bucket": "8-15",
    "memory_gb_bucket": "16-31"
  },
  "installation_id": "a7f3c9d2-...",
  "session_id": "4e12b8a1-...",
  "events": [
    {
      "name": "app.launched",
      "category": "usage",
      "ts": "2026-12-21T10:54:58.120Z",
      "attrs": {
        "is_first_run": false,
        "startup_ms": 840,
        "startup_bucket_ms": "<1000"
      }
    }
  ]
}
```

---

## How to Opt Out or Override

1. **Setup Wizard & In-App Settings**: Uncheck either or both options in **Setup Wizard → Privacy & Telemetry**, or switch them off anytime in **Settings -> Privacy & Telemetry** (takes effect immediately without restarting).
2. **Environment Variables**:
   - `DO_NOT_TRACK=1` (honors [consoledonottrack.com](https://consoledonottrack.com))
   - `ROSETTA_TELEMETRY_DISABLED=1`
   - Automatically disabled under `CI=true`, `E2E_TESTING=true`, `NODE_ENV=test`, and `NODE_ENV=development` (unless `ROSETTA_TELEMETRY_DEBUG=true`).
3. **Enterprise Machine-Wide Policy (`policy.json`)**:
   IT administrators can lock telemetry off fleet-wide or redirect export to an internal collector by placing a `policy.json` file at:
   - **macOS**: `/Library/Application Support/rosetta-dbt-studio/policy.json`
   - **Linux**: `/etc/rosetta-dbt-studio/policy.json`
   - **Windows**: `%ProgramData%\rosetta-dbt-studio\policy.json`

   Example:
   ```json
   {
     "telemetry": {
       "disabled": true
     }
   }
   ```
4. **Custom Endpoint Override**:
   Set `ROSETTA_TELEMETRY_ENDPOINT=https://telemetry.internal.company.com` (or `OTEL_EXPORTER_OTLP_ENDPOINT` / `telemetry.otlpEndpoint` inside `policy.json`) to route plain JSON batches to your own self-hosted receiver.
