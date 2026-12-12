import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makePurchaseReviewControls,
  makePurchaseReviewEmbed,
  makeShopPanel,
  makePlatformControls,
  makePurchaseConfirmControls,
  makeOrderControls,
  makeFreeOrderControls,
  makePixCopyControls,
  makeOrderEmbed,
  makeCloseRow
} from '../src/ui.js';

test('checkout da loja tem uma única ação de confirmação', () => {
  const row = makePurchaseReviewControls({ revision: 'rev12345' });
  const buttons = row.toJSON().components;

  assert.equal(buttons.length, 4);
  assert.equal(buttons.filter(button => button.custom_id.startsWith('shop:confirm:')).length, 1);
  assert.equal(buttons[0].label, 'Finalizar compra');
  assert.equal(buttons[1].label, 'Trocar kit');
  assert.equal(buttons[2].label, 'Cancelar');
  assert.equal(buttons[3].label, 'Adicionar cupom');
});

test('catálogo e escolha do kit não exibem exigência de nick antes de finalizar', () => {
  const embed = makePurchaseReviewEmbed({
    minecraftNick: null,
    kit: {
      id: 'kit-ferro',
      name: 'Kit_Ferro',
      displayName: 'Kit Ferro',
      price: 'R$ 12,90',
      description: 'Kit para começar no servidor.',
      itemCount: 4,
      weeklyRemaining: 8,
      weeklyLimit: 10
    }
  }).toJSON();

  assert.equal(embed.fields.some(field => field.name === 'Nick Minecraft'), false);
  const labels = makePurchaseReviewControls({ revision: 'rev12345' }).toJSON().components.map(button => button.label);
  assert.ok(labels.includes('Finalizar compra'));
  assert.ok(!labels.some(label => /registrar|cadastro|nick/i.test(label)));
});

test('resumo da compra mostra descrição, preço, nick e quantidade de itens', () => {
  const embed = makePurchaseReviewEmbed({
    minecraftNick: '+JogadorBedrock',
    kit: {
      id: 'kit-ferro',
      name: 'Kit_Ferro',
      displayName: 'Kit Ferro',
      price: 'R$ 12,90',
      description: 'Equipamento inicial para começar no servidor.',
      itemCount: 14,
      weeklyRemaining: 7,
      weeklyLimit: 10
    }
  }).toJSON();

  assert.equal(embed.title, 'Resumo do pedido');
  assert.match(embed.description, /Equipamento inicial/);
  assert.match(embed.description, /instruções de pagamento/);
  const fields = Object.fromEntries(embed.fields.map(field => [field.name, field.value]));
  assert.equal(fields.Kit, 'Kit Ferro');
  assert.equal(fields.Valor, 'R$ 12,90');
  assert.equal(fields['Nick Minecraft'], '+JogadorBedrock');
  assert.equal(fields.Itens, '14 itens');
  assert.match(fields['Estoque semanal'], /7\/10 disponíveis/);
});

test('loja oferece kit direto e checkout usa um seletor compacto de plataforma', () => {
  const shopPanel = makeShopPanel();
  const shopMenu = shopPanel.components[0].components[0].toJSON();
  assert.equal(shopMenu.custom_id, 'shop:select:0');
  assert.equal(shopMenu.type, 3);
  assert.equal(shopPanel.embeds[0].data.title, 'Loja de Kits');
  assert.match(shopPanel.embeds[0].data.description, /A reserva do kit acontece somente após a aprovação do pagamento/);

  const platformRows = makePlatformControls({ revision: 'rev12345' }).map(row => row.toJSON());
  assert.deepEqual(platformRows[0].components[0].options.map(option => option.value), ['bedrock', 'java']);
  assert.deepEqual(platformRows[1].components.map(button => button.custom_id), ['shop:continue:rev12345', 'shop:cancel:rev12345']);
  const bannerPanel = makeShopPanel({ shopBannerImageUrl: 'https://cdn.example.test/asthen-shop.png' });
  assert.equal(bannerPanel.embeds[0].data.image.url, 'https://cdn.example.test/asthen-shop.png');

  const orderButtons = makeOrderControls().toJSON().components;
  assert.deepEqual(orderButtons.map(button => button.label), ['Aprovar pagamento', 'Recusar pedido']);
  assert.equal(makePixCopyControls().toJSON().components[0].label, 'Ver chave Pix');
  assert.equal(makeOrderControls('234567890123456789').toJSON().components[0].custom_id, 'order:approve:234567890123456789');
  assert.equal(makeCloseRow().toJSON().components[0].label, 'Fechar ticket');
});


test('pedido com cupom de 100% não mostra QR Code nem botão Pix', () => {
  const embed = makeOrderEmbed({
    userId: '123456789012345678',
    kit: {
      name: 'Kit_Ferro',
      displayName: 'Kit Ferro',
      price: 'R$ 0,00',
      priceCents: 0
    },
    minecraftNick: '+JogadorBedrock',
    coupon: {
      code: 'GRATIS',
      originalPriceCents: 1290,
      discountCents: 1290,
      finalPriceCents: 0
    }
  }).toJSON();

  assert.match(embed.description, /Não faça Pix/);
  assert.equal(embed.image, undefined);
  const labels = makeFreeOrderControls().toJSON().components.map(button => button.label);
  assert.ok(!labels.includes('Ver chave Pix'));
  assert.ok(labels.includes('Confirmar pedido gratuito'));
});

test('selecionar plataforma não confirma a compra sem ação explícita', () => {
  const controls = makePurchaseConfirmControls({ revision: 'review123' }).toJSON().components;
  assert.deepEqual(controls.map(button => button.label), ['Confirmar pedido', 'Cancelar']);
  const platform = makePlatformControls({ revision: 'platform1' })[0].toJSON().components[0];
  assert.equal(platform.options.every(option => option.description == null), true);
});
