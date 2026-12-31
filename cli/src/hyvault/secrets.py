"""Secret scan: find lines that look like they hold a credential. Never return the value itself."""

from __future__ import annotations

import re
from pathlib import Path

ALLOW_MARKER = "hyvault:allow-secret"

# Prefixed tokens: the prefix alone is distinctive enough.
TOKEN_PATTERNS = [
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})")),
    ("anthropic-key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}")),
    ("google-oauth-refresh-token", re.compile(r"(?<![\w/])1//0[0-9A-Za-z_-]{20,}")),
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("slack-token", re.compile(r"\bxox[abposr]-[0-9A-Za-z-]{10,}")),
    ("private-key", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----")),
]

# OpenAI keys start with a short prefix, so the rest must look random (digits and both cases).
OPENAI = re.compile(r"\bsk-(?!ant-)(?:proj-|svcacct-|admin-)?([A-Za-z0-9_-]{20,})")

# A 32-hex string (AssemblyAI and similar) counts only next to a key-ish word.
HEX32 = re.compile(r"(?<![0-9A-Za-z])[0-9a-fA-F]{32}(?![0-9A-Za-z])")
KEYISH = re.compile(r"\b(?:api[_ -]?keys?|apikey|keys?|tokens?|secrets?|assembly ?ai|clés?|cles?|credentials?|auth)\b", re.I)

# "password: value", "mot de passe = value", "mdp value"...
PASSWORD = re.compile(
    r"\b(?:passwords?|passwd|mots? de passe|mdp|pwd)\b(?P<sep>\s*[:=]\s*|\s+)[\"'`]?(?P<value>[^\s\"'`,;]+)",
    re.I,
)
# Words that follow "password" in prose or code without being a password.
NOT_A_PASSWORD = {
    "dans", "in", "voir", "see", "the", "le", "la", "les", "du", "de", "des", "est", "is", "are",
    "manager", "gestionnaire", "none", "null", "nil", "true", "false", "required", "optional",
    "oublié", "oublie", "forgotten", "reset", "field", "champ", "string", "redacted", "hidden",
    "password", "passwords", "1password", "bitwarden", "keepass", "keepassxc", "lastpass",
    "dashlane", "keychain", "trousseau", "protonpass",
}
DOTTED_NAME = re.compile(r"^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+(\(.*)?$")  # process.env.X, os.environ...

IPV4 = re.compile(r"(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])")
PASSWORDISH = re.compile(
    r"\b(?:passwords?|passwd|pass|pwd|mdp|mots? de passe|login|identifiants?|credentials?)\b|\b\w+:[^\s@/]{6,}@",
    re.I,
)


def _random_looking(s: str) -> bool:
    return any(c.isdigit() for c in s) and any(c.isupper() for c in s) and any(c.islower() for c in s)


def _secret_value(value: str, sep: str) -> bool:
    value = value.strip(".!?()[]{}<>-")
    low = value.lower()
    if (
        len(value) < 4
        or low in NOT_A_PASSWORD
        or value[0] in "$%/~*"
        or low.startswith(("http", "./", "xxx"))
        or len(set(value)) == 1
        or DOTTED_NAME.match(value)
    ):
        return False
    has_digit_or_symbol = any(not c.isalpha() for c in value)
    if sep.strip():  # "password: value" or "password = value"
        return has_digit_or_symbol or len(value) >= 8
    return has_digit_or_symbol and len(value) >= 6  # "password value": stricter, prose is common


def scan_line(line: str) -> list[str]:
    """Categories of secrets found on one line (empty if allowed by the marker)."""
    if ALLOW_MARKER in line:
        return []
    found = [name for name, pattern in TOKEN_PATTERNS if pattern.search(line)]
    if any(_random_looking(m.group(1)) for m in OPENAI.finditer(line)):
        found.append("openai-key")
    if KEYISH.search(line) and any(
        any(c.isdigit() for c in m.group()) and any(c.isalpha() for c in m.group())
        for m in HEX32.finditer(line)
    ):
        found.append("hex-api-key")
    if any(_secret_value(m["value"], m["sep"]) for m in PASSWORD.finditer(line)):
        found.append("password")
    if IPV4.search(line) and PASSWORDISH.search(line):
        found.append("ip-with-password")
    return found


def scan_text(text: str) -> list[tuple[int, str]]:
    """(line number, category) for every finding."""
    return [(n, cat) for n, line in enumerate(text.splitlines(), 1) for cat in scan_line(line)]


def read_text_file(path: Path) -> str | None:
    """The file as text, or None if it looks binary."""
    data = path.read_bytes()
    if b"\0" in data[:8192]:
        return None
    return data.decode("utf-8", errors="replace")
