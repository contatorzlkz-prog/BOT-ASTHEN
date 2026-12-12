export const CONFIG = {
  brand: {
    color: '#753389'
  },
  colors: {
    neutral: '#626979',
    info: '#596B83',
    success: '#388467',
    pending: '#B58A45',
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
    panelDescription: 'Kits do servidor, com preço e disponibilidade atualizados. Abra um produto para conferir os detalhes e iniciar seu pedido.',
    catalogPrompt: 'Escolha um kit para ver o que vem nele, o preço e as opções do pedido.',
    previewPrompt: 'Confira o kit e o nick Minecraft antes de continuar.',
    reviewDescription: 'Confira o kit e o valor. Ao finalizar, pediremos seu nick Minecraft se ainda não estiver salvo e abriremos seu ticket privado com as instruções de pagamento.'
  },
  tickets: {
    closeDelaySeconds: 3
  }
};

export function hexToInt(hex, fallback = 0x753389) {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : fallback;
}
