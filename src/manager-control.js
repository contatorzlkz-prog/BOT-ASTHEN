import readline from 'node:readline';

export function startManagerControl({ onShutdown } = {}) {
  if (process.env.ASTHEN_MANAGER_MODE !== '1' || typeof onShutdown !== 'function') {
    return { close() {} };
  }

  const input = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false
  });

  let requested = false;
  input.on('line', line => {
    if (requested || String(line).trim().toLowerCase() !== 'shutdown') return;
    requested = true;
    void Promise.resolve().then(() => onShutdown('CENTRAL'));
  });

  return { close: () => input.close() };
}
