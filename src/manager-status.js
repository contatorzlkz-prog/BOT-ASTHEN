import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { clearRuntimePresence, publishRuntimePresence } from './supabase.js';

export function startManagerStatusPublisher(
  client,
  getBridgeStatus,
  { intervalMs = 4000, getCatalogStatus = () => ({}), getTicketStatus = () => ({}) } = {}
) {
  const dataDir = path.resolve(
    process.env.ASTHEN_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const target = path.join(dataDir, 'runtime-status.json');
  const temporary = target + '.tmp';
  const instanceId = randomUUID();
  const botVersion = (() => {
    try { return fs.readFileSync(path.resolve(process.cwd(), 'VERSION.txt'), 'utf8').trim(); }
    catch { return null; }
  })();

  let stopped = false;
  let presenceInFlight = false;
  let lastPresenceError = '';
  let lastCpu = process.cpuUsage();
  let lastCpuAt = Date.now();
  let lastSnapshot = null;

  function readProcessMetrics() {
    const now = Date.now();
    const cpuDelta = process.cpuUsage(lastCpu);
    const elapsedMicros = Math.max(1, now - lastCpuAt) * 1000;
    const logicalCores = Math.max(1, os.availableParallelism?.() || os.cpus().length || 1);
    const cpuPercent = Math.max(
      0,
      Math.min(100, ((cpuDelta.user + cpuDelta.system) / (elapsedMicros * logicalCores)) * 100)
    );

    lastCpu = process.cpuUsage();
    lastCpuAt = now;

    return {
      pid: process.pid,
      rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      cpuPercent: Math.round(cpuPercent * 10) / 10
    };
  }

  function writeLocalSnapshot(snapshot) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(snapshot), 'utf8');
    fs.renameSync(temporary, target);
  }

  function publish() {
    if (stopped) return;

    try {
      const bridge = typeof getBridgeStatus === 'function' ? getBridgeStatus() : {};
      let catalog = {};
      let tickets = {};
      try {
        catalog = typeof getCatalogStatus === 'function' ? getCatalogStatus() || {} : {};
      } catch {
        catalog = {};
      }
      try {
        tickets = typeof getTicketStatus === 'function' ? getTicketStatus() || {} : {};
      } catch {
        tickets = {};
      }

      const updatedAt = new Date().toISOString();
      const snapshot = {
        online: true,
        instanceId,
        updatedAt,
        // A dead process is considered offline quickly even after an abnormal termination.
        expiresAt: Date.now() + 12_000,
        botVersion,
        process: readProcessMetrics(),
        discord: {
          connected: Boolean(client?.isReady?.()),
          username: client?.user?.tag || null,
          guildCount: client?.guilds?.cache?.size || 0
        },
        tickets,
        minecraft: {
          apiRunning: bridge.running === true,
          pluginOnline: bridge.pluginOnline === true,
          pending: Number(bridge.pending || 0),
          receivedKitCount: Array.isArray(bridge.kits) ? bridge.kits.length : 0,
          kitCount: Math.max(0, Number(catalog.syncedCount) || 0),
          listedKitCount: Math.max(0, Number(catalog.visibleCount) || 0),
          forSaleKitCount: Math.max(0, Number(catalog.saleableCount) || 0),
          lastContactAt: bridge.lastPluginContactAt || null,
          lastSyncAt: bridge.lastKitsSyncAt || null,
          lastAuthErrorAt: bridge.lastUnauthorizedAt || null,
          lastAuthErrorRoute: bridge.lastUnauthorizedRoute || null
        }
      };

      writeLocalSnapshot(snapshot);
      lastSnapshot = snapshot;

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
  }

  function markOfflineOnExit() {
    try {
      const snapshot = {
        ...(lastSnapshot || {}),
        online: false,
        instanceId,
        updatedAt: new Date().toISOString(),
        expiresAt: 0,
        process: {
          pid: process.pid,
          rssMb: 0,
          cpuPercent: 0
        },
        discord: {
          connected: false,
          username: lastSnapshot?.discord?.username || null,
          guildCount: lastSnapshot?.discord?.guildCount || 0
        },
        minecraft: {
          ...(lastSnapshot?.minecraft || {}),
          apiRunning: false,
          pluginOnline: false,
          pending: 0
        }
      };
      writeLocalSnapshot(snapshot);
    } catch {
      // Exit handlers must remain synchronous and must not throw.
    }
  }

  process.once('exit', markOfflineOnExit);
  publish();
  const timer = setInterval(publish, Math.max(2000, Number(intervalMs) || 4000));
  timer.unref?.();

  return async () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    markOfflineOnExit();
    try {
      await clearRuntimePresence(instanceId);
    } catch (error) {
      console.warn('[Asthen Central] Não foi possível encerrar a presença compartilhada:', error.message);
    }
  };
}
