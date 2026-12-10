import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  createCoupon,
  deactivateCoupon,
  deleteCoupon,
  finalizeCouponUse,
  listCouponUses,
  previewCoupon,
  releaseCouponUse,
  reserveCouponUse,
  resolveCouponExpiry,
  listCoupons
} from '../src/store.js';
import { mergeSnapshots } from '../src/supabase.js';

function guildId() {
  return 'coupon-test-' + randomUUID();
}

test('cupom percentual calcula desconto e normaliza o código', () => {
  const guild = guildId();
  createCoupon(guild, {
    code: ' asthen10 ',
    type: 'percent',
    value: 10,
    createdBy: 'admin'
  });

  const preview = previewCoupon(guild, 'ASTHEN10', 'player-1', 1999);
  assert.equal(preview.ok, true);
  assert.equal(preview.code, 'ASTHEN10');
  assert.equal(preview.discountCents, 200);
  assert.equal(preview.finalPriceCents, 1799);
  assert.equal(preview.discountLabel, '10%');
});

test('cupom de valor fixo não reduz o preço abaixo de zero', () => {
  const guild = guildId();
  createCoupon(guild, {
    code: 'FIXO50',
    type: 'fixed',
    value: 5000
  });

  const preview = previewCoupon(guild, 'FIXO50', 'player-1', 3200);
  assert.equal(preview.ok, true);
  assert.equal(preview.discountCents, 3200);
  assert.equal(preview.finalPriceCents, 0);
});

test('cupom respeita validade, estado ativo e limite de utilizações', () => {
  const guild = guildId();
  const expired = new Date(Date.now() + 60_000).toISOString();
  createCoupon(guild, {
    code: 'VALID10',
    type: 'percent',
    value: 10,
    expiresAt: expired,
    maxUses: 1
  });

  const first = reserveCouponUse(guild, 'VALID10', 'player-1', 10000);
  assert.equal(first.ok, true);
  assert.equal(previewCoupon(guild, 'VALID10', 'player-2', 10000).ok, false);
  assert.equal(previewCoupon(guild, 'VALID10', 'player-1', 10000).ok, false);

  assert.equal(releaseCouponUse(guild, 'VALID10', first.reservationId, 'Ticket não criado'), true);
  const second = reserveCouponUse(guild, 'VALID10', 'player-2', 10000);
  assert.equal(second.ok, true);
  assert.equal(finalizeCouponUse(guild, 'VALID10', second.reservationId, 'ticket-123'), true);
  assert.equal(finalizeCouponUse(guild, 'VALID10', second.reservationId, 'ticket-123'), true);
  assert.equal(listCouponUses(guild, 'VALID10').length, 1);
  assert.equal(previewCoupon(guild, 'VALID10', 'player-3', 10000).ok, false);
});

test('validade exige data ISO 8601 com fuso horário explícito', () => {
  const guild = guildId();
  assert.throws(() => createCoupon(guild, {
    code: 'SEM-FUSO',
    type: 'percent',
    value: 10,
    expiresAt: '2027-01-01T12:00:00'
  }), /ISO 8601 com fuso/);

  assert.doesNotThrow(() => createCoupon(guild, {
    code: 'COM-FUSO',
    type: 'percent',
    value: 10,
    expiresAt: '2027-12-31T23:59:00-03:00'
  }));
});

test('cupom expirado não pode ser aplicado e pode ser desativado sem apagar usos', () => {
  const guild = guildId();
  createCoupon(guild, { code: 'OLD10', type: 'percent', value: 10 });
  const reserved = reserveCouponUse(guild, 'OLD10', 'player-1', 5000);
  assert.equal(reserved.ok, true);
  assert.equal(finalizeCouponUse(guild, 'OLD10', reserved.reservationId, 'ticket-456'), true);

  const deactivated = deactivateCoupon(guild, 'old10', 'admin');
  assert.equal(deactivated.active, false);
  assert.equal(listCouponUses(guild, 'OLD10').length, 1);
  assert.equal(previewCoupon(guild, 'OLD10', 'player-2', 5000).ok, false);
});


test('validade usa duração a partir do horário de criação, sem exigir fuso ou data manual', () => {
  const createdAt = Date.parse('2026-12-10T18:00:00.000Z');
  assert.equal(
    resolveCouponExpiry('7d', createdAt),
    new Date(createdAt + 7 * 24 * 60 * 60 * 1000).toISOString()
  );
  assert.equal(
    resolveCouponExpiry('2 semanas', createdAt),
    new Date(createdAt + 14 * 24 * 60 * 60 * 1000).toISOString()
  );
  assert.equal(resolveCouponExpiry('sem prazo', createdAt), null);
  assert.throws(() => resolveCouponExpiry('amanhã', createdAt), /Use uma duração/);
});

test('excluir cupom impede novos usos e mantém o histórico anterior', () => {
  const guild = guildId();
  createCoupon(guild, { code: 'EXCLUIR10', type: 'percent', value: 10 });
  const reserved = reserveCouponUse(guild, 'EXCLUIR10', 'player-1', 5000);
  assert.equal(reserved.ok, true);
  assert.equal(finalizeCouponUse(guild, 'EXCLUIR10', reserved.reservationId, 'ticket-789'), true);

  const deleted = deleteCoupon(guild, 'excluir10', 'admin');
  assert.equal(deleted.deletedBy, 'admin');
  assert.ok(deleted.deletedAt);
  assert.equal(listCoupons(guild).length, 0);
  assert.equal(listCoupons(guild, { includeDeleted: true }).length, 1);
  assert.equal(listCouponUses(guild, 'EXCLUIR10').length, 1);
  assert.equal(previewCoupon(guild, 'EXCLUIR10', 'player-2', 5000).ok, false);
});

test('snapshot do Supabase mescla o histórico de usos por identificador único', () => {
  const coupon = {
    id: 'coupon-id',
    guildId: 'guild-123',
    code: 'MERGE10',
    type: 'percent',
    value: 10,
    active: true,
    updatedAt: new Date().toISOString()
  };
  const localUse = {
    id: 'use-1',
    eventId: 'use-1',
    status: 'redeemed',
    userId: 'player-1',
    redeemedAt: '2026-12-10T10:00:00.000Z'
  };
  const remoteUse = {
    id: 'use-2',
    eventId: 'use-2',
    status: 'redeemed',
    userId: 'player-2',
    redeemedAt: '2026-12-10T10:01:00.000Z'
  };

  const merged = mergeSnapshots(
    { coupons: { 'guild-123:MERGE10': { ...coupon, uses: [localUse] } } },
    { coupons: { 'guild-123:MERGE10': { ...coupon, uses: [remoteUse] } } }
  );
  assert.deepEqual(
    merged.coupons['guild-123:MERGE10'].uses.map(use => use.id).sort(),
    ['use-1', 'use-2']
  );
});
