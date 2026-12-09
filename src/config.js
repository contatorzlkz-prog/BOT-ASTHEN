export const CONFIG = {
  brand: {
    color: '#753389'
  },
  support: {
    colors: {
      compras: '#753389',
      servidor: '#753389',
      bugs: '#753389',
      denuncias: '#753389',
      outros: '#753389',
      bug: '#753389',
      hack: '#753389',
      duvida: '#753389',
      geral: '#753389'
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
    closeDelaySeconds: 1
  }
};

export function hexToInt(hex, fallback = 0x753389) {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : fallback;
}
