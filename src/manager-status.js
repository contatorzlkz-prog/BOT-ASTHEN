import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { clearRuntimePresence, publishRuntimePresence } from './supabase.js';

export function startManagerStatusPublisher(client, getBridgeStatus, { intervalMs = 5000 } = {}) {
  const dataDir = path.resolve(
    process.env.ASTHEN_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const target = path.join(dataDir, 'runtime-status.json');
  const temporary = target + '.tmp';
  let stopped = false;
  let presenceInFlight = false;
  let lastPresenceError = '';
  const instanceId = randomUUID();
  const botVersion = (() => {
    try { return fs.readFileSync(path.resolve(process.cwd(), 'VERSION.txt'), 'utf8').trim(); }
    catch { return null; }
  })();

  const publish = () => {
    if (stopped) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const bridge = typeof getBridgeStatus === 'function' ? getBridgeStatus() : {};
      const updatedAt = new Date().toISOString();
      const snapshot = {
        online: true,
        instanceId,
        updatedAt,
        expiresAt: Date.now() + 30_000,
        botVersion,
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

      if (!presenceInFlight) {
        presenceInFlight = true;
        void publishRuntimePresence(snapshot)
          .then(() => { lastPresenceError = ''; })
          .catch(error => {
            if (lastPresenceError !== error.message) {
              console.warn('[Asthen Central] Estado compartilhado indisponível:', error.message);
              lastPresenceError = error.message;
            }
          })
          .finally(() => { presenceInFlight = false; });
      }
    } catch (error) {
      console.warn('[Asthen Central] Não foi possível atualizar o estado local:', error.message);
    }
  };

  publish();
  const timer = setInterval(publish, Math.max(2000, Number(intervalMs) || 5000));
  timer.unref?.();

  return async () => {
    stopped = true;
    clearInterval(timer);
    try {
      const offlineSnapshot = {
        online: false,
        instanceId,
        updatedAt: new Date().toISOString(),
        expiresAt: 0,
        botVersion,
        discord: {
          connected: false,
          username: client?.user?.tag || null,
          guildCount: client?.guilds?.cache?.size || 0
        },
        minecraft: {
          apiRunning: false,
          pluginOnline: false,
          pending: 0,
          kitCount: 0,
          lastContactAt: null,
          lastSyncAt: null
        }
      };
      fs.writeFileSync(temporary, JSON.stringify(offlineSnapshot), 'utf8');
      fs.renameSync(temporary, target);
    } catch (error) {
      console.warn('[Asthen Central] Não foi possível gravar o estado local offline:', error.message);
    }
    try {
      await clearRuntimePresence(instanceId);
    } catch (error) {
      console.warn('[Asthen Central] Não foi possível encerrar a presença compartilhada:', error.message);
    }
  };
}
