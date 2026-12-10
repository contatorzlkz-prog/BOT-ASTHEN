import fs from 'node:fs';
import path from 'node:path';

export function startManagerStatusPublisher(client, getBridgeStatus, { intervalMs = 5000 } = {}) {
  const dataDir = path.resolve(
    process.env.ASTHEN_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const target = path.join(dataDir, 'runtime-status.json');
  const temporary = target + '.tmp';
  let stopped = false;

  const publish = () => {
    if (stopped) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const bridge = typeof getBridgeStatus === 'function' ? getBridgeStatus() : {};
      const snapshot = {
        updatedAt: new Date().toISOString(),
        discord: {
          connected: Boolean(client?.isReady?.()),
          username: client?.user?.tag || null,
          guildCount: client?.guilds?.cache?.size || 0
        },
        minecraft: {
          apiRunning: bridge.running === true,
          pluginOnline: bridge.pluginOnline === true,
          pending: Number(bridge.pending || 0),
          kitCount: Array.isArray(bridge.kits) ? bridge.kits.length : 0,
          lastContactAt: bridge.lastPluginContactAt || null,
          lastSyncAt: bridge.lastKitsSyncAt || null
        }
      };
      fs.writeFileSync(temporary, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(temporary, target);
    } catch (error) {
      console.warn('[Asthen Central] Não foi possível atualizar o estado local:', error.message);
    }
  };

  publish();
  const timer = setInterval(publish, Math.max(2000, Number(intervalMs) || 5000));
  timer.unref?.();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
