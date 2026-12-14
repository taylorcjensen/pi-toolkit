#!/usr/bin/env python3
"""Render and print a #10 envelope via CUPS."""

from __future__ import annotations

import argparse
import html
import json
import shutil
import subprocess
import sys
import tempfile
import textwrap
from datetime import datetime
from pathlib import Path

CONFIG_PATH = Path.home() / ".pi/agent/envelope-config.json"
ENVELOPE_WIDTH_INCHES = 9.5
ENVELOPE_HEIGHT_INCHES = 4.125


class EnvelopeConfigError(RuntimeError):
    """Raised when the envelope config is missing or invalid."""


class FontResolutionError(RuntimeError):
    """Raised when a requested font cannot be resolved cleanly."""


class PrintCommandError(RuntimeError):
    """Raised when a required external command is unavailable or fails."""


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Render and print a #10 envelope using an installed system font."
    )
    parser.add_argument(
        "--to",
        required=True,
        help="Recipient block. Use either literal newlines or \\n between lines.",
    )
    parser.add_argument(
        "--from",
        dest="return_address",
        help="Override the default return address for this run.",
    )
    parser.add_argument(
        "--font",
        help="Installed system font family to use for both address blocks.",
    )
    parser.add_argument(
        "--font-size",
        type=float,
        help="Font size in points for both address blocks.",
    )
    parser.add_argument(
        "--printer",
        help="Printer name. Defaults to the configured printer.",
    )
    parser.add_argument(
        "--config",
        type=Path,
        default=CONFIG_PATH,
        help=f"Config file path (default: {CONFIG_PATH}).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        help="Save the generated PDF to this path.",
    )
    parser.add_argument(
        "--no-print",
        action="store_true",
        help="Generate the PDF but do not send it to the printer.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    config = load_config(args.config)
    recipient_address = normalize_address_block(args.to)
    return_address = normalize_address_block(
        args.return_address or require_config_value(config, "defaultReturnAddress", args.config)
    )
    font_family = str(args.font or require_config_value(config, "defaultFont", args.config))
    font_size = float(
        args.font_size
        if args.font_size is not None
        else require_config_value(config, "defaultFontSize", args.config)
    )

    if font_size <= 0:
        raise EnvelopeConfigError("Font size must be greater than zero.")

    ensure_command_available("weasyprint")
    validate_font(font_family)

    persistent_output_path = determine_output_path(args.output, args.no_print)
    if persistent_output_path is not None:
        persistent_output_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="print-envelope-") as temp_dir:
        temp_dir_path = Path(temp_dir)
        html_path = temp_dir_path / "envelope.html"
        output_path = persistent_output_path or temp_dir_path / "envelope.pdf"

        html_path.write_text(
            build_html(
                recipient_address=recipient_address,
                return_address=return_address,
                font_family=font_family,
                font_size=float(font_size),
            ),
            encoding="utf-8",
        )

        render_pdf(html_path, output_path)

        if args.no_print:
            print(f"Saved PDF: {output_path}")
            return 0

        ensure_command_available("lp")
        printer_name = str(args.printer or require_config_value(config, "defaultPrinter", args.config))
        submit_print_job(output_path, printer_name)

    if persistent_output_path is not None:
        print(f"Printed: {persistent_output_path}")
    else:
        print(f"Submitted envelope to printer: {printer_name}")
    return 0


def load_config(config_path: Path) -> dict[str, object]:
    expanded_path = config_path.expanduser()
    if not expanded_path.exists():
        return {}

    try:
        parsed = json.loads(expanded_path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise EnvelopeConfigError(f"Failed to read {expanded_path}: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise EnvelopeConfigError(f"Invalid JSON in {expanded_path}: {exc}") from exc

    if not isinstance(parsed, dict):
        raise EnvelopeConfigError(f"Envelope config must be a JSON object: {expanded_path}")

    return parsed


def require_config_value(config: dict[str, object], key: str, config_path: Path) -> object:
    value = config.get(key)
    if value in (None, ""):
        expanded_path = config_path.expanduser()
        raise EnvelopeConfigError(
            f"Missing required value '{key}'. Set it in {expanded_path} or pass the matching CLI flag."
        )
    return value


def normalize_address_block(value: str | object) -> str:
    if not isinstance(value, str):
        raise EnvelopeConfigError("Address values must be strings.")

    normalized = value.replace("\\r\\n", "\n").replace("\\r", "\n")
    normalized = normalized.replace("\\n", "\n")
    lines = [line.rstrip() for line in normalized.split("\n")]
    meaningful_lines = [line for line in lines if line.strip()]

    if not meaningful_lines:
        raise EnvelopeConfigError("Address block cannot be empty.")

    return "\n".join(meaningful_lines)


def ensure_command_available(command_name: str) -> None:
    if shutil.which(command_name) is None:
        raise PrintCommandError(f"Required command not found in PATH: {command_name}")


def validate_font(font_family: str) -> None:
    command = ["fc-match", "-f", "%{family}\n", font_family]
    try:
        result = subprocess.run(command, check=True, capture_output=True, text=True)
    except FileNotFoundError as exc:
        raise PrintCommandError("fc-match is required to validate installed fonts.") from exc
    except subprocess.CalledProcessError as exc:
        raise FontResolutionError(exc.stderr.strip() or str(exc)) from exc

    matched_family = result.stdout.strip()
    if font_family.casefold() not in matched_family.casefold():
        raise FontResolutionError(
            f"Font '{font_family}' was not found. fontconfig matched '{matched_family}' instead."
        )


def determine_output_path(requested_output: Path | None, no_print: bool) -> Path | None:
    if requested_output is not None:
        return requested_output.expanduser().resolve()

    if not no_print:
        return None

    timestamp = datetime.now().strftime("%Y-%m-%d %H-%M-%S")
    return (Path.home() / "Downloads" / f"{timestamp} envelope.pdf").resolve()


def build_html(
    *,
    recipient_address: str,
    return_address: str,
    font_family: str,
    font_size: float,
) -> str:
    escaped_font_family = font_family.replace('"', '\\"')
    escaped_recipient = html.escape(recipient_address)
    escaped_return = html.escape(return_address)
    page_width_inches = ENVELOPE_HEIGHT_INCHES
    page_height_inches = ENVELOPE_WIDTH_INCHES

    return textwrap.dedent(
        f"""\
        <!doctype html>
        <html lang=\"en\">
        <head>
          <meta charset=\"utf-8\">
          <style>
            @page {{
              size: {page_width_inches}in {page_height_inches}in;
              margin: 0;
            }}

            html, body {{
              margin: 0;
              width: {page_width_inches}in;
              height: {page_height_inches}in;
            }}

            body {{
              position: relative;
              overflow: hidden;
              font-family: \"{escaped_font_family}\";
              font-size: {font_size:.2f}pt;
              line-height: 1.15;
              color: #000;
              -webkit-font-smoothing: antialiased;
            }}

            .rotated-surface {{
              position: absolute;
              left: 0;
              top: 0;
              width: {ENVELOPE_WIDTH_INCHES}in;
              height: {ENVELOPE_HEIGHT_INCHES}in;
              transform-origin: top left;
              transform: translateY({ENVELOPE_WIDTH_INCHES}in) rotate(-90deg);
            }}

            .address-block {{
              position: absolute;
              white-space: pre-line;
            }}

            .return-address {{
              left: 0.38in;
              top: 0.38in;
              width: 3.20in;
            }}

            .recipient-address {{
              left: 4.10in;
              top: 1.65in;
              width: 4.55in;
            }}
          </style>
        </head>
        <body>
          <div class=\"rotated-surface\">
            <div class=\"address-block return-address\">{escaped_return}</div>
            <div class=\"address-block recipient-address\">{escaped_recipient}</div>
          </div>
        </body>
        </html>
        """
    )


def render_pdf(html_path: Path, output_path: Path) -> None:
    command = ["weasyprint", str(html_path), str(output_path)]
    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise PrintCommandError(f"Failed to render PDF: {exc}") from exc


def submit_print_job(pdf_path: Path, printer_name: str) -> None:
    command = [
        "lp",
        "-d",
        printer_name,
        "-o",
        "PageSize=Env10",
        "-o",
        "InputSlot=manual",
        "-o",
        "MediaType=envelope",
        str(pdf_path),
    ]

    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise PrintCommandError(f"Failed to submit print job: {exc}") from exc


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (EnvelopeConfigError, FontResolutionError, PrintCommandError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        raise SystemExit(1)
