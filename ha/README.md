# Pocket Oracle for Home Assistant

Optional Home Assistant (HA) package that reads Pocket Oracle's local API and shows the laptop on a
wall display. It also adds buttons for volume and media keys. Nothing here runs on the laptop; the
YAML only talks to the Pocket Oracle server (`server.js`).

## What it provides

- **Laptop wall dashboard** (`dashboards/laptop.yaml`): Claude, Codex and Antigravity quota gauges,
  CPU / memory / battery, media, volume and mic, git state, pending asks, and the commit step.
- **Three REST resources**, polled by HA: `/api/v1/data` (usage), `/api/v1/laptop` (vitals),
  `/api/v1/context` (foreground app, media, volume, git, asks).
- **Controls**: volume up/down/mute and play/pause/next/previous, as HA scripts.

## Files

| File | Purpose |
| --- | --- |
| `packages/pocket_oracle.yaml` | `rest` sensors and binary sensors for usage, laptop vitals and context |
| `packages/pocket_oracle_controls.yaml` | `rest_command` entries and the six `script.pocket_oracle_*` scripts |
| `dashboards/laptop.yaml` | Landscape "Laptop" dashboard |
| `secrets.example.yaml` | Template for the five `pocket_oracle_*_url` secrets |

## Install

HA is assumed to be at `http://homeassistant.local:8123`. Paths below are relative to HA's `/config`.

1. **Packages.** Copy `ha/packages/*.yaml` into `config/packages/`, then add to `configuration.yaml`:

   ```yaml
   homeassistant:
     packages: !include_dir_named packages
   ```

2. **Secrets.** Copy the keys from `ha/secrets.example.yaml` into `config/secrets.yaml`, replacing
   `LAPTOP_IP` with the address from the networking section below.

3. **Dashboard.** Either register it in `configuration.yaml`:

   ```yaml
   lovelace:
     dashboards:
       laptop-dashboard:
         mode: yaml
         filename: dashboards/laptop.yaml
         title: Laptop
         icon: mdi:laptop
         show_in_sidebar: true
   ```

   (copy `dashboards/laptop.yaml` to `config/dashboards/laptop.yaml`), or paste its contents into the
   raw configuration editor of a new dashboard.

4. **Check and restart.** Open Developer Tools > Check configuration, fix any errors, then restart HA.

## Networking

The server binds `127.0.0.1` by default, so HA can only reach it when LAN mode is on. Pick one case.

**HA on the same laptop, not in Docker.** Use `http://127.0.0.1:8080` in `secrets.yaml`. No LAN mode
is needed.

**HA in Docker on the same laptop.** Use `http://host.docker.internal:8080`. This needs LAN mode:
run `start.ps1 -Lan` (or set `LAN=1` before `npm start`).

**HA on another machine.**

1. Give the laptop a DHCP reservation so its IP does not change, and use that IP as `LAPTOP_IP`.
2. Run `start.ps1 -Lan`.
3. Allow only HA's IP to reach the port. In an elevated PowerShell:

   ```powershell
   New-NetFirewallRule -DisplayName "Pocket Oracle (HA)" -Direction Inbound -Protocol TCP `
     -LocalPort 8080 -RemoteAddress <HA_IP> -Action Allow -Profile Private
   ```

   Replace `<HA_IP>` with HA's address. If Windows also asks about `node` on private networks, allow
   it only on the same network.

> **Security.** LAN mode has **no auth** (`AUTH_MODE=none`). The firewall rule is the only protection.
> Anyone who can reach port 8080 can read usage and vitals, and can press the volume and media
> controls (they are `X-Panel: 1` writes, which a LAN client can send). Do not open the port to
> untrusted networks or the internet. Window titles are deliberately not exposed to HA. The hook routes
> (`/question`, `/permission`, ...) are loopback-only, so HA cannot use them and cannot answer AI
> prompts.

## Entities

Full list and comments are in `packages/pocket_oracle.yaml`. The main ones:

- `sensor.pocket_oracle_{claude,codex,antigravity}_{5h,7d}`: percent used
- `sensor.pocket_oracle_{provider}_{5h,7d}_reset`, `_{5h,7d}_eta` (minutes), `_state`
- `binary_sensor.pocket_oracle_{provider}_stale`
- `sensor.pocket_oracle_cpu`, `_memory_used`, `_battery`, `_uptime`; `binary_sensor.pocket_oracle_charging`
- `sensor.pocket_oracle_active_app`, `_idle`; `binary_sensor.pocket_oracle_locked`
- `sensor.pocket_oracle_media_title`, `_media_artist`, `_media_status`
- `sensor.pocket_oracle_volume`; `binary_sensor.pocket_oracle_muted`, `_mic_active`
- `sensor.pocket_oracle_git_branch`, `_git_ahead`, `_git_behind`; `binary_sensor.pocket_oracle_git_dirty`
- `sensor.pocket_oracle_asks_pending`, `sensor.pocket_oracle_commit_step`

Polling: usage every 60 s, laptop vitals every 30 s, context every 15 s.

The package file suggests excluding `sensor.pocket_oracle_active_app` from the recorder, because app
names are personal and change often.

## Troubleshooting

- **Entities unavailable.** Either the server is unreachable (check the URL in `secrets.yaml`, that
  the server is running, and the networking case above), or the provider has not loaded yet
  (Claude or Codex state is not `ok`). Check `sensor.pocket_oracle_*_state`.
- **Codex ETA unavailable.** ETA appears only after the first Codex poll has produced a reading.
- **Controls do nothing.** Controls need LAN mode for remote HA. Confirm the server responds to
  `curl.exe -X POST -H "X-Panel: 1" ...` from the HA host.
- **Config check fails after install.** Make sure `packages` is indented under `homeassistant:` and the
  dashboard path matches `config/dashboards/laptop.yaml`.

API reference: [`docs/API.md`](../docs/API.md).
