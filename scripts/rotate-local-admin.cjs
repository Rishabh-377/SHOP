const { resolve } = require("node:path");
const { chmodSync, mkdtempSync, realpathSync, unlinkSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { backup, DatabaseSync } = require("node:sqlite");
const bcrypt = require("bcryptjs");
const { credentialsPath, password, writeCredentials } = require("./local-demo-secrets.cjs");

async function main() {
  const file = resolve(__dirname, "../prisma/dev.db");
  if (realpathSync(file) !== file) throw new Error("Expected a regular local SQLite database.");
  const db = new DatabaseSync(file);
  let saved;
  let rotated = false;
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
    const admins = db.prepare("SELECT id, email FROM users WHERE role = 'ADMIN' LIMIT 2").all();
    if (admins.length !== 1) throw new Error("Expected exactly one local administrator. No credentials were changed.");
    const current = admins[0];
    const email = "shop-local-admin@example.test";
    if (current.email === email) throw new Error("The local administrator was already rotated.");
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new Error("The local demo identity is already in use.");
    const backupDirectory = mkdtempSync(resolve(tmpdir(), "shop-admin-backup-"));
    const backupFile = resolve(backupDirectory, "dev.db");
    await backup(db, backupFile);
    chmodSync(backupFile, 0o600);
    const copy = new DatabaseSync(backupFile, { readOnly: true });
    try {
      if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
          copy.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Backup validation failed.");
    } finally { copy.close(); }

    const credential = { email, password: password() };
    const hash = await bcrypt.hash(credential.password, 12);
    const path = credentialsPath("development-admin.json");
    writeCredentials(path, credential);
    saved = path;
    const update = db.prepare("UPDATE users SET email = ?, password_hash = ?, updated_at = ?, staff_version = staff_version + 1 WHERE id = ? AND email = ? AND role = 'ADMIN'");
    if (update.run(email, hash, new Date().toISOString(), current.id, current.email).changes !== 1) {
      throw new Error("Administrator changed concurrently. Rotation did not proceed.");
    }
    rotated = true;
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(current.email)) throw new Error("Previous identity still exists.");
    console.log(`Rotated the local administrator and preserved its account ID. Credentials: ${path}`);
    console.log(`Verified pre-rotation backup: ${backupFile}`);
  } finally {
    db.close();
    if (saved && !rotated) unlinkSync(saved);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
