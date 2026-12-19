export const CONFIG = {
  brand: {
    color: '#E3AD24'
  },
  colors: {
    neutral: '#34302A',
    info: '#D5A11E',
    success: '#388467',
    pending: '#E3AD24',
    danger: '#B45660'
  },
  support: {
    colors: {
      compras: '#626979',
      servidor: '#626979',
      bugs: '#626979',
      denuncias: '#626979',
      outros: '#626979',
      bug: '#626979',
      hack: '#626979',
      duvida: '#626979',
      geral: '#626979'
    },
    descriptions: {
      compras: 'Precisa de ajuda com um kit ou pagamento? Diga qual produto ou pedido e conte o que aconteceu. Comprovantes devem ser enviados somente neste ticket privado.',
      servidor: 'Conte seu nick, o que acontece ao entrar ou jogar e quando o problema começou.',
      bugs: 'Diga onde o erro aparece e o que você esperava que acontecesse. Se puder, anexe uma captura.',
      denuncias: 'Informe o nick envolvido, o que aconteceu e quando. Anexe provas, se tiver.',
      outros: 'Conte o que você precisa. A equipe encaminhará o assunto.',
      bug: 'Descreva o erro e diga em que situação ele acontece.',
      hack: 'Informe o nick, o que você observou e quando aconteceu. Anexe provas, se tiver.',
      duvida: 'Escreva sua dúvida e o que você está tentando fazer.',
      geral: 'Explique o assunto para que a equipe possa encaminhar seu atendimento.'
    }
  },
  shop: {
    maxKits: 25,
    panelDescription: 'Confira os kits disponíveis no Coin MC, compare conteúdo, preço e estoque e escolha o que combina com seu jogo. A compra só é aberta depois que você revisar o pedido e confirmar seu nick Bedrock.',
    catalogPrompt: 'Selecione um kit para ver os itens, o preço e a disponibilidade. Você só confirma a compra depois de revisar os detalhes.',
    previewPrompt: 'Revise o conteúdo, o valor e o estoque. Ao finalizar, informe seu nick Bedrock atual para identificar a entrega.',
    reviewDescription: 'Confira os dados antes de continuar. Ao finalizar, você informará seu nick Bedrock novamente. Depois, um ticket privado será aberto com os dados do pedido e as instruções de pagamento.'
  },
  tickets: {
    closeDelaySeconds: 3
  }
};

export function hexToInt(hex, fallback = 0xE3AD24) {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : fallback;
}
