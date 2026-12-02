import { randomUUID } from 'node:crypto';
import { scheduleSupabaseSync, initializeSupabaseSync } from './supabase.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.ASTHEN_DATA_DIR?.trim() || path.resolve(currentDir, '../data'));
const dataFile = path.join(dataDir, 'state.json');
const PLAYER_SCOPE_MIGRATION_VERSION = 'guild-scope-v1';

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
    supportPanelChannelId: null,
    supportPanelMessageId: null,
    supportPanelVersion: null,
    supportCategoryId: null,
    shopPanelChannelId: null,
    shopPanelMessageId: null,
    shopPanelVersion: null,
    shopCategoryId: null,
    logsChannelId: null,
    buyersChannelId: null,
    staffRoleId: null,
    registrationChannelId: null,
    registrationPanelMessageId: null,
    registrationPanelVersion: null,
    memberRoleId: null,
    registrationBypassRoleIds: [],
    kits: []
  };
}

function ensureGuildConfig(guildId) {
  if (!state.guilds[guildId]) state.guilds[guildId] = defaultGuildConfig();
  const config = state.guilds[guildId];
  const defaults = defaultGuildConfig();

  for (const [key, value] of Object.entries(defaults)) {
    if (!(key in config)) config[key] = value;
  }

  if (!Array.isArray(config.kits)) config.kits = [];
  if (!Array.isArray(config.registrationBypassRoleIds)) config.registrationBypassRoleIds = [];
  config.registrationBypassRoleIds = [...new Set(config.registrationBypassRoleIds.map(String).filter(Boolean))];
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
    storeVisible: kit.storeVisible !== false,
    storeConfigured: typeof kit.storeConfigured === 'boolean'
      ? kit.storeConfigured
      : Boolean(String(kit.description || '').trim()
        || String(kit.imageUrl || '').trim()
        || (String(kit.displayName || '').trim()
          && kit.displayName !== makeKitDisplayName(kit.name))),
    enabled: kit.enabled !== false
  }));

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

/**
 * Migrate only records whose legacy key explicitly encodes both the guild and
 * Discord IDs. An ID-only key has no reliable server provenance and is kept
 * untouched for manual review.
 */
export function migrateLegacyPlayerRegistrations() {
  const candidates = [];
  let unscopedPreserved = 0;

  for (const [key, record] of Object.entries(state.players || {})) {
    if (!record || typeof record !== 'object' || Array.isArray(record)
        || String(record.guild_id || '').trim()) continue;

    const match = String(key).match(/^(\d{17,20}):(\d{17,20})$/);
    const recordDiscordId = String(record.discord_id || '');
    if (match && recordDiscordId === match[2]) {
      candidates.push({ key, record, guildId: match[1] });
    } else {
      unscopedPreserved += 1;
    }
  }

  if (!candidates.length) {
    return { migrated: 0, unscopedPreserved, backupPath: null };
  }

  const backupStamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = dataFile + '.pre-registration-' + PLAYER_SCOPE_MIGRATION_VERSION + '-' + backupStamp + '-' + randomUUID().slice(0, 8) + '.bak';
  try {
    if (!fs.existsSync(backupPath)) {
      if (fs.existsSync(dataFile)) {
        fs.copyFileSync(dataFile, backupPath, fs.constants.COPYFILE_EXCL);
      } else {
        fs.writeFileSync(backupPath, JSON.stringify(state, null, 2) + '\n', {
          encoding: 'utf8',
          flag: 'wx',
          mode: 0o600
        });
      }
      secureLocalPath(backupPath, 0o600);
    }
  } catch (error) {
    throw new Error('Migração de registros interrompida: não foi possível criar o backup local. ' + error.message);
  }

  const originals = candidates.map(({ key, record }) => [key, record]);
  try {
    for (const { key, record, guildId } of candidates) {
      state.players[key] = { ...record, guild_id: guildId };
    }
    saveStore();
  } catch (error) {
    for (const [key, record] of originals) state.players[key] = record;
    throw error;
  }

  return { migrated: candidates.length, unscopedPreserved, backupPath };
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
  } catch (error) {
    try { fs.rmSync(temporaryFile, { force: true }); } catch {}
    throw new Error('Falha ao salvar data/state.json: ' + error.message);
  }
}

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
    afterRemoteRestore: () => {
      const migration = migrateLegacyPlayerRegistrations();
      reportLegacyRegistrationMigration(migration);
      return migration;
    }
  });

  // Without Supabase, the local state is still eligible for the same narrowly
  // scoped, backed-up migration. When remote bootstrap is unavailable, wait for
  // its retry callback so local and remote snapshots are considered together.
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
  // Without a guild ID, only a single genuinely unscoped record is safe.
  // If any scoped record also exists, the legacy record is ambiguous.
  if (records.length !== 1 || String(records[0][1]?.guild_id || '').trim()) return null;
  return { ...records[0][1] };
}

export function findPlayerRegistrationByNick(minecraftNick, guildId = null) {
  const normalized = String(minecraftNick || '').trim().toLocaleLowerCase('en-US');
  if (!normalized) return null;
  const matches = Object.values(state.players).filter(item =>
    String(item?.minecraft_nick || '').trim().toLocaleLowerCase('en-US') === normalized
    && (guildId
      ? String(item?.guild_id || '') === String(guildId)
      : !String(item?.guild_id || '').trim())
  );

  // A guild-scoped lookup never adopts an unscoped record. Without a guild,
  // only a unique unscoped legacy record may be returned.
  return matches.length === 1 ? { ...matches[0] } : null;
}

export function savePlayerRegistration(discordId, minecraftNick, guildId = null) {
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
  const conflict = Object.values(state.players).find(item =>
    String(item?.discord_id || '') !== id
    && (guild
      ? String(item?.guild_id || '') === guild
      : !String(item?.guild_id || '').trim())
    && String(item?.minecraft_nick || '').trim().toLocaleLowerCase('en-US') === normalized
  );
  if (conflict) throw new Error('Este nick Minecraft já está vinculado a outra conta Discord neste servidor.');
  const previous = getPlayerRegistration(id, guild);
  const now = new Date().toISOString();
  const record = {
    discord_id: id, minecraft_nick: nick,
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

export function clearPlayerRegistrationsForGuild(guildId, memberIds = []) {
  const targetGuildId = String(guildId || '').trim();
  if (!/^\d{17,20}$/.test(targetGuildId)) {
    throw new Error('ID do servidor inválido para limpar os registros Minecraft.');
  }
  // Records without guild_id are ambiguous. The member cache alone does not
  // prove which server originally owned that registration, so preserve them.
  const idsToRemove = Object.entries(state.players)
    .filter(([, record]) => String(record?.guild_id || '') === targetGuildId)
    .map(([key]) => key);
  for (const key of idsToRemove) {
    markDeleted('players', key);
    delete state.players[key];
  }
  if (idsToRemove.length) saveStore();
  return idsToRemove.length;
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
  return config.kits.filter(kit =>
    kit.pluginManaged === true && kit.storeVisible !== false
  );
}

export function updateGuildConfig(guildId, changes) {
  const config = ensureGuildConfig(guildId);
  Object.assign(config, changes, { updatedAt: new Date().toISOString() });
  saveStore();
  return config;
}

/**
 * Reconcile the plugin's complete list without deleting historical products.
 * Missing products remain in the store as unavailable. Plugin 1.2.0 is authoritative for price and sale status.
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

export function syncPluginKits(guildId, pluginKits) {
  const config = ensureGuildConfig(guildId);
  const incoming = Array.isArray(pluginKits)
    ? pluginKits.filter(item => item && typeof item.name === 'string'
      && /^[A-Za-z0-9_-]{1,32}$/.test(item.name))
    : null;
  if (!incoming) return { changed: false, kits: config.kits };
  const firstSyncThisGuild = !pluginSyncedGuildsThisSession.has(guildId);
  pluginSyncedGuildsThisSession.add(guildId);
  const incomingByName = new Map();
  for (const item of incoming) incomingByName.set(normalizeKitName(item.name), item);

  const existingByName = new Map(config.kits.map(kit => [normalizeKitName(kit.name), kit]));
  const syncedKits = [];

  for (const item of incoming) {
    const key = normalizeKitName(item.name);
    const old = existingByName.get(key);
    const pluginEnabled = item.enabled === true;
    const manuallyUnavailable = false;
    const hasSaleContract = Object.prototype.hasOwnProperty.call(item, 'for_sale')
      || Object.prototype.hasOwnProperty.call(item, 'price_cents');

    // Plugin 1.2.0 is authoritative: null price_cents / for_sale=false must clear
    // an old Discord-entered price instead of silently keeping a stale sale.
    const incomingCents = Number.isSafeInteger(item.price_cents) && item.price_cents > 0
      && item.price_cents <= 99999999
      ? item.price_cents
      : null;
    const priceCents = hasSaleContract
      ? incomingCents
      : Object.prototype.hasOwnProperty.call(item, 'price')
        ? legacyPriceToCents(item.price)
        : (Number.isSafeInteger(old?.priceCents) ? old.priceCents : legacyPriceToCents(old?.price));
    const pluginForSale = hasSaleContract
      ? item.for_sale === true && pluginEnabled && priceCents !== null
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
      itemCount: Number.isFinite(Number(item.items)) ? Number(item.items) : (old?.itemCount || 0),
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
  if (beforeJson === afterJson) return { changed: firstSyncThisGuild, kits: config.kits };

  config.kits = next;
  config.updatedAt = new Date().toISOString();
  saveStore();
  return { changed: true, kits: config.kits };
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
