"""Fake secrets are assembled at run time so that this file itself passes the scan."""

import pytest

from hyvault import check, secrets
from conftest import put

R36 = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"  # 36 mixed characters

FAKES = {
    "github-token": ["gh" + "p_" + R36, "gh" + "o_" + R36, "github" + "_pat_" + "11ABCDEFG0" + R36],
    "openai-key": ["sk" + "-" + R36 + "zz", "sk" + "-proj-" + R36 + "Zz9"],
    "anthropic-key": ["sk" + "-ant-api03-" + R36],
    "google-api-key": ["AI" + "za" + "Sy" + R36[:33]],
    "google-oauth-refresh-token": ["1/" + "/0" + "gA" + R36],
    "aws-access-key": ["AK" + "IA" + "ABCDEFGHIJ234567"],
    "slack-token": ["xo" + "xb-" + "1234567890-abcdefABCDEF"],
    "private-key": ["-----BEGIN " + "RSA PRIVATE KEY-----", "-----BEGIN " + "OPENSSH PRIVATE KEY-----"],
    "hex-api-key": ["AssemblyAI api_key = " + "0123456789abcdef" * 2],
    "password": ["pass" + "word: Hunter2!", "Mot de " + "passe : s3cr3tpass", "mdp" + "=azertyuiop", "pwd" + " Tr0ub4dor&3"],
    "ip-with-password": ["ssh root@192.168." + "1.20, " + "pass" + "word in the usual place"],
}
CASES = [(cat, value) for cat, values in FAKES.items() for value in values]


@pytest.mark.parametrize("category, value", CASES)
def test_each_category_is_detected(category, value):
    assert category in secrets.scan_line(f"note: {value} end")


@pytest.mark.parametrize("category, value", CASES)
def test_report_never_shows_the_value(vault, category, value):
    put(vault, "inbox/20261220-0815-x.md", f"---\ntype: capture\ncreated: 2026-12-20T08:15\nsource: agent\n---\nligne\n{value}\n")
    report = check.run(vault)
    found = [i for i in report.issues if i.rule == "secret"]
    assert found and found[0].line == 7 and category in found[0].message
    assert value not in report.text() and value not in report.json()


def test_scan_covers_every_text_file(vault):
    put(vault, "knowledge/related.json", '{"x": "' + FAKES["github-token"][0] + '"}\n')
    put(vault, "setup/notes.txt", FAKES["aws-access-key"][0] + "\n")
    put(vault, "inbox/blob.bin", "\0" + FAKES["aws-access-key"][0])
    assert sorted(i.path for i in check.run(vault).issues) == ["knowledge/related.json", "setup/notes.txt"]


def test_allow_marker():
    line = "example: " + FAKES["aws-access-key"][0]
    assert secrets.scan_line(line) == ["aws-access-key"]
    assert secrets.scan_line(line + "  <!-- " + secrets.ALLOW_MARKER + " -->") == []


def test_schema_value_cannot_leak_through_messages(vault):
    put(vault, "tasks/t.md", "---\ntype: task\ntitle: T\nstatus: " + FAKES["openai-key"][0] + "\ncreated: 2026-12-20\nsource: agent\n---\n")
    report = check.run(vault)
    assert FAKES["openai-key"][0] not in report.text()


PROSE = [
    "Le mot de passe du wifi est dans le gestionnaire de mots de passe.",
    "code de la porte : dans le gestionnaire de mots de passe",
    "Mot de passe : voir Bitwarden.",
    "Password: in 1Password, see the shared vault.",
    "Reset your password at https://example.org/reset before Monday.",
    "I forgot my password again, need to reset it tomorrow.",
    "On passe à 10.0.0.1 demain pour le serveur.",
    "The server at 192.168.1.20 runs nginx 1.25.3.",
    "Le commit 0123456789abcdef0123456789abcdef0123abcd corrige le bug.",
    "md5 checksum 9e107d9d372bb6826bd81d3542a419d6 of the archive",
    "We used scikit-learn and sk-learn-style pipelines for the analysis today.",
    "cd $(pwd)/tools && pwd",
    "const password = process.env.VAULT_PASSWORD",
    "Ne jamais écrire de mot de passe, token ou clé API dans le vault.",
    "La clé du bureau est chez Ada, le token de transport aussi.",
    "- runs a secret scan: `password:`-style lines and IP-plus-password pairs.",
    "Rendez-vous le 2026-12-20 à 08:15, salle 3.14.",
]


@pytest.mark.parametrize("line", PROSE)
def test_no_false_positive_on_prose(line):
    assert secrets.scan_line(line) == []


def test_no_false_positive_on_a_new_vault(vault):
    files = [p for p in vault.rglob("*") if p.is_file()]
    assert len(files) > 10
    for path in files:
        assert secrets.scan_text(path.read_text()) == [], path
