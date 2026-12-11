import readline from 'node:readline';

const RESPONSE_PREFIX = 'ASTHEN_CENTRAL_RESULT:';

export function startManagerControl({ onShutdown, onCommand } = {}) {
  if (process.env.ASTHEN_MANAGER_MODE !== '1' || typeof onShutdown !== 'function') {
    return { close() {} };
  }

  const input = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
    terminal: false
  });

  let requested = false;
  const pending = new Set();

  input.on('line', line => {
    const raw = String(line || '').trim();
    if (!raw) return;
    if (!requested && raw.toLowerCase() === 'shutdown') {
      requested = true;
      void Promise.resolve().then(() => onShutdown('CENTRAL'));
      return;
    }
    if (typeof onCommand !== 'function') return;

    let command;
    try {
      command = JSON.parse(raw);
    } catch {
      return;
    }
    if (command?.type !== 'central-action'
        || typeof command.id !== 'string'
        || !/^[a-f0-9-]{36}$/i.test(command.id)
        || pending.has(command.id)) return;

    pending.add(command.id);
    void Promise.resolve()
      .then(() => onCommand(command))
      .then(result => {
        process.stdout.write(RESPONSE_PREFIX + JSON.stringify({
          id: command.id,
          ok: true,
          result: result || null
        }) + '\n');
      })
      .catch(error => {
        process.stdout.write(RESPONSE_PREFIX + JSON.stringify({
          id: command.id,
          ok: false,
          error: String(error?.message || error || 'Ação não concluída.')
        }) + '\n');
      })
      .finally(() => pending.delete(command.id));
  });

  return { close: () => input.close() };
}
