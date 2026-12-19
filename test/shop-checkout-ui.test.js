import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makePurchaseReviewControls,
  makePurchaseReviewEmbed,
  makeShopPanel,
  makeOrderControls,
  makeOrderEmbed,
  makeCloseRow
} from '../src/ui.js';

test('checkout pede nick Bedrock novamente ao finalizar cada compra', () => {
  const controls = makePurchaseReviewControls({ revision: 'rev12345' }).toJSON().components;
  assert.equal(controls.find(button => button.custom_id === 'shop:confirm:rev12345')?.label, 'Comprar');
  assert.equal(controls.length, 2);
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
  assert.match(embed.description, /informe seu nick Bedrock/i);
});

test('loja mantém catálogo direto e não oferece opções Java', () => {
  const panel = makeShopPanel({}, [{ id: 'kit-test', name: 'Kit Teste', displayName: 'Kit Teste', price: 'R$ 10,00', priceCents: 1000, enabled: true, pluginEnabled: true, storeVisible: true, forSale: true, pluginForSale: true }]);
  const container = panel.components[0].toJSON();
  const actionRow = container.components.find(component => component.type === 1);
  const menu = actionRow.components[0];
  assert.equal(menu.custom_id, 'shop:select:0');
  const visibleText = container.components.filter(component => component.type === 10).map(component => component.content).join(' ');
  assert.match(visibleText, /LOJA DE KITS/);
  const source = requireSource();
  assert.doesNotMatch(source, /shop:platform-select|shop:platform:/);
});

test('pagamento mostra e-mail Pix no texto e mantém QR sem botão de consulta', () => {
  const embed = makeOrderEmbed({
    userId: '123456789012345678',
    kit: { name: 'Kit_Ferro', displayName: 'Kit Ferro', price: 'R$ 12,90', priceCents: 1290 },
    minecraftNick: 'JogadorBedrock'
  }).toJSON();
  assert.match(embed.description, /test-pix-key@example\.invalid/);
  assert.match(embed.image.url, /api\.qrserver\.com/);
  const source = requireSource();
  assert.doesNotMatch(source, /pix:copy|makePixCopyControls/);
});

test('pedido administrativo conserva aprovar e recusar; ticket tem apenas finalizar', () => {
  assert.deepEqual(makeOrderControls().toJSON().components.map(button => button.label), ['Aprovar', 'Recusar']);
  assert.equal(makeCloseRow().toJSON().components[0].label, 'Fechar ticket');
});
