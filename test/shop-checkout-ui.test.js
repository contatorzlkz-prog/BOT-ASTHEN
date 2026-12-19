import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makePurchaseReviewControls,
  makePurchaseReviewEmbed,
  makeShopPanel,
  makeOrderControls,
  makeFreeOrderControls,
  makeOrderEmbed,
  makeCloseRow
} from '../src/ui.js';

test('checkout pede nick Bedrock novamente ao finalizar cada compra', () => {
  const controls = makePurchaseReviewControls({ revision: 'rev12345' }).toJSON().components;
  assert.equal(controls.find(button => button.custom_id === 'shop:confirm:rev12345')?.label, 'Finalizar compra');
  assert.equal(controls.length, 4);
  const source = requireSource();
  assert.match(source, /if \(!options\.nickSubmitted\) return interaction\.showModal\(makeMinecraftNickModal/);
});

function requireSource() {
  return readFileSync(new URL('../src/interactions.js', import.meta.url), 'utf8');
}
import { readFileSync } from 'node:fs';

test('resumo da compra não oferece seleção Java/Bedrock e informa Bedrock', () => {
  const embed = makePurchaseReviewEmbed({
    minecraftNick: null,
    kit: {
      id: 'kit-ferro', name: 'Kit_Ferro', displayName: 'Kit Ferro',
      price: 'R$ 12,90', description: 'Equipamento inicial.',
      itemCount: 14, weeklyRemaining: 7, weeklyLimit: 10
    }
  }).toJSON();
  const fields = Object.fromEntries(embed.fields.map(field => [field.name, field.value]));
  assert.equal(fields['Edição'], 'Minecraft Bedrock');
  assert.equal(fields['Nick Bedrock'], undefined);
  assert.match(embed.description, /nick Bedrock será solicitado/i);
});

test('loja mantém catálogo direto e não oferece opções Java', () => {
  const panel = makeShopPanel();
  const menu = panel.components[0].components[0].toJSON();
  assert.equal(menu.custom_id, 'shop:select:0');
  assert.equal(panel.embeds[0].data.title, 'Loja de Kits');
  const source = requireSource();
  assert.doesNotMatch(source, /shop:platform-select|shop:platform:/);
});

test('pagamento mostra e-mail Pix no texto e mantém QR sem botão de consulta', () => {
  const embed = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 12,90', priceCents: 1290 },
    minecraftNick: 'JogadorBedrock'
  }).toJSON();
  assert.match(embed.description, /keybytes\.a@gmail\.com/);
  assert.equal(embed.image.url, 'attachment://pix-keybytes.png');
  const source = requireSource();
  assert.doesNotMatch(source, /pix:copy|makePixCopyControls/);
});

test('pedido gratuito não exibe QR Pix e mantém confirmação administrativa', () => {
  const embed = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 0,00', priceCents: 0 },
    minecraftNick: 'JogadorBedrock',
    coupon: { code: 'GRATIS', originalPriceCents: 1290, discountCents: 1290, finalPriceCents: 0 }
  }).toJSON();
  assert.match(embed.description, /Não faça Pix/);
  assert.equal(embed.image, undefined);
  assert.ok(makeFreeOrderControls().toJSON().components.some(button => button.label === 'Confirmar pedido gratuito'));
});

test('pedido administrativo conserva aprovar e recusar; ticket tem apenas finalizar', () => {
  assert.deepEqual(makeOrderControls().toJSON().components.map(button => button.label), ['Aprovar pagamento', 'Recusar pedido']);
  assert.equal(makeCloseRow().toJSON().components[0].label, 'Finalizar ticket');
});
