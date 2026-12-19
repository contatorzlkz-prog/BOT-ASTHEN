import { randomUUID } from 'node:crypto';
import { scheduleSupabaseSync, initializeSupabaseSync } from './supabase.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.ASTHEN_DATA_DIR?.trim() || path.resolve(currentDir, '../data'));
const dataFile = path.join(dataDir, 'state.json');

function secureLocalPath(target, mode) {
  // POSIX permission bits are meaningful on Linux/macOS. Windows uses inherited
  // NTFS ACLs; chmod there is not a reliable ACL-management mechanism.
  if (process.platform === 'win32') return;
  try { fs.chmodSync(target, mode); } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[Asthen] Não foi possível restringir permissões locais:', error.message);
  }
}

function ensureSecureDataDir() {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  secureLocalPath(dataDir, 0o700);
}

const emptyState = () => ({
  guilds: {}, tickets: {}, purchaseDrafts: {}, players: {},
  tombstones: { tickets: {}, purchaseDrafts: {}, players: {} }
});
let state = emptyState();
const pluginSyncedGuildsThisSession = new Set();

function tombstoneBucket(name) {
  if (!state.tombstones || typeof state.tombstones !== 'object') state.tombstones = {};
  if (!state.tombstones[name] || typeof state.tombstones[name] !== 'object') state.tombstones[name] = {};
  return state.tombstones[name];
}
function markDeleted(name, key) { tombstoneBucket(name)[String(key)] = new Date().toISOString(); }
function clearDeleted(name, key) { delete tombstoneBucket(name)[String(key)]; }

function normalizeKitName(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function makeKitDisplayName(name) {
  return String(name || 'Kit')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

function formatBrlCents(cents) {
  const value = Number(cents);
  if (!Number.isSafeInteger(value) || value <= 0 || value > 99999999) return '';
  return 'R$ ' + (value / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function legacyPriceToCents(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || value > 999999.99) return null;
    return Math.round(value * 100);
  }

  let raw = String(value ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (raw.includes(',')) {
    raw = raw.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
    raw = raw.replace(/\./g, '');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;

  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999.99) return null;
  return Math.round(amount * 100);
}

function defaultGuildConfig() {
  return {
    supportPanelChannelId: '1580369729976008745',
    supportPanelMessageId: null,
    supportPanelVersion: null,
    supportCategoryId: null,
    shopPanelChannelId: '1583868396041408632',
    shopBannerImageUrl: '',
    shopCategoryId: null,
    ordersChannelId: null,
    buyersChannelId: null,
    pendingTicketRoleCleanupId: null,
    registrationChannelId: null,
    registrationPanelMessageId: null,
    registrationPanelVersion: null,
    // null allows all plugin kits; an array limits the catalog to normalized kit names.
    shopKitAllowlist: null,
    kits: []
  };
}

function ensureGuildConfig(guildId) {
  if (!state.guilds[guildId]) state.guilds[guildId] = defaultGuildConfig();
  const config = state.guilds[guildId];
  delete config.logsChannelId;
  const defaults = defaultGuildConfig();
  let migratedLegacyPermissions = false;
  const legacyStaffRoleId = String(config.staffRoleId || '').trim();
  if (legacyStaffRoleId) {
    config.pendingTicketRoleCleanupId ||= legacyStaffRoleId;
    delete config.staffRoleId;
    migratedLegacyPermissions = true;
  }

  for (const [key, value] of Object.entries(defaults)) {
    if (!(key in config)) config[key] = value;
  }
  if (!String(config.shopPanelChannelId || '').trim()) config.shopPanelChannelId = '1583868396041408632';

  if (!Array.isArray(config.kits)) config.kits = [];
  // Discard obsolete player-role settings. ASTHEN no longer grants or removes server roles.
  if ('memberRoleId' in config || 'registrationBypassRoleIds' in config) {
    delete config.memberRoleId;
    delete config.registrationBypassRoleIds;
    migratedLegacyPermissions = true;
  }
  delete config.hiddenPluginKits;
  delete config.pluginSyncReceived;

  // Pix is fixed for this store; discard values left by the old /pix command.
  delete config.pixKey;
  delete config.pixInstructions;

  // Preserve previous plugin records; getShopKits hides legacy manual entries.
  config.kits = config.kits.map(kit => ({
    ...kit,
    displayName: kit.displayName || makeKitDisplayName(kit.name),
    description: String(kit.description || ''),
    imageUrl: String(kit.imageUrl || ''),
    price: String(kit.price || ''),
    priceCents: Number.isSafeInteger(Number(kit.priceCents)) && Number(kit.priceCents) > 0
      ? Number(kit.priceCents) : null,
    pluginForSale: kit.pluginForSale === true,
    forSale: kit.forSale === true,
    manuallyUnavailable: false,
    missingFromPlugin: kit.missingFromPlugin === true,
    pluginEnabled: typeof kit.pluginEnabled === 'boolean'
      ? kit.pluginEnabled
      : kit.missingFromPlugin === true ? false : kit.enabled !== false,
    // Older plugin syncs stored pluginForSale/pluginEnabled but not pluginManaged.
    // Recognize those records during migration so getShopKits does not hide them.
    pluginManaged: kit.pluginManaged === true
      || Object.prototype.hasOwnProperty.call(kit, 'pluginForSale')
      || Object.prototype.hasOwnProperty.call(kit, 'pluginEnabled')
      || kit.missingFromPlugin === true,
    storeVisible: kit.storeVisible !== false,
    storeConfigured: typeof kit.storeConfigured === 'boolean'
      ? kit.storeConfigured
      : Boolean(String(kit.description || '').trim()
        || String(kit.imageUrl || '').trim()
        || (String(kit.displayName || '').trim()
          && kit.displayName !== makeKitDisplayName(kit.name))),
    enabled: kit.enabled !== false
  }));

  // Legacy allowlists could silently discard valid kits from DiscordKitBridge.
  // The plugin is now the sole catalog authority, so every synchronized kit is accepted.
  if (config.shopKitAllowlist !== null) {
    config.shopKitAllowlist = null;
    migratedLegacyPermissions = true;
  }

  if (migratedLegacyPermissions) saveStore({ syncRemote: false });
  return config;
}

function preserveCorruptStore(reason) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = dataFile + '.corrupt-' + timestamp + '.bak';
  try {
    fs.copyFileSync(dataFile, backupFile, fs.constants.COPYFILE_EXCL);
    secureLocalPath(backupFile, 0o600);
  } catch (backupError) {
    console.error('[Asthen] Não foi possível criar cópia de recuperação de state.json:', backupError.message);
  }
  throw new Error(
    'O arquivo data/state.json está inválido ou ilegível. O arquivo original foi preservado' +
    (fs.existsSync(backupFile) ? ' e uma cópia foi criada em ' + path.basename(backupFile) : '') +
    '. O bot não iniciou para evitar sobrescrever seus dados. Motivo: ' + reason
  );
}

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getStoreDataDir() {
  return dataDir;
}

export function loadStore() {
  ensureSecureDataDir();

  let contents;
  try {
    contents = fs.readFileSync(dataFile, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') preserveCorruptStore(error.message);
    state = emptyState();
    saveStore({ syncRemote: false });
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(contents);
  } catch (error) {
    preserveCorruptStore('JSON inválido: ' + error.message);
  }

  if (!isPlainRecord(parsed)
      || (parsed.guilds !== undefined && !isPlainRecord(parsed.guilds))
      || (parsed.tickets !== undefined && !isPlainRecord(parsed.tickets))
      || (parsed.purchaseDrafts !== undefined && !isPlainRecord(parsed.purchaseDrafts))
      || (parsed.players !== undefined && !isPlainRecord(parsed.players))
      || (parsed.tombstones !== undefined && !isPlainRecord(parsed.tombstones))) {
    preserveCorruptStore('estrutura de dados incompatível');
  }

  state = {
    guilds: parsed.guilds || {},
    tickets: parsed.tickets || {},
    purchaseDrafts: parsed.purchaseDrafts || {},
    players: parsed.players || {},
    tombstones: {
      tickets: isPlainRecord(parsed.tombstones?.tickets) ? parsed.tombstones.tickets : {},
      purchaseDrafts: isPlainRecord(parsed.tombstones?.purchaseDrafts) ? parsed.tombstones.purchaseDrafts : {},
      players: isPlainRecord(parsed.tombstones?.players) ? parsed.tombstones.players : {}
    }
  };
  for (const guildId of Object.keys(state.guilds)) ensureGuildConfig(guildId);
}

export function saveStore({ syncRemote = true } = {}) {
  const startedAt = Date.now();
  ensureSecureDataDir();
  const temporaryFile = dataFile + '.tmp';
  const contents = JSON.stringify(state, null, 2) + '\n';
  try {
    const descriptor = fs.openSync(temporaryFile, 'w', 0o600);
    try {
      fs.writeFileSync(descriptor, contents, 'utf8');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporaryFile, dataFile);
    secureLocalPath(dataFile, 0o600);
    if (syncRemote) {
      const snapshot = JSON.parse(contents);
      scheduleSupabaseSync(snapshot);
    }
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs >= 50) {
      console.warn('[Asthen Performance] Gravação de state.json levou ' + elapsedMs +
        ' ms (' + contents.length + ' caracteres; ' + Object.keys(state.tickets).length + ' tickets).');
    }
  } catch (error) {
    try { fs.rmSync(temporaryFile, { force: true }); } catch {}
    throw new Error('Falha ao salvar data/state.json: ' + error.message);
  }
}
const PLAYER_SCOPE_MIGRATION_VERSION = 'guild-scope-v1';

function reportLegacyRegistrationMigration(migration) {
  if (migration.migrated) {
    console.info('[Asthen Registro] ' + migration.migrated +
      ' registro(s) antigo(s) com servidor identificável foram migrados após backup.');
  }
  if (migration.unscopedPreserved) {
    console.warn('[Asthen Registro] ' + migration.unscopedPreserved +
      ' registro(s) antigo(s) sem servidor identificável foram preservados sem associação automática.');
  }
}

export function migrateLegacyPlayerRegistrations() {
  const candidates = [];
  let unscopedPreserved = 0;
  for (const [key, record] of Object.entries(state.players || {})) {
    if (!record || typeof record !== 'object' || Array.isArray(record)
        || String(record.guild_id || '').trim()) continue;
    const match = String(key).match(/^(\d{17,20}):(\d{17,20})$/);
    const discordId = String(record.discord_id || '');
    if (match && discordId === match[2]) candidates.push({ key, record, guildId: match[1] });
    else unscopedPreserved += 1;
  }
  if (!candidates.length) return { migrated: 0, unscopedPreserved, backupPath: null };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = dataFile + '.pre-registration-' + PLAYER_SCOPE_MIGRATION_VERSION + '-' +
    stamp + '-' + randomUUID().slice(0, 8) + '.bak';
  try {
    if (fs.existsSync(dataFile)) {
      fs.copyFileSync(dataFile, backupPath, fs.constants.COPYFILE_EXCL);
    } else {
      fs.writeFileSync(backupPath, JSON.stringify(state, null, 2) + '\n', {
        encoding: 'utf8', flag: 'wx', mode: 0o600
      });
    }
    secureLocalPath(backupPath, 0o600);
  } catch (error) {
    throw new Error('Migração de registros interrompida: não foi possível criar o backup local. ' + error.message);
  }

  const originals = candidates.map(({ key, record }) => [key, record]);
  try {
    for (const { key, record, guildId } of candidates) {
      state.players[key] = { ...record, guild_id: guildId };
    }
    saveStore({ syncRemote: false });
  } catch (error) {
    for (const [key, record] of originals) state.players[key] = record;
    throw error;
  }
  return { migrated: candidates.length, unscopedPreserved, backupPath };
}

export async function initializeStoreSync() {
  const result = await initializeSupabaseSync({
    getSnapshot: () => JSON.parse(JSON.stringify(state)),
    applySnapshot: remote => {
      state = {
        guilds: remote.guilds || {},
        tickets: remote.tickets || {},
        purchaseDrafts: remote.purchaseDrafts || {},
        players: remote.players || {},
        tombstones: remote.tombstones || { tickets: {}, purchaseDrafts: {}, players: {} }
      };
      for (const guildId of Object.keys(state.guilds)) ensureGuildConfig(guildId);
    },
    saveLocal: () => saveStore({ syncRemote: false }),
    afterRemoteRestore: () => reportLegacyRegistrationMigration(migrateLegacyPlayerRegistrations())
  });
  if (!result.enabled) {
    reportLegacyRegistrationMigration(migrateLegacyPlayerRegistrations());
  }
  return result;
}

export function getPlayerRegistration(discordId, guildId = null) {
  const id = String(discordId || '').trim();
  if (!id) return null;
  const records = Object.entries(state.players).filter(([key, item]) =>
    String(item?.discord_id || (key === id ? id : '')) === id
  );
  if (guildId) {
    const record = records.find(([, item]) => String(item?.guild_id || '') === String(guildId));
    return record ? { ...record[1] } : null;
  }
  // Backward compatibility: unscoped lookups only work for a single registration.
  return records.length === 1 ? { ...records[0][1] } : null;
}

export function hasUnresolvedLegacyPlayerRegistration(discordId) {
  const id = String(discordId || '').trim();
  if (!id) return false;
  return Object.entries(state.players).some(([key, item]) =>
    String(item?.discord_id || (key === id ? id : '')) === id
    && !String(item?.guild_id || '').trim()
  );
}

export function findPlayerRegistrationByNick(minecraftNick, guildId = null) {
  const normalized = String(minecraftNick || '').trim().toLocaleLowerCase('en-US');
  if (!normalized) return null;
  const guild = guildId ? String(guildId) : null;
  const matches = Object.values(state.players).filter(item =>
    String(item?.minecraft_nick || '').trim().toLocaleLowerCase('en-US') === normalized
  );
  // Consulta sem guild_id preserva compatibilidade somente quando o nick é
  // inequívoco. Se existir em mais de um servidor, não escolhe um registro.
  const record = guild
    ? matches.find(item => String(item?.guild_id || '').trim() === guild)
    : matches.length === 1 ? matches[0] : null;
  return record ? { ...record } : null;
}

export function getUnresolvedLegacyPlayerRegistrationCount() {
  return Object.values(state.players).filter(item =>
    !String(item?.guild_id || '').trim()
  ).length;
}

export function savePlayerRegistration(discordId, minecraftNick, guildId = null, platform = null) {
  const id = String(discordId || '').trim();
  const rawNick = String(minecraftNick ?? '');
  const nick = rawNick.trim();
  if (!/^\d{17,20}$/.test(id)) throw new Error('ID do Discord inválido para o registro.');
  if (rawNick !== nick || !/^[A-Za-z0-9_. ]{1,32}$/.test(nick)) {
    throw new Error('Nick Minecraft inválido. Use de 1 a 32 caracteres válidos.');
  }
  const guild = guildId ? String(guildId) : null;
  const key = guild ? guild + ':' + id : id;
  const normalized = nick.toLocaleLowerCase('en-US');
  const conflict = Object.values(state.players).find(item => {
    if (item?.discord_id === id
        || String(item?.minecraft_nick || '').trim().toLocaleLowerCase('en-US') !== normalized) return false;
    const recordGuild = String(item?.guild_id || '').trim();
    return guild ? recordGuild === guild : !recordGuild;
  });
  if (conflict) throw new Error('Este nick Minecraft já está vinculado a outra conta Discord neste servidor.');
  const previous = getPlayerRegistration(id, guild);
  const now = new Date().toISOString();
  const record = {
    discord_id: id, minecraft_nick: nick,
    platform: 'bedrock',
    created_at: previous?.created_at || now, updated_at: now,
    ...(guild ? { guild_id: guild } : {})
  };
  // Migrate an old single-key record into the guild-scoped key without leaving
  // a stale copy that could be restored by Supabase later.
  if (guild && state.players[id]?.guild_id === guild) {
    markDeleted('players', id);
    delete state.players[id];
  }
  state.players[key] = record;
  clearDeleted('players', key);
  saveStore();
  return { ...record };
}

export function getGuildConfig(guildId) {
  return ensureGuildConfig(guildId);
}


/**
 * Only products synchronized from DiscordKitBridge can appear in the storefront.
 * An empty catalog stays empty until the plugin supplies real products.
 */
export function getShopKits(guildId) {
  const config = ensureGuildConfig(guildId);
  // The public catalog contains only kits that can actually be purchased.
  // Disabled, removed, paused, hidden, and unpriced kits remain in admin config only.
  return config.kits.filter(kit =>
    kit.pluginManaged === true
    && kit.storeVisible !== false
    && kit.missingFromPlugin !== true
    && kit.enabled === true
    && kit.pluginEnabled === true
    && kit.pluginForSale === true
    && kit.forSale === true
    && Number.isSafeInteger(kit.priceCents)
    && kit.priceCents > 0
  );
}

export function updateGuildConfig(guildId, changes) {
  const config = ensureGuildConfig(guildId);
  const safeChanges = { ...(changes || {}) };
  if (Object.prototype.hasOwnProperty.call(safeChanges, 'staffRoleId')) {
    const legacyRoleId = String(safeChanges.staffRoleId || '').trim();
    delete safeChanges.staffRoleId;
    if (legacyRoleId) {
      // Migrate only the old ticket permission cleanup marker; player roles are no longer managed.
      config.pendingTicketRoleCleanupId = legacyRoleId;
    }
  }
  Object.assign(config, safeChanges, { updatedAt: new Date().toISOString() });
  saveStore();
  return config;
}

export function getPendingTicketRoleCleanupId(guildId) {
  const roleId = String(ensureGuildConfig(guildId).pendingTicketRoleCleanupId || '').trim();
  return roleId || null;
}

export function completeTicketRoleCleanup(guildId, roleId) {
  const config = ensureGuildConfig(guildId);
  if (String(config.pendingTicketRoleCleanupId || '') !== String(roleId || '')) return false;
  config.pendingTicketRoleCleanupId = null;
  saveStore();
  return true;
}

/**
 * Reconcile the plugin's list while preserving missing allowed products as unavailable.
 * When a shop allowlist is configured, products outside it are removed and cannot return on sync.
 * Plugin 1.2.0 is authoritative for price and sale status.
 */
export function updateKit(guildId, kitId, changes) {
  const config = ensureGuildConfig(guildId);
  const index = config.kits.findIndex(kit => kit.id === kitId);
  if (index < 0) return null;
  config.kits[index] = { ...config.kits[index], ...changes };
  config.updatedAt = new Date().toISOString();
  saveStore();
  return config.kits[index];
}

export function getPluginCatalogStatus(guildId) {
  const config = ensureGuildConfig(guildId);
  const allPluginKits = config.kits.filter(kit => kit.pluginManaged === true);
  const current = allPluginKits.filter(kit => kit.missingFromPlugin !== true);
  const visible = allPluginKits.filter(kit =>
    kit.storeVisible !== false
    && kit.missingFromPlugin !== true
    && kit.enabled === true
    && kit.pluginEnabled === true
    && kit.pluginForSale === true
    && kit.forSale === true
    && Number.isSafeInteger(kit.priceCents)
    && kit.priceCents > 0
  );
  const saleable = visible;
  return {
    syncedCount: current.length,
    visibleCount: visible.length,
    saleableCount: saleable.length,
    unavailableCount: Math.max(0, visible.length - saleable.length),
    hiddenCount: Math.max(0, allPluginKits.length - visible.length)
  };
}

export function syncPluginKits(guildId, pluginKits) {
  const config = ensureGuildConfig(guildId);
  if (!Array.isArray(pluginKits)) {
    return {
      changed: false,
      kits: config.kits,
      receivedCount: 0,
      acceptedCount: 0,
      rejectedCount: 0,
      invalid: true
    };
  }

  const incoming = pluginKits.filter(item => item
    && typeof item === 'object'
    && !Array.isArray(item)
    && typeof item.name === 'string'
    && /^[A-Za-z0-9_-]{1,32}$/.test(item.name));
  const receivedCount = pluginKits.length;
  const rejectedCount = receivedCount - incoming.length;

  // A partial or unexpected snapshot must not mark valid, previously imported
  // products as missing. Keep the last known-good catalog until the whole
  // plugin payload matches the integration contract.
  if (rejectedCount > 0) {
    return {
      changed: false,
      kits: config.kits,
      receivedCount,
      acceptedCount: 0,
      rejectedCount,
      invalid: true
    };
  }

  const firstSyncThisGuild = !pluginSyncedGuildsThisSession.has(guildId);
  pluginSyncedGuildsThisSession.add(guildId);
  const incomingByName = new Map();
  for (const item of incoming) incomingByName.set(normalizeKitName(item.name), item);

  const existingByName = new Map(config.kits.map(kit => [normalizeKitName(kit.name), kit]));
  const syncedKits = [];

  for (const item of incoming) {
    const key = normalizeKitName(item.name);
    const old = existingByName.get(key);
    const enabledValue = item.enabled ?? item.active;
    const pluginEnabled = enabledValue === true
      || enabledValue === 1
      || (typeof enabledValue === 'string' && enabledValue.trim().toLowerCase() === 'true');
    const manuallyUnavailable = false;
    const hasSaleContract = Object.prototype.hasOwnProperty.call(item, 'for_sale')
      || Object.prototype.hasOwnProperty.call(item, 'forSale')
      || Object.prototype.hasOwnProperty.call(item, 'price_cents')
      || Object.prototype.hasOwnProperty.call(item, 'priceCents');

    // JSON producers may serialize integer cents as a numeric string.
    // Accept only whole-number cents; never reinterpret decimals as cents.
    const rawCents = item.price_cents ?? item.priceCents;
    const parsedCents = rawCents === null || rawCents === undefined
      ? null
      : Number(rawCents);
    const incomingCents = Number.isSafeInteger(parsedCents)
      && parsedCents > 0
      && parsedCents <= 99999999
      ? parsedCents
      : null;

    const priceCents = hasSaleContract
      ? incomingCents
      : Object.prototype.hasOwnProperty.call(item, 'price')
        ? legacyPriceToCents(item.price)
        : (Number.isSafeInteger(old?.priceCents) ? old.priceCents : legacyPriceToCents(old?.price));

    const saleValue = item.for_sale ?? item.forSale;
    const saleEnabled = saleValue === true
      || saleValue === 1
      || (typeof saleValue === 'string' && saleValue.trim().toLowerCase() === 'true');
    const pluginForSale = hasSaleContract
      ? saleEnabled && pluginEnabled && priceCents !== null
      : pluginEnabled && Number.isSafeInteger(priceCents) && priceCents > 0;
    const price = formatBrlCents(priceCents);
    const forSale = pluginForSale;
    const wasConfigured = typeof old?.storeConfigured === 'boolean'
      ? old.storeConfigured
      : Boolean(old && (
        String(old.description || '').trim()
        || String(old.imageUrl || '').trim()
        || (String(old.displayName || '').trim()
          && old.displayName !== makeKitDisplayName(old.name))
      ));
    const itemCountValue = item.items_count ?? item.item_count ?? item.itemsCount ?? item.items;
    const itemCount = Array.isArray(itemCountValue)
      ? itemCountValue.length
      : Number.isFinite(Number(itemCountValue))
        ? Math.max(0, Math.floor(Number(itemCountValue)))
        : (old?.itemCount || 0);

    syncedKits.push({
      id: old?.id || randomUUID().slice(0, 12),
      name: item.name,
      displayName: old?.displayName || makeKitDisplayName(item.name),
      price,
      priceCents,
      pluginForSale,
      forSale,
      description: String(old?.description || ''),
      imageUrl: String(old?.imageUrl || ''),
      enabled: pluginEnabled,
      pluginEnabled,
      manuallyUnavailable,
      missingFromPlugin: false,
      storeConfigured: wasConfigured,
      itemCount,
      storeVisible: old?.storeVisible !== false,
      pluginManaged: true
    });
  }

  const missingKits = config.kits
    .filter(kit => !incomingByName.has(normalizeKitName(kit.name)))
    .map(kit => ({
      ...kit,
      enabled: false,
      manuallyUnavailable: false,
      forSale: false,
      pluginForSale: false,
      pluginEnabled: false,
      missingFromPlugin: true
    }));

  const next = [...syncedKits, ...missingKits];
  const beforeJson = JSON.stringify({ kits: config.kits });
  const afterJson = JSON.stringify({ kits: next });
  if (beforeJson !== afterJson) {
    config.kits = next;
    config.updatedAt = new Date().toISOString();
    saveStore();
  }

  const status = getPluginCatalogStatus(guildId);
  return {
    changed: beforeJson !== afterJson || firstSyncThisGuild,
    kits: config.kits,
    receivedCount,
    acceptedCount: incoming.length,
    rejectedCount,
    ...status
  };
}

export function getTicket(channelId) {
  return state.tickets[channelId] ?? null;
}

export function findTicketByDeliveryRequestId(requestId) {
  const target = String(requestId || '');
  if (!target) return null;
  return Object.values(state.tickets).find(ticket =>
    ticket.type === 'shop' && ticket.deliveryRequestId === target
  ) ?? null;
}

export function listTickets() {
  return Object.values(state.tickets).map(ticket => ({ ...ticket }));
}

export function findOpenTicket(guildId, userId, type = null) {
  return Object.values(state.tickets).find(ticket => {
    if (ticket.guildId !== guildId || ticket.userId !== userId || ticket.status === 'closed') return false;
    if (type === 'shop') return ticket.type === 'shop';
    if (type === 'support') return ticket.type !== 'shop';
    return true;
  }) ?? null;
}

export function saveTicket(ticket) {
  state.tickets[ticket.channelId] = { ...ticket, updatedAt: new Date().toISOString() };
  clearDeleted('tickets', ticket.channelId);
  saveStore();
}

export function updateTicket(channelId, changes) {
  const ticket = state.tickets[channelId];
  if (!ticket) return null;
  Object.assign(ticket, changes, { updatedAt: new Date().toISOString() });
  clearDeleted('tickets', channelId);
  saveStore();
  return ticket;
}

export function appendTicketHistory(channelId, event) {
  const ticket = state.tickets[channelId];
  if (!ticket || !event || typeof event.type !== 'string') return null;
  if (!Array.isArray(ticket.history)) ticket.history = [];
  if (event.eventId && ticket.history.some(item => item.eventId === event.eventId)) {
    return ticket.history[ticket.history.findIndex(item => item.eventId === event.eventId)];
  }
  const entry = {
    ...event,
    at: event.at || new Date().toISOString()
  };
  ticket.history.push(entry);
  ticket.updatedAt = new Date().toISOString();
  clearDeleted('tickets', channelId);
  // Keep the structured audit trail bounded while retaining recent operational events.
  if (ticket.history.length > 500) ticket.history.splice(0, ticket.history.length - 500);
  saveStore();
  return entry;
}

export function pruneOldStoreData(options = {}) {
  const now = Number(options.now ?? Date.now());
  const draftRetentionMs = Number(options.draftRetentionMs ?? 7 * 24 * 60 * 60 * 1000);
  const ticketRetentionMs = Number(options.ticketRetentionMs ?? 90 * 24 * 60 * 60 * 1000);
  let drafts = 0;
  let tickets = 0;

  for (const [key, draft] of Object.entries(state.purchaseDrafts)) {
    if (!draft) continue;
    const updatedAt = Date.parse(draft.updatedAt || draft.createdAt || '');
    if (Number.isFinite(updatedAt) && now - updatedAt > draftRetentionMs) {
      markDeleted('purchaseDrafts', key);
      delete state.purchaseDrafts[key];
      drafts += 1;
    }
  }

  for (const [channelId, ticket] of Object.entries(state.tickets)) {
    if (!ticket || ticket.status !== 'closed' || !ticket.transcriptExportedAt) continue;
    const closedAt = Date.parse(ticket.closedAt || ticket.transcriptExportedAt || '');
    if (Number.isFinite(closedAt) && now - closedAt > ticketRetentionMs) {
      markDeleted('tickets', channelId);
      delete state.tickets[channelId];
      tickets += 1;
    }
  }

  if (drafts || tickets) saveStore();
  return { drafts, tickets };
}

function purchaseDraftKey(guildId, userId) {
  return guildId + ':' + userId;
}

export function getPurchaseDraft(guildId, userId) {
  return state.purchaseDrafts[purchaseDraftKey(guildId, userId)] ?? null;
}

export function savePurchaseDraft(guildId, userId, draft) {
  const key = purchaseDraftKey(guildId, userId);
  state.purchaseDrafts[key] = { ...draft, guildId, userId, updatedAt: new Date().toISOString() };
  clearDeleted('purchaseDrafts', key);
  saveStore();
  return state.purchaseDrafts[purchaseDraftKey(guildId, userId)];
}

export function deletePurchaseDraft(guildId, userId) {
  const key = purchaseDraftKey(guildId, userId);
  const existed = Boolean(state.purchaseDrafts[key]);
  if (existed) markDeleted('purchaseDrafts', key);
  delete state.purchaseDrafts[key];
  if (existed) saveStore();
  return existed;
}
