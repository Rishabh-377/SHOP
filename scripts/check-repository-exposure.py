"""Check the staged Git snapshot for high-confidence secrets and private artifacts."""
import base64
import binascii
from fnmatch import fnmatchcase
import hashlib
import math
from collections import Counter
import json
import pathlib
import re
import subprocess
import sys

PATTERNS = {
    "private key": rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----",
    "Stripe credential": rb"\b(?:(?:sk|rk)_(?:test|live)_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{20,})\b",
    "Razorpay key ID": rb"\brzp_(?:live|test)_[A-Za-z0-9]{12,}\b",
    "GitHub token": rb"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b",
    "AWS access key ID": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "Slack token": rb"\bxox[baprs]-[A-Za-z0-9-]{12,}\b",
    "Google API key": rb"\bAIza[A-Za-z0-9_-]{35}\b",
    "OpenAI API key": rb"\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{28,}\b",
}
FIXTURE_DIGESTS = {
    # These exact literals are environment templates and the development build fallback.
    (".env.example", "literal authentication secret"):
        "0ace2024e02a394230a1082a6e944aa476ca12d178586f2cc9884293c21f2872",
    (".env.public-demo.example", "literal authentication secret"):
        "aa1fc216bda8248b583fad817b04260d339e2ec6cba5786564d3fcc0b5351148",
    ("src/lib/env.ts", "literal authentication secret"):
        "8d503df3c75118089fcc8458194e1bdbf25e6b5f31a8e951f7b04c090f553baa",
    # A provider-shaped ID used by the simulated Razorpay transport.
    ("src/lib/razorpay.integration.test.ts", "Razorpay key ID"):
        "7afa4a3764ff003eb534fdc25bf121aad2c7144e15465bc347d368b78196b1e1",
}
# Fixed documentation, staging interpolation and negative provision-test inputs.
URL_FIXTURE_DIGESTS = {
    "docs/guides/DEPLOYMENT.md": {
        "aed5e38ba64ad4770dea47d0fa6fbec768faba0ce8cd22ea7283ea8bda840285",
    },
    "docs/guides/PRODUCTION_INFRASTRUCTURE.md": {
        "ada91dd968c5bf4bdea078bb5422d69472763f47f7a2320cfa5ef11041460c04",
    },
    "scripts/staging.cjs": {
        "93c124897d800bace40e2f0efc6658c188e91f7399c12de3df2607737353d30a",
    },
    "src/lib/public-demo/provision.test.ts": {
        "78f986c9a013c70ce2f2704e4e29c7573d1d4ddce90ef72fe3d3b2c1d8f09637",
        "916da2144b028e5b22d97506170c701da97f9eb2ad44d75880ec421b8dcc023d",
    },
}
# Keep these basename globs aligned with the local configuration block in .gitignore.
ENV_GLOBS = (".env", ".env.*", "*.env", "*.env.local", "*.env.production", "*.env.staging")
ENV_TEMPLATES = {".env.example", ".env.public-demo.example", "staging.env.example"}
SENSITIVE_SUFFIX = re.compile(r"\.(?:db|sqlite3?|dump|bak|backup|tfstate)(?:$|[-.])|\.(?:pem|p12|pfx|key|jks|keystore|kdbx)$", re.I)
ARCHIVE_SIGNATURES = (b"SQLite format 3\0", b"PGDMP", b"PK\x03\x04", b"\x1f\x8b", b"7z\xbc\xaf\x27\x1c", b"Rar!")
CONNECTION = re.compile(rb"\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?)://([^/:\s]+):([^@/\s]+)@([^:/?\s'\"<>]+)", re.I)
PLACEHOLDER = re.compile(rb"\b(?:fixture|placeholder|example|replace[_-][a-z_]+)\b", re.I)

DUMP_HEADER = re.compile(
    rb"(?im)^--[ \t]*(?:PostgreSQL database(?: cluster)? dump(?:[ \t]+complete)?"
    rb"|(?:MySQL|MariaDB) dump\b[^\r\n]*|Dump completed on\b[^\r\n]*)[ \t]*\r?$"
)
SQLITE_DUMP = re.compile(
    rb"(?im)^PRAGMA[ \t]+foreign_keys[ \t]*=[ \t]*OFF;[ \t]*\r?\n"
    rb"[ \t]*BEGIN[ \t]+TRANSACTION;[ \t]*\r?$"
)
SQLITE_DATA = re.compile(rb"(?im)^INSERT[ \t]+INTO[ \t]+[^\r\n;]+[ \t]+VALUES[ \t]*\(")
COPY_DATA = re.compile(rb"(?im)^COPY[ \t]+[^\r\n;]+[ \t]+FROM[ \t]+stdin;[ \t]*\r?$")
COPY_END = re.compile(rb"(?m)^\\\.[ \t]*\r?$")

AUTH_NAMES = rb"(?:AUTH[_-]SECRET|NEXTAUTH[_-]SECRET|JWT[_-]SECRET|SESSION[_-]SECRET|SHOP[_-]OPERATIONS[_-]TOKEN|STOCK[_-]CLEANUP[_-]TOKEN)"
ENCODED = rb"([A-Za-z0-9+/_-]{32,}={0,2})"
AUTH_LITERAL = re.compile(
    rb"(?im)\b" + AUTH_NAMES + rb"""["']?[ \t]*[:=][ \t]*["']?""" + ENCODED
    + rb"""(?=$|[\s"',;\]\}])"""
)
AUTH_FILENAME = re.compile(
    rb"(?i)(?<![A-Za-z0-9])" + AUTH_NAMES + rb"(?:[=_-])" + ENCODED + rb"(?=$|\.)"
)

# Provider prefixes can appear anywhere in a path component.
FILENAME_PATTERNS = tuple(
    re.compile(pattern.removeprefix(rb"\b").removesuffix(rb"\b"))
    for label, pattern in PATTERNS.items() if label != "private key"
)


def is_generated_secret(value):
    if value in {b"replace_with_secure_random_value"}:
        return False
    if re.fullmatch(rb"[0-9a-fA-F]{48,}", value):
        return True
    if any(c in value for c in b"+/") and any(c in value for c in b"-_"):
        return False
    raw = value.rstrip(b"=")
    padded = raw + b"=" * (-len(raw) % 4)
    if b"=" in value and value != padded:
        return False
    try:
        decoded = base64.b64decode(padded, altchars=b"-_", validate=True)
    except (ValueError, binascii.Error):
        return False
    canonical = base64.urlsafe_b64encode(decoded) if any(c in value for c in b"-_") else base64.b64encode(decoded)
    # Only recognize canonical encodings of at least 24 bytes. Reject repetitive sample strings.
    entropy = -sum((n / len(raw)) * math.log2(n / len(raw)) for n in Counter(raw).values())
    return len(decoded) >= 24 and raw == canonical.rstrip(b"=") and entropy >= 3.5


def credential_in_path(path):
    for part in pathlib.PurePosixPath(path).parts:
        data = part.encode("utf-8")
        if any(pattern.search(data) for pattern in FILENAME_PATTERNS):
            return True
        if any(is_generated_secret(match[1]) for match in AUTH_FILENAME.finditer(data)):
            return True
    return False


def display_path(path, index):
    return f"[redacted path, index entry {index}]" if credential_in_path(path) else json.dumps(path)


def text_dump(data):
    header = data.removeprefix(b"\xef\xbb\xbf")[:8192]
    return (DUMP_HEADER.search(header) or (SQLITE_DUMP.search(header) and SQLITE_DATA.search(data))
            or (COPY_DATA.search(data) and COPY_END.search(data)))


def findings(path, data):
    parts = pathlib.PurePosixPath(path).parts
    name = parts[-1]
    if credential_in_path(path):
        yield ("credential-like value in filename", None)
    if (path not in ENV_TEMPLATES and any(fnmatchcase(name, glob) for glob in ENV_GLOBS)
            or SENSITIVE_SUFFIX.search(name)
            or name in {".pgpass", ".netrc", ".npmrc", "credentials.json", "id_rsa", "id_ed25519"}
            or set(parts[:-1]).intersection({"secrets", "backups", "dumps"})
            or data.startswith(ARCHIVE_SIGNATURES)):
        yield ("sensitive filename or archive", None)
    if b"\0" in data[:8192]:
        return
    if text_dump(data):
        yield ("plain-text database dump", None)
    for match in AUTH_LITERAL.finditer(data):
        known = FIXTURE_DIGESTS.get((path, "literal authentication secret"))
        if is_generated_secret(match[1]) and hashlib.sha256(match[1]).hexdigest() != known:
            yield ("literal authentication secret", 1 + data.count(b"\n", 0, match.start()))
    for label, pattern in PATTERNS.items():
        for match in re.finditer(pattern, data):
            expected = FIXTURE_DIGESTS.get((path, label))
            if expected == hashlib.sha256(match[0]).hexdigest():
                continue
            yield (label, 1 + data.count(b"\n", 0, match.start()))
    for match in CONNECTION.finditer(data):
        if hashlib.sha256(match[0]).hexdigest() in URL_FIXTURE_DIGESTS.get(path, ()):
            continue
        user, password, host = (part.lower() for part in match.groups())
        if user == password == b"fixture" and host in {b"127.0.0.1", b"localhost", b"[::1]"}:
            continue
        if path in ENV_TEMPLATES and PLACEHOLDER.search(password):
            continue
        if user in {b"user", b"operator", b"reader", b"owner"} and password in {
            b"password", b"replace", b"replace_me", b"replace_with_password",
        }:
            continue
        yield ("database URL with password", 1 + data.count(b"\n", 0, match.start()))


def check_index():
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
        bad = 0
        count = 0
        records = subprocess.check_output(["git", "ls-files", "--stage", "-z"]).split(b"\0")
        for entry in filter(None, records):
            metadata, path_bytes = entry.split(b"\t", 1)
            mode, oid, stage = metadata.split()
            if stage != b"0":
                raise ValueError("Resolve merge conflicts before scanning.")
            if mode == b"160000":
                raise ValueError("Git submodules require separate exposure review.")
            path = path_bytes.decode("utf-8", "backslashreplace")
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            header = reader.stdout.readline().split()
            if len(header) != 3 or header[1] != b"blob":
                raise ValueError("Could not inspect a staged blob.")
            data = reader.stdout.read(int(header[2]))
            reader.stdout.read(1)
            count += 1
            for label, line in findings(path, data):
                print(f"{display_path(path, count)}{f':{line}' if line else ''}  {label}", file=sys.stderr)
                bad += 1
        reader.stdin.close()
    print(f"Inspected {count} staged files. Flagged {bad} candidate exposures.")
    return 1 if bad else 0


def self_test():
    fake = b"sk_" + b"test_" + b"X" * 24
    assert list(findings("src/sample.ts", b"\n" + fake)) == [("Stripe credential", 2)]
    assert list(findings(".env.local", b"SETTING=example")) == [("sensitive filename or archive", None)]
    assert list(findings("fixture.data", b"SQLite format 3\0")) == [("sensitive filename or archive", None)]
    assert list(findings("notes.md", b"postgresql://service:" + b"syntheticpass@database.internal/shop")) == [
        ("database URL with password", 1)
    ]
    assert not list(findings("tests/sample.ts", b"postgresql://fixture:fixture@127.0.0.1/shop"))
    assert not list(findings(".env.example", b"stripe_secret=replace_me"))
    for suffix in ("", ".local", ".production", ".staging"):
        name = "nested/web.env" + suffix
        assert list(findings(name, b"SETTING=value")) == [("sensitive filename or archive", None)]
        assert not list(findings(name + ".example", b"SETTING=placeholder"))
        assert subprocess.run(["git", "check-ignore", "--no-index", "-q", name], check=False).returncode == 0
    for template in ENV_TEMPLATES:
        assert not list(findings(template, b"SETTING=placeholder"))
        assert subprocess.run(["git", "check-ignore", "--no-index", "-q", template], check=False).returncode == 1
    assert subprocess.run(["git", "check-ignore", "--no-index", "-q", "nested/.env.example"], check=False).returncode == 0
    assert list(findings("nested/.env.example", b"SETTING=value")) == [("sensitive filename or archive", None)]

    for header in (b"PostgreSQL database dump", b"MySQL dump 10.13", b"MariaDB dump 10.19"):
        assert list(findings("export.sql", b"-- " + header + b"\nCREATE TABLE item(id INT);")) == [
            ("plain-text database dump", None)
        ]
    assert list(findings("data.txt", b"PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n"
                         b"INSERT INTO item VALUES(1);\nCOMMIT;")) == [("plain-text database dump", None)]
    assert list(findings("data.sql", b"COPY item FROM stdin;\n1\n\\.\n")) == [("plain-text database dump", None)]
    assert not list(findings("prisma/migrations/sample/migration.sql",
                             b"-- migrate existing table\nCREATE TABLE item(id INT);\nINSERT INTO item VALUES(1);"))
    assert not list(findings("prisma/legacy.sql", b"PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n"
                             b"INSERT INTO new_item SELECT * FROM item;\nCOMMIT;"))

    sample = hashlib.sha256(b"public synthetic encoding fixture").digest()
    for token in (base64.b64encode(sample), base64.urlsafe_b64encode(sample).rstrip(b"="), sample.hex().encode()):
        assert list(findings("config.txt", b"AUTH_SECRET=" + token)) == [("literal authentication secret", 1)]
    assert not list(findings("notes.txt", b"AUTH_SECRET=" + b"A" * 44))
    assert not list(findings("notes.txt", b"AUTH_SECRET=replace_with_secure_random_value"))
    assert not list(findings("notes.txt", b"DESCRIPTION=" + base64.b64encode(sample)))
    assert not list(findings("notes.txt", b"AUTH_SECRET=" + base64.b64encode(sample) + b"=="))

    for path in ("capture_" + fake.decode() + ".png", "capture" + fake.decode() + ".png",
                 "folder_" + fake.decode() + "/data.bin",
                 "auth-secret_" + base64.urlsafe_b64encode(sample).rstrip(b"=").decode() + ".txt"):
        assert list(findings(path, b"\0binary")) == [("credential-like value in filename", None)]
        assert display_path(path, 3) == "[redacted path, index entry 3]"
    for path in ("stripe-webhook-setup.png", "sk_test_placeholder.txt", "AUTH_SECRET=replace_me.txt"):
        assert not list(findings(path, b"\0binary"))
        assert display_path(path, 3) == json.dumps(path)
    print("Repository exposure checks passed synthetic self-tests.")


if __name__ == "__main__":
    self_test()
    sys.exit(check_index())
