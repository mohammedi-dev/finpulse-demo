#!/usr/bin/env python3
"""
FinPulse — Autonomous Trade Republic Sync Companion (pytr --v2 + Scheduled Mode)
--------------------------------------------------------------------------------
Pushes exact Trade Republic Cash balance, ETF/stock fractional shares, average entry
prices, and market values to FinPulse's Bearer-authenticated webhook:
  POST /api/integrations/trade-republic

Usage:
  # Interactive first-time login & live sync via pytr --v2 (mobile push approval):
  python scripts/tr_sync.py --v2

  # Non-interactive Windows Task Scheduler mode (syncs silently if ~/.pytr session cached;
  # exits cleanly + optionally pings Discord if 1-tap TR push re-auth is needed):
  python scripts/tr_sync.py --scheduled

  # Verify live Bearer auth & connectivity without modifying real holdings:
  python scripts/tr_sync.py --test

  # Local dry-run (prints JSON payload without sending an HTTP request):
  python scripts/tr_sync.py --dry-run --cash 1045.50 --investments 890.25
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_LIVE_URL = "http://localhost:3000"
DEFAULT_LOG_PATH = Path.home() / ".finpulse" / "tr-sync.log"


def log_line(msg: str, log_file: Path | None = None) -> None:
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{stamp}] {msg}"
    try:
        print(line)
    except Exception:
        pass
    if log_file:
        try:
            log_file.parent.mkdir(parents=True, exist_ok=True)
            with log_file.open("a", encoding="utf-8") as fh:
                fh.write(line + "\n")
        except Exception:
            pass


def load_dotenv(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not path.exists():
        return env
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        env[key.strip()] = val.strip().strip('"').strip("'")
    return env


def send_discord_alert(webhook_url: str, message: str) -> None:
    if not webhook_url:
        return
    body = json.dumps({"content": message}).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "User-Agent": "FinPulse-TR-Sync/2.1",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10):
            pass
    except Exception:
        pass


def parse_pytr_json(file_path: Path) -> tuple[float, float, list[dict[str, Any]]]:
    data = json.loads(file_path.read_text(encoding="utf-8"))
    cash = float(data.get("cash", data.get("cashBalance", 0.0)))
    positions_raw = data.get("positions", [])
    positions: list[dict[str, Any]] = []
    invest_total = 0.0
    for item in positions_raw:
        qty = float(item.get("quantity", item.get("netSize", 0.0)))
        value = float(item.get("value", item.get("netValue", 0.0)))
        avg_entry = float(
            item.get("avgEntryPrice", item.get("averageBuyIn", item.get("avgCost", 0.0)))
        )
        curr_price = float(
            item.get("currentPrice", item.get("price", value / qty if qty > 0 else 0.0))
        )
        invest_total += value
        positions.append(
            {
                "isin": str(item.get("isin", "")),
                "ticker": str(item.get("ticker", "")) or None,
                "name": str(item.get("name", item.get("instrumentName", "Unknown ETF"))),
                "quantity": round(qty, 6),
                "avgEntryPrice": round(avg_entry, 4) if avg_entry > 0 else None,
                "currentPrice": round(curr_price, 4) if curr_price > 0 else None,
                "value": round(value, 2),
            }
        )
    if "investmentsBalance" in data:
        invest_total = float(data["investmentsBalance"])
    return round(cash, 2), round(invest_total, 2), positions


def parse_pytr_csv(file_path: Path) -> tuple[float, float, list[dict[str, Any]]]:
    cash = 0.0
    invest_total = 0.0
    positions: list[dict[str, Any]] = []
    with file_path.open("r", encoding="utf-8-sig", newline="") as handle:
        sample = handle.read(2048)
        handle.seek(0)
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.DictReader(handle, delimiter=delimiter)
        for row in reader:
            name = (row.get("Name") or row.get("name") or "").strip()
            isin = (row.get("ISIN") or row.get("isin") or "").strip()
            if not name and not isin:
                continue

            def _num(keys: list[str]) -> float:
                for k in keys:
                    raw = (row.get(k) or "").strip().replace("€", "").replace(" ", "")
                    if not raw:
                        continue
                    if "," in raw and "." in raw:
                        raw = (
                            raw.replace(".", "").replace(",", ".")
                            if raw.rfind(",") > raw.rfind(".")
                            else raw.replace(",", "")
                        )
                    elif "," in raw:
                        raw = raw.replace(",", ".")
                    try:
                        return float(raw)
                    except ValueError:
                        continue
                return 0.0

            qty = _num(["quantity", "Quantity", "Shares", "netSize"])
            avg_buy = _num(["avgCost", "averageBuyIn", "Avg Buy-In", "avgEntryPrice"])
            curr_price = _num(["price", "Price", "currentPrice"])
            net_val = _num(["netValue", "Value", "value"]) or round(qty * curr_price, 2)

            if (
                name.lower() in {"cash", "eur cash", "verrechnungskonto", "cash eur"}
                or isin.upper() == "EUR"
            ):
                cash += net_val
                continue

            invest_total += net_val
            positions.append(
                {
                    "isin": isin,
                    "name": name or isin,
                    "quantity": round(qty, 6),
                    "avgEntryPrice": round(avg_buy, 4) if avg_buy > 0 else None,
                    "currentPrice": round(curr_price, 4) if curr_price > 0 else None,
                    "value": round(net_val, 2),
                }
            )
    return round(cash, 2), round(invest_total, 2), positions


def resolve_pytr_command() -> list[str] | None:
    local_bin = Path.home() / ".local" / "bin"
    candidates = [
        shutil.which("pytr"),
        str(local_bin / "pytr.exe") if (local_bin / "pytr.exe").exists() else None,
        str(local_bin / "pytr") if (local_bin / "pytr").exists() else None,
    ]
    for path in candidates:
        if path:
            return [path]

    uvx_candidates = [
        shutil.which("uvx"),
        str(local_bin / "uvx.exe") if (local_bin / "uvx.exe").exists() else None,
        str(local_bin / "uvx") if (local_bin / "uvx").exists() else None,
    ]
    for uvx_path in uvx_candidates:
        if uvx_path:
            return [uvx_path, "--python", "3.12", "pytr@latest"]
    return None


def has_cached_pytr_session() -> bool:
    pytr_dir = Path.home() / ".pytr"
    if not pytr_dir.exists():
        return False
    if (pytr_dir / "credentials").exists():
        return True
    return any(pytr_dir.glob("cookies*.txt"))


def extract_cash_from_pytr_output(stdout_text: str) -> float | None:
    """Extracts `Cash EUR 997.33` (or `Cash EUR 997,33`) printed by `pytr portfolio`."""
    match = re.search(r"Cash\s+EUR\s+([0-9][0-9.,]*)", stdout_text, re.IGNORECASE)
    if not match:
        return None
    raw = match.group(1).strip()
    if "," in raw and "." in raw:
        raw = raw.replace(".", "").replace(",", ".") if raw.rfind(",") > raw.rfind(".") else raw.replace(",", "")
    elif "," in raw:
        raw = raw.replace(",", ".")
    try:
        return round(float(raw), 2)
    except ValueError:
        return None


def fetch_via_pytr_v2(
    scheduled: bool,
    discord_webhook: str,
    log_file: Path | None = None,
) -> tuple[float, float, list[dict[str, Any]]] | None:
    cmd_base = resolve_pytr_command()
    if not cmd_base:
        log_line(
            "Error: Neither 'pytr' nor 'uvx' found. Install via `uv tool install --python 3.12 pytr`.",
            log_file,
        )
        return None

    if scheduled and not has_cached_pytr_session():
        msg = "Trade Republic session expired — run python scripts/tr_sync.py --v2 to approve push"
        log_line(msg, log_file)
        send_discord_alert(discord_webhook, f"**FinPulse TR Sync:** {msg}")
        return None

    creationflags = subprocess.CREATE_NO_WINDOW if (scheduled and os.name == "nt") else 0

    with tempfile.TemporaryDirectory(prefix="finpulse_pytr_") as tmp:
        out_csv = Path(tmp) / "portfolio.csv"
        cmd = [
            *cmd_base,
            "portfolio",
            "--v2",
            "--store_credentials",
            "--no-decimal-localization",
            "-o",
            str(out_csv),
        ]

        captured_stdout = ""
        captured_stderr = ""
        returncode = 1

        try:
            if scheduled:
                proc = subprocess.run(
                    cmd,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=90,
                    creationflags=creationflags,
                )
                captured_stdout = proc.stdout or ""
                captured_stderr = proc.stderr or ""
                returncode = proc.returncode
            else:
                # Stream stdout live for interactive prompts while capturing Cash EUR line
                proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                )
                lines: list[str] = []
                assert proc.stdout is not None
                for line in proc.stdout:
                    sys.stdout.write(line)
                    sys.stdout.flush()
                    lines.append(line)
                returncode = proc.wait(timeout=300)
                captured_stdout = "".join(lines)
        except subprocess.TimeoutExpired:
            msg = "Trade Republic session expired — run python scripts/tr_sync.py --v2 to approve push"
            log_line(msg, log_file)
            if scheduled:
                send_discord_alert(discord_webhook, f"**FinPulse TR Sync:** {msg}")
            return None

        if returncode != 0 or not out_csv.exists():
            combined = (captured_stdout + "\n" + captured_stderr).lower()
            needs_login = any(
                tok in combined
                for tok in [
                    "login",
                    "2fa",
                    "code",
                    "token",
                    "pin",
                    "phone",
                    "eof",
                    "expired",
                    "401",
                    "confirm",
                ]
            )
            if scheduled and needs_login:
                msg = "Trade Republic session expired — run python scripts/tr_sync.py --v2 to approve push"
                log_line(msg, log_file)
                send_discord_alert(discord_webhook, f"**FinPulse TR Sync:** {msg}")
                return None
            log_line(f"pytr --v2 failed (exit {returncode}).", log_file)
            if captured_stderr:
                log_line(captured_stderr.strip()[:400], log_file)
            return None

        csv_cash, invest_total, positions = parse_pytr_csv(out_csv)
        stdout_cash = extract_cash_from_pytr_output(captured_stdout + "\n" + captured_stderr)
        final_cash = stdout_cash if stdout_cash is not None else csv_cash
        return final_cash, invest_total, positions


def build_payload(
    cash: float,
    investments: float,
    positions: list[dict[str, Any]] | None = None,
    sync_positions: bool = False,
) -> dict[str, Any]:
    cleaned_positions = None
    if positions:
        cleaned_positions = [
            {k: v for k, v in p.items() if v is not None} for p in positions
        ]
    payload: dict[str, Any] = {
        "cashBalance": round(cash, 2),
        "investmentsBalance": round(investments, 2),
        "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    if cleaned_positions:
        payload["positions"] = cleaned_positions
    if sync_positions:
        payload["syncPositions"] = True
    return payload


def send_webhook(base_url: str, secret: str, payload: dict[str, Any]) -> tuple[int, str]:
    endpoint = base_url.rstrip("/") + "/api/integrations/trade-republic"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {secret}",
            "User-Agent": "FinPulse-TR-Sync/2.1",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace")
    except urllib.error.URLError as exc:
        return 0, f"Connection error: {exc.reason}"


def main() -> int:
    dotenv = load_dotenv(Path(__file__).resolve().parent.parent / ".env")

    parser = argparse.ArgumentParser(
        description="Sync Trade Republic Cash & ETF holdings to FinPulse (supports pytr --v2 & scheduled mode)."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get(
            "FINPULSE_URL",
            dotenv.get("FINPULSE_URL", DEFAULT_LIVE_URL),
        ),
        help=f"Base URL of your FinPulse app (default: {DEFAULT_LIVE_URL})",
    )
    parser.add_argument(
        "--secret",
        default=os.environ.get("TR_SYNC_SECRET", dotenv.get("TR_SYNC_SECRET", "")),
        help="Bearer token matching TR_SYNC_SECRET",
    )
    parser.add_argument(
        "--discord-webhook",
        default=os.environ.get("DISCORD_WEBHOOK_URL", dotenv.get("DISCORD_WEBHOOK_URL", "")),
        help="Optional Discord webhook URL for session-expiry pings in --scheduled mode",
    )
    parser.add_argument(
        "--v2",
        action="store_true",
        help="Fetch live Trade Republic cash & ETF positions via `pytr --v2` (mobile push approval)",
    )
    parser.add_argument(
        "--scheduled",
        action="store_true",
        help="Non-interactive background mode for Windows Task Scheduler (uses cached ~/.pytr session, never hangs)",
    )
    parser.add_argument(
        "--log-file",
        type=Path,
        default=None,
        help="Optional log file path (defaults to ~/.finpulse/tr-sync.log in --scheduled mode)",
    )
    parser.add_argument("--cash", type=float, default=None, help="Trade Republic Cash balance (EUR)")
    parser.add_argument(
        "--investments", type=float, default=None, help="Trade Republic ETF/Stocks balance (EUR)"
    )
    parser.add_argument(
        "--pytr-json",
        type=Path,
        default=None,
        help="Optional path to a pytr JSON portfolio export",
    )
    parser.add_argument(
        "--pytr-csv",
        type=Path,
        default=None,
        help="Optional path to a pytr CSV portfolio export",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the JSON payload without sending an HTTP request",
    )
    parser.add_argument(
        "--test",
        action="store_true",
        help="Verify live webhook connectivity & Bearer auth (dryRun: true — never modifies real balances)",
    )

    args = parser.parse_args()
    log_file = args.log_file or (DEFAULT_LOG_PATH if args.scheduled else None)

    if args.test:
        if not args.secret:
            log_line(
                "Error: Missing TR_SYNC_SECRET. Pass --secret or set TR_SYNC_SECRET in .env.",
                log_file,
            )
            return 1
        status, response_text = send_webhook(args.url, args.secret, {"dryRun": True})
        log_line(f"Live webhook test ({args.url}) -> HTTP {status}: {response_text}", log_file)
        return 0 if 200 <= status < 300 else 1

    positions: list[dict[str, Any]] | None = None
    sync_positions = False

    if args.v2 or args.scheduled:
        fetched = fetch_via_pytr_v2(
            scheduled=args.scheduled,
            discord_webhook=args.discord_webhook,
            log_file=log_file,
        )
        if fetched is None:
            return 0 if args.scheduled else 1
        cash, investments, positions = fetched
        sync_positions = True
    elif args.pytr_json:
        cash, investments, positions = parse_pytr_json(args.pytr_json)
        sync_positions = True
    elif args.pytr_csv:
        cash, investments, positions = parse_pytr_csv(args.pytr_csv)
        sync_positions = True
    elif args.dry_run:
        cash = args.cash if args.cash is not None else 997.00
        investments = args.investments if args.investments is not None else 840.00
        positions = [
            {
                "isin": "IE00BK5BQT80",
                "ticker": "VWCE.DE",
                "name": "Vanguard FTSE All-World UCITS ETF",
                "quantity": 4.82,
                "avgEntryPrice": 118.45,
                "currentPrice": 126.97,
                "value": 612.00,
            }
        ]
    else:
        if args.cash is None or args.investments is None:
            parser.error(
                "Provide --v2, --scheduled, --pytr-json, --pytr-csv, --cash & --investments, or --dry-run / --test."
            )
        cash = args.cash
        investments = args.investments

    payload = build_payload(cash, investments, positions, sync_positions=sync_positions)

    if args.dry_run:
        print("[DRY RUN] Would POST to:", args.url.rstrip("/") + "/api/integrations/trade-republic")
        print(json.dumps(payload, indent=2))
        return 0

    if not args.secret:
        log_line(
            "Error: Missing TR_SYNC_SECRET. Pass --secret or set TR_SYNC_SECRET in .env.",
            log_file,
        )
        return 1

    status, response_text = send_webhook(args.url, args.secret, payload)
    log_line(f"POST {args.url}/api/integrations/trade-republic -> HTTP {status}: {response_text}", log_file)
    return 0 if 200 <= status < 300 else 1


if __name__ == "__main__":
    raise SystemExit(main())
