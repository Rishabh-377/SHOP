"""Check the staged Git snapshot for high-confidence secrets and private artifacts."""
import hashlib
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
    "literal authentication secret": rb'\b(?:AUTH_SECRET|JWT_SECRET|SESSION_SECRET|SHOP_OPERATIONS_TOKEN|STOCK_CLEANUP_TOKEN)[\x22\x27]?\s*[:=]\s*[\x22\x27]?[A-Fa-f0-9]{48,}\b',
    "OpenAI API key": rb"\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{28,}\b",
}
FIXTURE_DIGESTS = {
    # The simulated Razorpay integration uses a provider-shaped ID with a mocked transport.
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
ENV_TEMPLATES = {".env.example", ".env.public-demo.example", "staging.env.example"}
SENSITIVE_SUFFIX = re.compile(r"\.(?:db|sqlite3?|dump|bak|backup|tfstate)(?:$|[-.])|\.(?:pem|p12|pfx|key|jks|keystore|kdbx)$", re.I)
ARCHIVE_SIGNATURES = (b"SQLite format 3\0", b"PGDMP", b"PK\x03\x04", b"\x1f\x8b", b"7z\xbc\xaf\x27\x1c", b"Rar!")
CONNECTION = re.compile(rb"\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?)://([^/:\s]+):([^@/\s]+)@([^:/?\s'\"<>]+)", re.I)
PLACEHOLDER = re.compile(rb"\b(?:fixture|placeholder|example|replace[_-][a-z_]+)\b", re.I)


def findings(path, data):
    parts = pathlib.PurePosixPath(path).parts
    name = parts[-1]
    if (path not in ENV_TEMPLATES and (name == ".env" or name.startswith(".env.") or name.endswith(".env"))
            or SENSITIVE_SUFFIX.search(name)
            or name in {".pgpass", ".netrc", ".npmrc", "credentials.json", "id_rsa", "id_ed25519"}
            or set(parts[:-1]).intersection({"secrets", "backups", "dumps"})
            or data.startswith(ARCHIVE_SIGNATURES)):
        yield ("sensitive filename or archive", None)
    if b"\0" in data[:8192]:
        return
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
                print(f"{json.dumps(path)}{f':{line}' if line else ''}  {label}", file=sys.stderr)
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
    print("Repository exposure checks passed synthetic self-tests.")


if __name__ == "__main__":
    self_test()
    sys.exit(check_index())
