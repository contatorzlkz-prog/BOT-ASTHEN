import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBuyerAnnouncement, makeCatalogMenu, makeCatalogPaginationRow, makeDeliveryEmbed, makeKitAdminMenu, makeKitAdminPaginationRow, makeKitEditFieldMenu, makeKitPreviewEmbed, makeOrderEmbed, makeOrderLogEmbed, makePurchaseReviewEmbed, makeMinecraftNickInfoPanel, makeShopPanel, makeSupportPanel, makeSupportTicketEmbed } from '../src/ui.js';
import { CONFIG } from '../src/config.js';

function makeKits(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: 'kit-' + String(index + 1).padStart(3, '0'),
    name: 'Kit_' + String(index + 1),
    displayName: 'Kit ' + String(index + 1),
    enabled: true,
    pluginEnabled: true,
    pluginForSale: true,
    forSale: true,
    price: 'R$ 1,00',
    priceCents: 100,
    weeklyRemaining: 10,
    weeklyLimit: 10
  }));
}

test('catálogo de 200 kits é dividido em páginas de no máximo 25 opções', () => {
  const kits = makeKits(200);
  const allValues = [];

  for (let page = 0; page < 8; page += 1) {
    const row = makeCatalogMenu(kits, page).toJSON();
    const menu = row.components[0];
    assert.equal(menu.options.length, 25);
    assert.equal(menu.custom_id, 'shop:select:' + page);
    allValues.push(...menu.options.map(option => option.value));
  }

  assert.equal(new Set(allValues).size, 200);
  assert.equal(allValues.length, 200);
});

test('catálogo menor que 25 itens continua em uma única página', () => {
  const row = makeCatalogMenu(makeKits(7), 0).toJSON();
  assert.equal(row.components[0].options.length, 7);
  assert.equal(row.components[0].custom_id, 'shop:select:0');
});

test('paginação desabilita anterior na primeira e próxima na última página', () => {
  const first = makeCatalogPaginationRow(0, 8).toJSON().components;
  assert.equal(first[0].disabled, true);
  assert.equal(first[1].disabled, true);
  assert.equal(first[2].disabled, false);

  const last = makeCatalogPaginationRow(7, 8).toJSON().components;
  assert.equal(last[0].disabled, false);
  assert.equal(last[2].disabled, true);
});



test('menu mostra o total e as unidades disponíveis antes de selecionar o kit', () => {
  const kit = { ...makeKits(1)[0], weeklyRemaining: 3, weeklyLimit: 10 };
  const option = makeCatalogMenu([kit]).toJSON().components[0].options[0];
  assert.equal(option.description, 'R$ 1,00 · 3/10 disponíveis');
});

test('kit esgotado não aparece no catálogo público', () => {
  const kit = { ...makeKits(1)[0], weeklyRemaining: 0, weeklyLimit: 10 };
  const menu = makeCatalogMenu([kit]).toJSON().components[0];
  assert.equal(menu.disabled, true);
  assert.equal(menu.options.length, 1);
  assert.equal(menu.options[0].label, 'Nenhum kit disponível');
  assert.doesNotMatch(menu.options[0].description, /esgotado|indisponível|removido/i);
});

test('kits pausados, removidos e sem preço são omitidos do catálogo público', () => {
  const available = makeKits(1)[0];
  const unavailable = [
    { ...makeKits(1)[0], id: 'paused', name: 'Kit_Pausado', pluginForSale: false, forSale: false },
    { ...makeKits(1)[0], id: 'removed', name: 'Kit_Removido', missingFromPlugin: true },
    { ...makeKits(1)[0], id: 'unpriced', name: 'Kit_Sem_Preco', priceCents: null, pluginForSale: false, forSale: false }
  ];
  const menu = makeCatalogMenu([available, ...unavailable]).toJSON().components[0];
  assert.deepEqual(menu.options.map(option => option.value), [available.id]);
});

test('painel público mostra o seletor direto de kits', () => {
  const panel = makeShopPanel({}, makeKits(3));
  assert.equal(panel.embeds[0].toJSON().title, 'Loja de Kits');
  assert.equal(panel.components.length, 1);
  const menu = panel.components[0].toJSON().components[0];
  assert.equal(menu.custom_id, 'shop:select:0');
  assert.equal(menu.type, 3);
  assert.equal(menu.options.length, 3);
});

test('painel da loja exibe kits no menu sem etapas de catálogo', () => {
  const kits = makeKits(2);
  const panel = makeShopPanel({}, kits);
  const menu = panel.components[0].toJSON().components[0];
  assert.equal(menu.custom_id, 'shop:select:0');
  assert.deepEqual(menu.options.map(option => option.value), kits.map(kit => kit.id));
});

test('painel público e catálogo limitam seletor Discord a 25 opções por página', () => {
  const kits = makeKits(30);
  const panel = makeShopPanel({}, kits);
  const firstPage = makeCatalogMenu(kits, 0).toJSON();
  assert.equal(panel.components[0].toJSON().components[0].custom_id, 'shop:select:0');
  assert.equal(firstPage.components[0].options.length, 25);
  assert.equal(panel.components.length, 2);
  assert.equal(makeCatalogPaginationRow(0, 2).toJSON().components[2].disabled, false);
});

test('ticket text converts a literal backslash-n into a real line break', () => {
  const previous = CONFIG.support.descriptions.outros;
  try {
    CONFIG.support.descriptions.outros = 'Primeira linha\\nSegunda linha';
    const description = makeSupportTicketEmbed('outros', { id: '123456789012345678' }).toJSON().description;
    assert.match(description, /Primeira linha\nSegunda linha/);
    assert.equal(description.includes('\\n'), false);
  } finally {
    CONFIG.support.descriptions.outros = previous;
  }
});

test('menus administrativos também exibem todos os 200 kits em páginas de 25', () => {
  const kits = makeKits(200);
  const allValues = [];

  for (let page = 0; page < 8; page += 1) {
    const row = makeKitAdminMenu(kits, page).toJSON();
    const menu = row.components[0];
    assert.equal(menu.options.length, 25);
    assert.equal(menu.custom_id, 'kit:edit-select');
    allValues.push(...menu.options.map(option => option.value));
  }

  assert.equal(allValues.length, 200);
  assert.equal(new Set(allValues).size, 200);
});

test('menu de edição permite retirar um kit da loja e recolocá-lo depois', () => {
  const visibleOptions = makeKitEditFieldMenu(makeKits(1)[0]).toJSON().components[0].options;
  const remove = visibleOptions.find(option => option.value === 'removeFromStore');
  assert.ok(remove);
  assert.equal(remove.label, 'Excluir da loja');
  assert.match(remove.description, /não apaga no Minecraft/i);

  const hiddenOptions = makeKitEditFieldMenu({ ...makeKits(1)[0], storeVisible: false }).toJSON().components[0].options;
  const restore = hiddenOptions.find(option => option.value === 'restoreFromStore');
  assert.ok(restore);
  assert.equal(restore.label, 'Recolocar na loja');
});

test('paginação administrativa mantém ação vinculada e desabilita limites', () => {
  const first = makeKitAdminPaginationRow(0, 2).toJSON().components;
  assert.equal(first[0].custom_id, 'kit:admin-page:edit:-1');
  assert.equal(first[0].disabled, true);
  assert.equal(first[2].custom_id, 'kit:admin-page:edit:1');
  assert.equal(first[2].disabled, false);
});

test('catálogo vazio não inventa produto e bloqueia seleção até sincronizar o plugin', () => {
  const row = makeCatalogMenu([]).toJSON();
  const menu = row.components[0];

  assert.equal(menu.disabled, true);
  assert.equal(menu.options.length, 1);
  assert.equal(menu.options[0].label, 'Nenhum kit disponível');
  assert.equal(menu.options[0].value, 'catalog-empty');
  assert.match(menu.options[0].description, /loja está sendo atualizada/i);
});


test('mochila permanente mostra Permanente no lugar de unidades semanais em toda a loja', () => {
  const backpack = {
    ...makeKits(1)[0],
    name: 'Mochila Permanente',
    displayName: 'Mochila Permanente',
    weeklyRemaining: 0,
    weeklyLimit: 10
  };

  const option = makeCatalogMenu([backpack]).toJSON().components[0].options[0];
  assert.equal(option.description, 'R$ 1,00 · Permanente');
  assert.doesNotMatch(option.label, /^Esgotado/);

  const detailFields = makeKitPreviewEmbed(backpack).toJSON().fields;
  assert.ok(detailFields.some(field => field.name === 'Unidades' && field.value === 'Permanente'));
  assert.equal(detailFields.some(field => field.name === 'Itens no kit'), false);

  const reviewFields = makePurchaseReviewEmbed({
    kit: { ...backpack, itemCount: 12 },
    minecraftNick: 'Player_MC'
  }).toJSON().fields;
  assert.ok(reviewFields.some(field => field.name === 'Unidades' && field.value === 'Permanente'));
  assert.equal(reviewFields.some(field => field.name === 'Itens'), false);
});

test('quantidade ausente é omitida sem mensagem técnica na prévia e no checkout', () => {
  const kit = {
    ...makeKits(1)[0],
    itemCount: undefined
  };
  const preview = makeKitPreviewEmbed(kit).toJSON();
  const checkout = makePurchaseReviewEmbed({
    kit,
    minecraftNick: 'Player_MC'
  }).toJSON();

  assert.equal(preview.fields.some(field => field.name === 'Itens no kit'), false);
  assert.equal(checkout.fields.some(field => field.name === 'Itens'), false);
  assert.doesNotMatch(JSON.stringify(preview), /Quantidade não informada/i);
  assert.doesNotMatch(JSON.stringify(checkout), /Quantidade não informada/i);
});


test('embeds usam cores semânticas sem perder a identidade ASTHEN', () => {
  const kit = {
    id: 'kit-purple', name: 'Kit_Purple', displayName: 'Kit Purple',
    description: 'Descrição', price: 'R$ 10,00', priceCents: 1000,
    enabled: true, pluginEnabled: true, pluginForSale: true, forSale: true,
    weeklyRemaining: 5, weeklyLimit: 10
  };
  const user = { id: '123456789012345678', username: 'Player' };
  const ticket = {
    userId: user.id, kitName: 'Kit Purple',
    kitDisplayName: 'Kit Purple', kitPrice: 'R$ 10,00',
    minecraftNick: 'Player_MC', channelId: '234567890123456789'
  };
  const colors = {
    brand: Number.parseInt(CONFIG.brand.color.slice(1), 16),
    neutral: Number.parseInt(CONFIG.colors.neutral.slice(1), 16),
    info: Number.parseInt(CONFIG.colors.info.slice(1), 16),
    success: Number.parseInt(CONFIG.colors.success.slice(1), 16),
    pending: Number.parseInt(CONFIG.colors.pending.slice(1), 16),
    danger: Number.parseInt(CONFIG.colors.danger.slice(1), 16)
  };
  const registration = makeMinecraftNickInfoPanel().embeds[0].toJSON();
  const shop = makeShopPanel().embeds[0].toJSON();
  const support = makeSupportTicketEmbed('outros', user).toJSON();
  const checkout = makePurchaseReviewEmbed({ kit, minecraftNick: 'Player_MC' }).toJSON();
  const payment = makeOrderEmbed({ userId: user.id, kit, minecraftNick: 'Player_MC', platform: 'bedrock' }).toJSON();
  const announcement = makeBuyerAnnouncement(ticket).toJSON();
  const delivered = makeDeliveryEmbed({ status: 'KIT_DELIVERED', message: 'Entregue', player: 'Player_MC', kit: 'Kit Purple' }).toJSON();
  const pending = makeDeliveryEmbed({ status: 'KIT_PENDING', message: 'Pendente', player: 'Player_MC', kit: 'Kit Purple' }).toJSON();
  const failed = makeDeliveryEmbed({ status: 'FAILED', message: 'Falhou', player: 'Player_MC', kit: 'Kit Purple' }).toJSON();

  assert.equal(registration.color, colors.brand);
  assert.equal(shop.color, colors.brand);
  assert.equal(support.color, colors.neutral);
  assert.equal(checkout.color, colors.info);
  assert.equal(payment.color, colors.pending);
  assert.equal(announcement.color, colors.neutral);
  assert.equal(delivered.color, colors.success);
  assert.equal(pending.color, colors.pending);
  assert.equal(failed.color, colors.danger);
  assert.ok(new Set([registration.color, support.color, checkout.color, payment.color, delivered.color, failed.color]).size >= 5);
  for (const color of Object.values(CONFIG.support.colors)) assert.equal(color.toLowerCase(), CONFIG.colors.neutral);
  assert.equal(CONFIG.brand.color, '#E3AD24');
});

test('prévia da loja não exibe a descrição comercial e mantém foto e quantidade de itens', () => {
  const kit = {
    ...makeKits(1)[0],
    description: 'Texto antigo que não deve aparecer para o cliente.',
    itemCount: 14,
    imageUrl: 'https://cdn.example.test/kit.png'
  };
  const preview = makeKitPreviewEmbed(kit).toJSON();
  assert.equal(preview.description, undefined);
  assert.equal(preview.image.url, 'https://cdn.example.test/kit.png');
  assert.ok(preview.fields.some(field => field.name === 'Itens no kit' && field.value.includes('14 itens')));
  assert.ok(preview.fields.some(field => field.name === 'Preço'));
  assert.ok(preview.fields.some(field => field.name === 'Venda'));
});

test('mensagem da loja explica o conteúdo, limites e regras sem texto genérico', () => {
  const embed = makeShopPanel().embeds[0].toJSON();
  assert.equal(embed.title, 'Loja de Kits');
  assert.match(embed.description, /Escolha um kit para consultar seu conteúdo, valor e disponibilidade/);
  assert.match(embed.description, /limite de 10 unidades por semana/);
  assert.match(embed.description, /uma única vez por jogador/);
});
