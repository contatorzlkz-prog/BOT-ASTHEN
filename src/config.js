export const CONFIG = {
  brand: {
    color: '#10090C'
  },
  support: {
    colors: {
      compras: '#10090C',
      servidor: '#10090C',
      bugs: '#10090C',
      denuncias: '#10090C',
      outros: '#10090C',
      bug: '#10090C',
      hack: '#10090C',
      duvida: '#10090C',
      geral: '#10090C'
    },
    descriptions: {
      compras: 'Use este atendimento para dúvidas sobre compras, kits e pagamentos. Informe o produto ou pedido que deseja consultar. Não envie comprovantes em canais públicos.',
      servidor: 'Precisa de ajuda para entrar ou jogar no servidor? Explique o problema, informe seu nick e diga em qual situação aconteceu. A equipe vai orientar você.',
      bugs: 'Encontrou um erro no servidor? Descreva o que aconteceu, onde aconteceu e o que você esperava. Capturas de tela ajudam a equipe a investigar.',
      denuncias: 'Use este canal para relatar comportamento inadequado ou suspeitas de trapaça. Informe o nick envolvido, o horário e, se possível, envie provas.',
      outros: 'Use este atendimento para sugestões e assuntos que não se encaixam nas outras opções. Explique o que precisa e aguarde a equipe.',
      bug: 'Descreva o problema com contexto e, se possível, inclua uma captura de tela.',
      hack: 'Informe o jogador, o contexto e o que observou. Envie provas quando possível.',
      duvida: 'Conte qual é sua dúvida e explique o que está tentando fazer.',
      geral: 'Explique o motivo do contato e o tipo de ajuda que precisa.'
    }
  },
  shop: {
    maxKits: 25,
    panelDescription: 'Abra o catálogo para consultar os kits disponíveis. Os detalhes, preços e estoque são carregados no momento da consulta.',
    catalogPrompt: 'Escolha um kit para consultar os detalhes. A compra só começa depois que você confirmar a prévia.',
    previewPrompt: 'Confira o kit selecionado. Sua identificação Minecraft cadastrada será usada automaticamente.',
    reviewDescription: 'Confira o kit, o preço e o jogador identificado. Confirme para abrir o ticket privado de pagamento.'
  },
  tickets: {
    closeDelaySeconds: 3
  }
};

export function hexToInt(hex, fallback = 0x10090C) {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : fallback;
}
