// Bound queued work as well as active work. Timers exist only while a caller waits.
function createWorkGate(maxActive, maxQueued, waitMs) {
  let active = 0;
  const queue = [];
  function acquire() {
    if (active < maxActive) { active++; return Promise.resolve(release); }
    if (queue.length >= maxQueued) return Promise.reject(new Error("Demo work capacity exceeded."));
    return new Promise((resolve, reject) => {
      const item = { resolve, timer: setTimeout(() => {
        const index = queue.indexOf(item);
        if (index >= 0) queue.splice(index, 1);
        reject(new Error("Demo work wait timed out."));
      }, waitMs) };
      queue.push(item);
    });
  }
  function release() {
    const next = queue.shift();
    if (next) { clearTimeout(next.timer); next.resolve(release); }
    else active--;
  }
  return async function run(operation) {
    const done = await acquire();
    try { return await operation(); } finally { done(); }
  };
}
module.exports = { createWorkGate };
