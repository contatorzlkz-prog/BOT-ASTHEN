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
      compras: 'Dúvida sobre um kit ou pagamento? Informe o nome do produto ou o número do pedido. Envie comprovantes somente neste canal privado.',
      servidor: 'Informe seu nick e descreva o problema ao entrar ou jogar. Diga também quando começou.',
      bugs: 'Descreva o erro, onde aconteceu e o que você esperava que ocorresse. Uma captura de tela pode ajudar.',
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
    panelDescription: 'Kits disponíveis no servidor. Selecione um produto para consultar o valor e iniciar seu pedido.',
    catalogPrompt: 'Selecione um kit para ver os detalhes e abrir seu pedido.',
    previewPrompt: 'Confira o kit e o nick Minecraft antes de continuar.',
    reviewDescription: 'Confira o valor e o nick Minecraft. Ao abrir o ticket, você recebe as instruções para pagar via Pix.'
  },
  tickets: {
    closeDelaySeconds: 3
  }
};

export function hexToInt(hex, fallback = 0x753389) {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : fallback;
}
