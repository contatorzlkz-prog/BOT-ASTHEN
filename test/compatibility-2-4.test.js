import test from 'node:test';
import assert from 'node:assert/strict';
import { commandDefinitions } from '../src/commands.js';
import {
  makeBuyerAnnouncement,
  makeCatalogMenu,
  makeOrderControls,
  makeOrderStaffControls,
  makePixCopyControls,
  makeMinecraftNickInfoPanel,
  makeOrderEmbed,
  makeShopPanel,
  makeSupportPanel
} from '../src/ui.js';

function command(name) {
  return commandDefinitions.map(item => item.toJSON()).find(item => item.name === name);
}

test('mensagem de #registro informa que o nick é opcional e não tem botões', () => {
  const panel = makeMinecraftNickInfoPanel();
  const description = panel.embeds[0].toJSON().description;

  assert.match(panel.embeds[0].toJSON().title, /nick minecraft/i);
  assert.match(description, /opcional/i);
  assert.match(description, /pedido de pagamento/i);
  assert.deepEqual(panel.components, []);
});

test('support selector uses Minecraft server departments', () => {
  const panel = makeSupportPanel();
  const menu = panel.components[0].components[0].toJSON();

  assert.equal(menu.custom_id, 'support:select');
  assert.deepEqual(
    menu.options.map(option => option.value),
    ['compras', 'servidor', 'bugs', 'denuncias', 'outros']
  );
  assert.ok(!JSON.stringify(menu.options).toLowerCase().includes('licen'));
  assert.ok(!JSON.stringify(menu.options).toLowerCase().includes('ativação'));

  const description = panel.embeds[0].toJSON().description;
  assert.ok(description.includes('\n\n'));
  assert.equal(description.includes('\\n'), false);
});

test('slash commands use direct names and retain administrator permissions', () => {
  const names = commandDefinitions.map(item => item.toJSON().name);
  assert.deepEqual(names, ['kit', 'cupom', 'videos', 'backup', 'minecraft']);
  assert.deepEqual(command('kit').options.map(option => option.name), ['configurar']);

  for (const name of ['kit', 'cupom', 'videos', 'backup', 'minecraft']) {
    assert.equal(command(name).default_member_permissions, '8');
  }

  const videos = command('videos');
  assert.deepEqual(videos.options.map(option => option.name), ['publicar']);
  assert.deepEqual(videos.options[0].options.map(option => option.name), ['link', 'frame']);

  const backup = command('backup');
  assert.deepEqual(backup.options.map(option => option.name), ['status', 'criar']);

  const minecraft = command('minecraft');
  assert.deepEqual(minecraft.options.map(option => option.name), ['status']);
});

test('painel público de kits é fixo e direciona ao catálogo privado', () => {
  for (const panel of [makeShopPanel(), makeShopPanel()]) {
    const button = panel.components[0].components[0].toJSON();
    assert.equal(button.custom_id, 'shop:catalog');
    assert.equal(button.label, 'Explorar kits');
    assert.equal(button.type, 2);
  }
});

test('shop catalog lists only purchasable kits and hides unavailable ones', () => {
  const row = makeCatalogMenu([
    { id: '1', name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 5,00', priceCents: 500, enabled: true, pluginEnabled: true, pluginForSale: true, forSale: true },
    { id: '2', name: 'Kit_Dima', displayName: 'Kit Dima', price: '', priceCents: null, enabled: true, pluginEnabled: true, pluginForSale: false, forSale: false },
    { id: '3', name: 'Kit_Elytra', displayName: 'Kit Elytra', price: 'R$ 9,00', priceCents: 900, enabled: false, pluginEnabled: false, pluginForSale: false, forSale: false }
  ]);
  const menu = row.components[0].toJSON();

  assert.deepEqual(menu.options.map(option => option.label), ['Kit Ferro']);
  assert.deepEqual(menu.options.map(option => option.value), ['1']);
  assert.ok(menu.options.every(option => !option.label.includes('_')));
});

test('purchase message contains Pix QR details and does not expose order id or kit contents', () => {
  const embed = makeOrderEmbed({
    userId: '123456789012345678',
    kit: {
      name: 'Kit_Ferro',
      displayName: 'Kit Ferro',
      price: 'R$ 5,00',
      description: 'Espada, armadura e 64 blocos secretos',
      imageUrl: ''
    },
    minecraftNick: '+PlayerTeste'
  }).toJSON();

  const fields = Object.fromEntries(embed.fields.map(field => [field.name, field.value]));
  assert.equal(fields.Total, 'R$ 5,00');
  assert.equal(fields['Nick Minecraft'], '+PlayerTeste');
  assert.ok(embed.description.includes('comprovante'));
  assert.ok(JSON.stringify(embed).includes('attachment://pix-keybytes.png'));
  assert.ok(!JSON.stringify(embed).includes('keybytes.a@gmail.com'));
  assert.ok(!JSON.stringify(embed).includes('request_id'));
  assert.ok(!JSON.stringify(embed.fields).includes('Espada, armadura'));
});

test('buyer announcement shows Discord buyer and Minecraft nick without price', () => {
  const embed = makeBuyerAnnouncement({
    userId: '123456789012345678',
    kitName: 'Kit_Ferro',
    kitDisplayName: 'Kit Ferro',
    kitPrice: 'R$ 5,00',
    minecraftNick: '+PlayerTeste'
  }).toJSON();

  const serialized = JSON.stringify(embed);
  assert.equal(serialized.includes('<@123456789012345678>'), true);
  assert.equal(serialized.includes('R$ 5,00'), false);
  assert.equal(serialized.includes('+PlayerTeste'), true);
  assert.ok(serialized.includes('Kit Ferro'));
});

test('buyer Pix control and staff order decisions are separated', () => {
  const id = '234567890123456789';
  const pix = makePixCopyControls().toJSON().components;
  const staff = makeOrderControls(id).toJSON().components;
  const staffIds = staff.map(component => component.custom_id);

  assert.deepEqual(pix.map(component => component.custom_id), ['pix:copy']);
  assert.ok(staffIds.includes('order:approve:' + id));
  assert.ok(staffIds.includes('order:reject:' + id));
  assert.ok(!staffIds.includes('pix:copy'));
  assert.ok(!staffIds.includes('ticket:close'));
  const panelRows = makeOrderStaffControls(id, 'pending');
  assert.deepEqual(panelRows.flatMap(row => row.toJSON().components.map(component => component.custom_id)), staffIds);
});


test('catalog hides sold out kits and keeps kits with stock', () => {
  const row = makeCatalogMenu([
    { id: 'kit-stock', name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 9,90', priceCents: 990, enabled: true, pluginEnabled: true, pluginForSale: true, forSale: true, weeklyRemaining: 0, weeklyLimit: 10 },
    { id: 'kit-left', name: 'Kit_Dima', displayName: 'Kit Dima', price: 'R$ 19,90', priceCents: 1990, enabled: true, pluginEnabled: true, pluginForSale: true, forSale: true, weeklyRemaining: 4, weeklyLimit: 10 }
  ]);
  const menu = row.components[0].toJSON();
  assert.deepEqual(menu.options.map(option => option.value), ['kit-left']);
  assert.equal(menu.options[0].label, 'Kit Dima');
  assert.ok(menu.options[0].description.includes('4/10'));
});
