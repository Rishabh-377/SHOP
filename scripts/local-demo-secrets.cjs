const { randomBytes } = require("node:crypto");
const { chmodSync, lstatSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");

const directory = join(homedir(), ".local", "share", "shop-demo");
const password = () => randomBytes(24).toString("base64url");

function checkPrivate(path, isDirectory) {
  const stats = lstatSync(path);
  const expectedType = isDirectory ? stats.isDirectory() : stats.isFile();
  if (!expectedType || stats.uid !== process.getuid() || stats.mode & 0o077) {
    throw new Error("SHOP credential storage must be owner-only and cannot be a symbolic link.");
  }
}

function credentialsPath(name) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  checkPrivate(directory, true);
  return join(directory, name);
}

function writeCredentials(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  chmodSync(path, 0o600);
}

function readCredentials(path) {
  checkPrivate(path, false);
  return JSON.parse(readFileSync(path, "utf8"));
}

module.exports = { credentialsPath, writeCredentials, readCredentials, password };
