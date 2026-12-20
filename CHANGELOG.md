> **Nota sobre o histórico:** este arquivo registra o comportamento de versões passadas. Comandos, cargos, permissões e fluxos mencionados em entradas antigas podem ter sido removidos. Para a operação atual, consulte [docs/GUIA.md](docs/GUIA.md), [docs/REGISTRO-MINECRAFT.md](docs/REGISTRO-MINECRAFT.md) e [docs/PLUGIN-INTEGRATION.md](docs/PLUGIN-INTEGRATION.md). A versão atual do pacote é 0.1.0.

# Changelog

## 0.1.0 — 20/12/2026 · COIN BOT

- Consolida a identidade COIN BOT e corrige a publicação e recuperação do painel fixo da Loja COIN MC no canal `1583868396041408632`.
- Reconhece também o painel de manutenção quando não há kits disponíveis, evitando perder a referência da mensagem.


## 2.25.43 — 19/12/2026 · Correção do canal da loja

- Corrige o ID fixo usado diretamente na inicialização da Loja COIN MC; agora usa `1583868396041408632`.
- A rotina de inicialização consulta o canal salvo/configurado, sem manter o ID antigo hardcoded.


## 2.25.43 — 19/12/2026 · Canal da loja

- Atualiza o canal fixo da Loja COIN MC para `1583868396041408632`.
- Migra a configuração salva para o novo canal na inicialização, sem depender de reinstalação.


## 2.25.41 — 19/12/2026 · Estoque e validação de compra

- A seleção de kits considera o saldo semanal retornado pelo Supabase.
- A compra consulta novamente o estoque antes de iniciar o pedido e bloqueia kits esgotados.
- Corrige a leitura de emojis personalizados e valores em reais na interface da loja.
- Atualiza os metadados e artefatos da distribuição para COIN BOT.


## 2.25.40 — 12/12/2026 · Checkout e histórico confiável

- A seleção Java/Bedrock apenas salva a escolha; o ticket só começa após **Continuar**.
- Mantém a identificação Minecraft e sincroniza o apelido Discord com `+Nick` no Bedrock e `Nick` no Java, normalizando prefixos repetidos.
- Transcrições curtas ou vazias não são publicadas; tickets sem conteúdo suficiente permanecem abertos para consulta.
- Preserva no HTML os registros de pagamento e decisões administrativas e diferencia jogador, equipe e bot.
- Adiciona testes de regressão para plataforma, prefixos e retenção de transcrições.


## 2.25.39 — 12/12/2026 · Loja e confirmação segura de pedidos

- A loja explica o conteúdo, preço e disponibilidade dos kits com regras de estoque objetivas.
- Escolher Java ou Bedrock agora prepara o resumo; um botão de confirmação explícita evita abrir ticket por seleção acidental.
- A plataforma fica salva com o nick e o apelido do Discord acompanha o formato: `+Nick` no Bedrock e `Nick` no Java.
- Tickets de suporte com menos de duas mensagens humanas e sem anexos fecham sem criar transcrição; pedidos de loja e conversas com anexos continuam arquivados.


## 2.25.38 — 11/12/2026 · Compra direta pela loja

- A loja pública agora mostra o seletor de kits diretamente no lugar do botão de abrir catálogo.
- A escolha do kit segue para Java/Bedrock no seletor; o bot pede o nick ao concluir a seleção somente se ainda não houver um nick salvo.
- O painel existente é atualizado com os kits compráveis e o estoque conhecido; painéis antigos são substituídos durante a inicialização.


## 2.25.37 — 11/12/2026 · Loja só com kits compráveis

- Remove do catálogo kits removidos, pausados, desativados, sem preço ou sem estoque semanal.
- Mantém esses registros somente na configuração administrativa para correção e sincronização.
- Bloqueia também seleções antigas quando o kit deixa de estar à venda.
- Acrescenta testes para garantir que kits indisponíveis não sejam anunciados como opções da loja.

## 2.25.36 — 11/12/2026 · Compatibilidade do catálogo e compras

- Mantém visíveis no catálogo kits sincronizados por versões anteriores do bot.
- Corrige e testa rótulos de loja, anúncio e nick para compras Bedrock/Java.
- Ajusta o painel público da loja para o novo título, imagem configurável e botão de catálogo.

## 2.25.35 — 11/12/2026 · Catálogo da loja e atualização confiável

- Migra kits sincronizados por versões anteriores para o catálogo, inclusive quando falta o marcador interno `pluginManaged`.
- Corrige a normalização do nick Bedrock usado na compra e mantém Java sem prefixo duplicado.
- Permite configurar a imagem de destaque da loja no `/kit configurar`.
- Atualiza a ASTHEN Central para incluir este runtime corrigido e substituir instalações locais quebradas por uma versão mais nova.

## 2.25.32 — 11/12/2026 · Persistência do catálogo Minecraft

- Repete a sincronização do catálogo quando algum servidor Discord falha ao receber o snapshot do plugin.
- Aguarda a confirmação do snapshot `asthen_bot_state` no Supabase após o catálogo ser processado localmente.
- Registra separadamente catálogo salvo localmente e falha/confirmacão do snapshot remoto.
- Publica no estado compartilhado horário e rota da última autenticação recusada da Bridge, sem expor o segredo.
- Amplia `/minecraft status` para distinguir ausência de contato de segredo incorreto e mostrar a última confirmação do Supabase.

## 2.25.31 — 11/12/2026 · Resumo operacional de tickets

- Publica no heartbeat os tickets abertos, pedidos pendentes e tickets iniciados no dia para a ASTHEN Central.
- Normaliza o estado e o tipo dos tickets ao gerar o resumo, para que a Central consiga listar atendimentos e pedidos do host remoto.
- Amplia a lista recente enviada ao painel sem alterar o fluxo de compra, estoque, entrega ou permissões.
- Atualiza versão, manifesto e pacote do bot.

## 2.25.30 — 11/12/2026 · Nick solicitado ao abrir pagamento

- Mantém o catálogo livre: o jogador pode abrir, consultar e escolher kits sem informar nick.
- Solicita o nick Minecraft somente ao clicar em **Finalizar compra** para criar o ticket de pagamento.
- Salva o nick no perfil do jogador e reutiliza a identificação nos pedidos seguintes.
- Sincroniza o apelido do Discord após salvar o nick.
- Deixa `#registro` com uma mensagem curta explicando que informar o nick é opcional para entrar e jogar.
- Remove o comando `/registrar`, o comando `+desregistrados` e todo o fluxo antigo de confirmação/cargos.
- Remove a automação que concedia ou removia o cargo Membro; o bot não gerencia cargos de jogadores.
- Atualiza testes, versão e documentação.


## 2.25.29 — 11/12/2026 · Registro Minecraft opcional

- Libera o acesso ao servidor pelo botão **Entrar sem registrar**, sem criar vínculo de nick.
- Mantém o cadastro permanente disponível pelo botão **Registrar Minecraft** e pelo comando público `/registrar`.
- Remove a exigência de registro para abrir a loja; o nick é solicitado somente no pedido e não é salvo como cadastro permanente.
- Permite editar o nick no resumo da compra antes de finalizar.
- Mantém o acesso do jogador aos próprios tickets independentemente do registro.
- Desativa a remoção de cargos e o envio de DMs para jogadores sem registro; `+desregistrados` passa a ser somente informativo.
- Atualiza testes e documentação para o fluxo opcional.



## 2.25.28 — 10/12/2026 · Central nativa e sincronização verificável

- Migra a interface da ASTHEN Central para Slint/Rust e bandeja nativa, removendo o WebView do caminho visual.
- Exibe estados separados de processo, conexão Discord, Bridge Minecraft e presença compartilhada; só marca o bot como online após o Discord confirmar Ready.
- Mede CPU/RAM do processo real e separa kits recebidos pelo plugin, gravados no catálogo e disponíveis para venda.
- Prepara o runtime Node e dependências incluídos no instalador antes do primeiro início e ao trocar a pasta, com progresso.
- Verifica atualizações por manifestos públicos e SHA-256, preservando .env, dados, plugins e backups.
- Acrescenta reconciliação com repetição quando a primeira lista de kits chega antes do cache Discord estar pronto.

## 2.25.27 — 10/12/2026 · Sincronização confiável do catálogo

- Preserva a lista completa enviada pelo DiscordKitBridge quando ela chega antes de o Discord terminar de carregar os servidores.
- Aplica a lista pendente assim que o bot fica pronto e mantém a atualização mais recente, inclusive quando o plugin informa uma lista vazia.
- Adiciona testes para sincronização antecipada, cache de servidores ainda vazio e atualizações consecutivas.


## 2.25.26 — 10/12/2026 · Catálogo completo e Central mais leve

- Corrige o catálogo da loja: listas antigas de permissão não escondem kits sincronizados pelo DiscordKitBridge.
- A Central passa a reconhecer o estado real do bot neste computador ou em outra instalação que compartilhe o Supabase.
- Remove a varredura de todos os processos do Windows e os gráficos que eram redesenhados a cada leitura; o painel consulta o estado com menor frequência.
- Simplifica a tela e a bandeja, com controles de início, parada e abertura mais diretos.
- Adiciona a opção de iniciar com o Windows, desativável no próprio app ou no Gerenciador de Tarefas.
- Empacota Node.js e dependências de produção com a Central; as atualizações do bot mostram progresso e preservam .env, dados, plugins e backups.
- Adiciona presença privada no Supabase com expiração automática e RLS para mostrar online/offline entre computadores.


## 2.25.25 — 10/12/2026 · Central redesenhada e leitura automática do .env

- Reorganiza a interface em quatro áreas: Visão geral, Atualizações, Atividade e Configurações.
- Move atualizações do bot e do aplicativo para uma página própria, com versões e ações separadas.
- Detecta Discord, Supabase e Bridge diretamente no .env, sem exigir que os segredos sejam digitados novamente.
- Adiciona abertura direta do .env no Bloco de Notas; tokens e chaves não são exibidos na interface.
- Atualiza o visual para azul-marinho, superfícies translúcidas discretas e gráficos compactos, removendo informações repetidas.
- Ajusta as dimensões da janela para telas menores.

## 2.25.24 — 10/12/2026 · Dados compartilhados entre CMD e Central

- O iniciador manual e a ASTHEN Central usam as mesmas pastas `data/` e `backups/` dentro da pasta extraída do bot.
- Trocar entre CMD e aplicativo não separa estado, fila persistente, plugins ou backups.
- O botão de abrir dados leva à pasta real usada pelo bot.

## 2.25.23 — 10/12/2026 · Central independente e atualização confiável

- Corrige a compilação do aplicativo Windows e remove o registro duplicado do seletor de pasta.
- A ASTHEN Central executa o mesmo INICIAR.bat em segundo plano, sem CMD visível; o uso manual do INICIAR.bat continua abrindo o CMD normalmente.
- O bot continua inicializável pelo CMD sem instalar ou abrir a ASTHEN Central.
- Erros do iniciador encerram corretamente o processo em modo gerenciado, sem esperar uma tecla invisível.
- O encerramento da Central finaliza o túnel e a árvore de processos do bot, evitando processos Node órfãos.
- A verificação de atualizações do bot só é exibida depois que uma pasta local válida estiver vinculada.

## 2.25.22 — 10/12/2026 · Comprador visível

- O anúncio em #compradores identifica o comprador pela menção do Discord.
- O anúncio continua ocultando o nick Minecraft e o preço, e mantém o rodapé simples como Minecraft Bedrock.

## 2.25.21 — 10/12/2026 · Fluxo unificado e ASTHEN Central

- Aprovação e recusa atualizam o painel já existente em #logs; as decisões deixam de criar um segundo registro de pedido.
- Recusar um pedido arquiva a conversa e encerra o canal automaticamente, preservando a transcrição.
- Ao aprovar, o canal permanece aberto. O painel mostra **Fechar ticket**, bloqueado enquanto a entrega não estiver concluída.
- A decisão edita o cartão original do comprador e remove o QR somente depois da aprovação ou recusa; a edição não apaga anexos por padrão nem cria cartões substitutos.
- O painel de registro é atualizado na mensagem existente; cópias antigas identificadas no canal são removidas.
- Padroniza títulos curtos como **Pagamento** e **Nova compra**, remove rodapés redundantes e ajusta a paleta para tons discretos.
- Reduz mensagens de sucesso no console e deixa medições de desempenho detalhadas opt-in.
- Adiciona a base da **ASTHEN Central**, aplicativo Windows em Rust/Tauri: bandeja, controles do bot, monitoramento, logs, configurações locais, plugins e atualizações verificadas por SHA-256.
- A central usa Node.js empacotado, inicia o processo sem janela de CMD e solicita encerramento controlado antes de forçar a parada.

## 2.25.20 — 10/12/2026 · Identificação de painéis e acabamento de mensagens

- A inicialização agora identifica e atualiza painéis de pedidos existentes pelo ID salvo, marcador do pedido ou link do ticket; não publica substitutos automaticamente.
- A criação de painel novo acontece somente ao abrir um pedido novo e procura antes por uma mensagem já criada para evitar duplicação.
- A recuperação do cartão Pix edita apenas a mensagem original encontrada; não cria outro cartão se o original estiver ausente.
- O cartão Pix só é reativado quando havia sido suspenso e o painel interno volta a ser identificado; inicializações normais não reeditam nem reanexam o QR.
- O painel interno recebe um identificador de pedido no rodapé, facilitando sua identificação e auditoria.
- Melhora a paleta dos logs de pedido, a chamada da DM de registro e a clareza dos textos de catálogo/estoque para jogadores.
- Erros de consulta de estoque continuam no console, mas o comprador recebe uma orientação simples sem caminhos internos do Supabase.

## 2.25.19 — 10/12/2026 · Experiência profissional e painéis internos

- Estabelece uma paleta semântica: roxo para identidade, cinza-azulado para informação, verde para conclusão, âmbar para pendências e vermelho para falhas.
- Separa o cartão de pagamento do painel interno: o comprador vê apenas pagamento, Pix e atualizações; aprovação, recusa, reentrega, cancelamento e fechamento ficam em #logs.
- Vincula cada ação administrativa ao ID do pedido, permitindo que a equipe opere o painel de #logs sem depender do canal onde o botão foi exibido.
- Recupera painéis internos de pedidos abertos na inicialização e suspende o pagamento quando não é possível publicar o painel da equipe.
- Converte respostas de entrega para linguagem clara, preservando status e detalhes técnicos apenas no contexto interno.
- Reduz anúncios em #compradores ao nome do kit, sem divulgar nick Minecraft, valor ou menção do cliente.
- Apresenta /minecraft status e /backup em painéis organizados, com indicadores, integridade e diagnóstico separado.

## 2.25.18 — 10/12/2026 · Gestão simplificada de cupons e checkout

- Substitui os subcomandos de cupom por um painel privado com criação em formulário, consulta, histórico e exclusão com confirmação.
- Simplifica o desconto: informe diretamente `10%` ou `R$ 5,00`, sem selecionar tipo e valor em campos separados.
- Troca a validade em data ISO por duração desde a criação (`12h`, `7d`, `2 semanas`) ou sem vencimento; o bot calcula o instante final usando o relógio do host.
- Cupons excluídos deixam de funcionar e saem da lista ativa; os resgates anteriores continuam preservados para auditoria.
- Renomeia os botões do checkout para **Finalizar compra**, **Trocar kit**, **Cancelar** e **Adicionar cupom**, mantendo uma única confirmação de compra.
- Mantém a gestão restrita à permissão efetiva **Administrador** do Discord, incluindo qualquer cargo do servidor que tenha essa permissão ativada.

## 2.25.17 — 10/12/2026 · Catálogo controlado da loja

- Adiciona uma lista de kits permitidos por servidor; quando configurada, a sincronização do plugin importa somente os produtos aprovados.
- Remove do catálogo os kits fora da lista permitida e impede que eles reapareçam em sincronizações futuras.
- Mantém a Mochila como único produto aprovado para a loja Asthen, sem apagar o histórico de tickets ou pedidos antigos.

## 2.25.16 — 10/12/2026 · Sistema de cupons

- Adiciona `/cupom criar`, `/cupom listar`, `/cupom desativar` e `/cupom historico`, restritos à permissão nativa `Administrator`.
- Permite descontos percentuais (1–100%) e valores fixos em reais; o total é limitado a zero e pode ser totalmente coberto por um cupom.
- Adiciona o botão **Aplicar cupom** no checkout, com resumo do valor original, código, desconto e total atualizado; permite remover o código antes de abrir o pedido.
- Valida código, servidor, estado ativo, validade ISO 8601 com fuso explícito, limite total e uso único por jogador.
- Reserva o uso durante a criação do ticket por até 15 minutos; libera a reserva quando o ticket não é criado e finaliza o resgate quando o pedido é aberto.
- Registra o código e o desconto no ticket, nos logs administrativos e no histórico consultável do cupom.
- Sincroniza os cupons e seus resgates no snapshot existente `asthen_bot_state`; não requer tabela ou migração SQL adicional.
- Em pedidos cobertos integralmente, remove QR Code e opção Pix; a equipe recebe o botão **Confirmar pedido gratuito**.

## 2.25.15 — 10/12/2026 · Apresentação da mochila

- Remove a contagem de itens da mochila permanente na prévia e no resumo de compra; ela aparece como concessão permanente, não como kit de itens.
- Omite a informação de quantidade quando o plugin não envia uma contagem válida, em vez de mostrar avisos técnicos ao cliente.

## 2.25.14 — 10/12/2026 · Loja e checkout

- Remove uma etapa de confirmação do cliente: selecionar o kit já abre o resumo final, e um único clique cria o ticket de pagamento.
- Protege a abertura do ticket contra cliques repetidos, evitando a criação concorrente de pedidos.
- Revalida a disponibilidade no Supabase antes de criar o ticket e não usa o estoque semanal antigo salvo no kit.
- Se o preço mudar entre a seleção e a confirmação, atualiza o resumo e pede uma nova conferência antes de abrir o ticket.
- Melhora o resumo do pedido com descrição, valor, nick Minecraft e quantidade de itens; deixa os botões de compra e de administração mais claros.
- Reescreve os textos da loja e dos atendimentos para instruções curtas e naturais.

## 2.25.13 — 09/12/2026 · Transcrições e operação local

- Substitui o arquivo de transcrição em texto corrido por um relatório HTML responsivo, com resumo do ticket, mensagens cronológicas, embeds, anexos e IDs técnicos recolhidos em detalhes.
- Escapa conteúdo fornecido por usuários, valida links HTTP/HTTPS e deixa de expor caminhos locais de arquivos nos relatórios.
- Registra falhas de download de anexos com ticket, nome do arquivo e causa técnica, sem expor URLs privadas do Discord.
- Reutiliza um único arquivo HTML local por ticket em novas tentativas de exportação.
- Mantém a política de integridade: histórico ou anexos incompletos continuam impedindo a exclusão do canal.
- Corrige a busca do cartão Pix antigo para que falhas de permissão ou conexão não sejam tratadas como ausência de mensagem nem gerem cartões duplicados.
- Atualiza a documentação para conexão local sem túnel quando o bot e o servidor Paper estão na mesma máquina; túneis permanecem como alternativa para redes separadas.
- Remove prompts históricos do ZIP distribuído, preservando-os no repositório como arquivo de desenvolvimento.

## 2.25.12 — 09/12/2026 · Registro, loja e estabilidade

- Ignora a sincronização do apelido do proprietário do servidor sem gerar pendência recorrente.
- Preserva os 3 segundos de aviso antes da exclusão e exclui essa espera intencional da medição do trabalho efetivo da interação.
- Mede separadamente consultas ao Discord, exportação de transcrições, operações de estoque no Supabase e comunicação com a Bridge/Minecraft.
- Reutiliza as mesmas mensagens de auditoria e lotes de anexos em novas tentativas de exportação, evitando duplicações no fluxo normal de repetição.
- Identifica explicitamente transcrições incompletas e mantém o canal aberto até uma exportação completa.
- Adiciona testes para falhas HTTP/timeouts do Supabase, repetição de transcrição, permissões e fechamento de tickets.
- Só marca o ticket como fechado depois que o Discord confirma a exclusão do canal; falhas de permissão mantêm o ticket recuperável.
- Verifica a integridade da transcrição, incluindo mensagens truncadas, anexos não arquivados e falhas de envio.
- Mantém o canal aberto quando a transcrição fica incompleta.
- Atualiza a resposta efêmera antes da exclusão do canal, evitando editar a mensagem original depois da remoção e o erro 10008.
- Adiciona testes de regressão para apelido do proprietário, exclusão de tickets, transcrições e botões administrativos.

- Adiciona `+desregistrados` com prévia e confirmação de até 2 minutos; ao executar, envia lembrete por DM e remove somente o cargo `Membro` de quem não tem registro confirmado. Bots e registros antigos ambíguos são preservados.
- Documenta o `Message Content Intent` obrigatório para reconhecer o comando com prefixo e os requisitos de `Administrator`, `Gerenciar cargos` e hierarquia.
- Limpa a prévia do catálogo: oculta a descrição comercial e mantém imagem, preço e disponibilidade, exibindo a quantidade de itens recebida do plugin (não os nomes individuais, que a Bridge ainda não transmite).
- Recupera o cargo `Membro` pelo ID confirmado `1548836149672288260`; valida os cargos personalizados e faz fallback pelos nomes exatos Membro/Membros, sem aceitar um ID antigo que aponte para outro cargo.
- Migra registros antigos somente quando a chave identifica explicitamente servidor e conta Discord; cria backup antes da escrita e preserva registros sem servidor identificável.
- Reprocessa a sincronização de apelidos depois que a hierarquia do cargo do bot muda, mantendo a exceção do proprietário do servidor.
- Reconcilia permissões de tickets antigos ainda existentes no Discord, limitando os overwrites explícitos ao proprietário e ao bot; administradores continuam com acesso pela permissão nativa.
- Adiciona `GET /healthz` público e mínimo, sem autenticação nem dados internos, para validar apenas a disponibilidade HTTP antes de abrir o túnel.
- Atualiza os scripts Windows do Quick Tunnel e restauração; o restaurador detecta e preserva o estado da tarefa automática (habilitada, desabilitada ou ausente).
- Valida a versão em todos os metadados e gera ZIP determinístico com auditoria de conteúdo; a publicação não substitui tags ou releases existentes.

## 2.25.11 — 02/12/2026 · Tema roxo e resposta mais rápida

- Restaura o roxo da identidade visual em todos os embeds (`#753389`).
- Reconhece cliques de loja e catálogo antes das consultas remotas de estoque ao Supabase, evitando expiração da interação do Discord.
- Registra avisos quando uma interação, uma etapa de inicialização ou uma gravação síncrona de `state.json` demora acima dos limites definidos.
- Corrige a versão do package-lock para acompanhar package.json.

## 2.25.10 — 02/12/2026 · Identidade visual do Asthinho

- Padroniza a cor de todos os embeds do bot com o roxo do cargo Asthinho (`#10090C`).
- Unifica painéis, atendimento, catálogo, compras, entregas e logs administrativos.
- Mantém estados e textos dos embeds; altera somente a cor visual.
- Adiciona teste de regressão para impedir cores fora da identidade visual.

## 2.25.9 — 02/12/2026 · Segurança e confiabilidade

- Restringe operações administrativas à permissão nativa `Administrator`; elimina autorização por cargo Staff.
- Isola cadastros por servidor e protege confirmações de registro concorrentes.
- Mantém `#logs` obrigatório; torna anúncios em `#compradores` opcionais sem bloquear aprovações válidas.
- Adiciona verificação HTTP de saúde e reforça os scripts de túnel e restauração do Windows.
- Reforça a CI e o pacote ZIP com auditoria de dependências e exclusão de arquivos privados.
- Atualiza a documentação e amplia os testes automatizados de regressão.

## 2.25.8 — 02/12/2026 · Apelido Minecraft e mochila permanente na loja

- Sincroniza o apelido do Discord com o nick Minecraft após o registro e durante a reconciliação de membros já cadastrados.
- Reaplica o apelido cadastrado caso ele seja alterado manualmente, sem criar um ciclo de atualizações.
- Verifica a permissão Gerenciar apelidos e a hierarquia do bot; falhas ficam explícitas no log e na confirmação do jogador.
- Exibe “Permanente” no lugar das unidades semanais da mochila no catálogo, na prévia e na confirmação da compra.
- Mantém a mochila fora do limite e da reserva semanal do Supabase.
- Atualiza testes, documentação e metadados para 2.25.8.

## 2.25.7 — 02/12/2026 · Comandos sem prefixo administrativo

- Remove `/admin` dos nomes: os comandos agora são `/videos publicar`, `/backup status`, `/backup criar` e `/minecraft status`.
- Mantém as permissões administrativas e os controles internos de acesso; altera apenas os nomes e o roteamento dos comandos.
- Atualiza as instruções do README e do guia operacional.

## 2.25.6 — 02/12/2026 · Integridade do estoque e Supabase

- Aplica no projeto Asthen a migração `20261202030227`, adicionando `released_at` sem apagar reservas existentes.
- Corrige as RPCs de reserva e liberação: repetição idempotente, bloqueio de reutilização de pedido liberado e verificação de inconsistência do contador.
- Usa `SECURITY INVOKER` com `search_path` vazio e restringe a execução das funções ao `service_role`.
- Versiona a migração e amplia os testes de esquema para impedir divergência entre o SQL do repositório e o banco.
- Atualiza os metadados para 2.25.6.

## 2.25.5 — 01/12/2026 · Compatibilidade com DiscordKitBridge 1.6.0

- Corrige a reconciliação de registros Minecraft: a contagem de membros registrados agora é inicializada e retornada corretamente, sem erro no encerramento da rotina.
- Aceita o resultado final `BACKPACK_UNAVAILABLE` enviado pelo DiscordKitBridge 1.6.0, em vez de rejeitá-lo como payload inválido.
- Permite que a equipe inicie uma nova tentativa depois de disponibilizar o AsthenBackpack. O pedido anterior continua finalizado e não é reenviado com o mesmo identificador.
- Inclui testes de regressão para a reconciliação de membros e para a resposta real de falha da Mochila permanente.
- Atualiza a documentação de integração e os metadados para 2.25.5.

## 2.25.4 — 01/12/2026 · Loja real e inicialização silenciosa

- Remove completamente o produto fictício Kit Demonstração, seu fallback e seu caminho de prévia/seleção.
- Quando o plugin ainda não sincronizou produtos, o catálogo fica vazio e o seletor aparece desativado; nenhum produto fictício é criado.
- Reduz os logs de inicialização a uma linha de status; sucessos rotineiros de painéis, comandos, catálogo, Supabase e backup deixam de poluir o console.
- Mantém avisos de falhas reais; tickets privados já excluídos deixam de gerar notificações pendentes e avisos duplicados em reinicializações.

## 2.25.3 — 30/11/2026 · Mochila permanente e recusa de duplicidade

- Trata `ALREADY_OWNED` como resultado final da Bridge: cancela a compra internamente, não repete a concessão e avisa cliente e equipe.
- Registra a necessidade de reembolso Pix manual em `#logs`, sem afirmar que o dinheiro foi estornado automaticamente.
- Isenta a mochila permanente do limite semanal de 10 unidades; kits comuns mantêm o estoque e o fluxo atuais.
- Aceita `SUCCESS` e `PENDING` preservando a semântica interna de concluído e pendente.
- Mantém a concessão da mochila no servidor, sem entrega de item físico pelo bot.
- Simplifica o cartão Pix: valor, nick e QR, sem repetir chave e limite semanal em campos separados.
- Atualiza a mensagem original do pedido conforme aprovação, pendência e entrega, reduzindo mensagens duplicadas no ticket.

## 2.25.2 — 27/11/2026 · Publicação de vídeos mais limpa

- Remove cabeçalho duplicado e repetição da marca na mensagem de vídeo.
- Mantém apenas o rótulo NOVO VÍDEO, o título, o criador e um botão direto para assistir.
- Usa nome de arquivo neutro para o frame anexado.

## 2.25.1 — 27/11/2026 · Correções de segurança e persistência

- O bot não altera permissões de #logs ou #registro na inicialização; o acesso ao registro continua controlado pelo cargo Membro configurado manualmente.
- A reconciliação não remove Membro quando não encontra registro, evitando remoções em massa por snapshot incompleto.
- Registros Minecraft são isolados por servidor Discord, com unicidade do nick por servidor e limpeza correta por guild.
- O Supabase reconcilia os blocos de dados, mantém marcadores de exclusão e pausa gravações até a primeira leitura remota bem-sucedida.
- Tráfego não autenticado não consome a cota do plugin e as mensagens de erro não apontam mais para /configurar.
- O painel #kits é localizado pelo botão estático correto, evitando cópias quando o ID salvo não existe.
- O ZIP de release só é publicado depois que os checks e os testes passam.

## 2.25.0 — 26/11/2026 · Comandos unificados e segurança de registro

- Reduz os comandos principais para /configurar, /kit configurar e /outros com grupos de segurança, TikTok, backup e Minecraft.
- Remove /registro e /conta como comandos independentes; o nick Minecraft é alterado pelo formulário de registro, sem sincronizar o apelido do Discord.
- Consolida cada cadastro em um único embed de log, sem notificações separadas da sincronização.
- /outros seguranca aplicar exige confirmação, verifica a hierarquia, remove Membro de todos que o bot consegue gerenciar e reinicia os vínculos de registro.
- PC, Mobile e Console permanecem cosméticos; canais comuns só liberam acesso por Membro, e os tickets são condicionados ao registro do dono.
- Mantém canais de equipe, logs, comandos administrativos e vídeos com permissões específicas; membros comuns não podem criar tópicos, enquetes, anexos, menções gerais ou executar comandos de aplicativos.
- Atualiza testes, README, guias, painel de registro e metadados para 2.25.0.

---


## 2.24.0 — 26/11/2026 · TikTok, comandos e anti-spam

- Adiciona /tiktok publicar para enviar vídeos do TikTok automaticamente para #vídeos-novos, com verificação de duplicados e opção de anexar um frame manual.
- O card não usa a capa estática original do TikTok; sem frame fornecido, publica um card limpo com link oficial.
- Restringe comandos de aplicativo: cargos comuns não podem usar slash/context commands; Staff e gerência podem usar em #comandos-adm; administradores mantêm bypass.
- Membros comuns podem conversar, reagir e usar figurinhas, mas não criar tópicos, enviar em tópicos, anexar arquivos, criar enquetes, mencionar @everyone ou usar apps externos.
- Aplica slowmode mínimo de 5 segundos em canais comuns e mantém #vídeos-novos em leitura para membros.
- Atualiza os testes, README, guia e metadados para 2.24.0.

---

## 2.23.0 — 26/11/2026 · Configuração automática de permissões

- Adiciona /permissoes analisar e /permissoes configurar, com seleção explícita do cargo Membro e confirmação.
- Fecha categorias e canais para @everyone; somente o canal de registro permanece visível antes do cadastro. Cria automaticamente a categoria de entrada e o canal de registro quando ainda não existem.
- Libera os canais comuns para Membro, separa acessos de Staff e gerência e mantém logs restrito.
- Trata PC, Mobile e Console como cargos cosméticos do Onboarding, sem acesso próprio aos canais.
- Preserva tickets ASTHEN, acessos individuais e canais com sobrescritas próprias de outros cargos.
- Audita privilégios globais e bloqueia aplicação se cargos cosméticos ou Membro tiverem permissões administrativas.
- Atualiza documentação, testes e metadados do pacote para 2.23.0.

---

## 2.22.0 — 26/11/2026 · Registro obrigatório por cargo

- Adiciona /registro reiniciar confirmar:true para remover Membro de todos os membros do servidor e limpar os cadastros antigos, com confirmação explícita e validação de permissões.
- O reset limpa as sobrescritas individuais do canal de registro; os membros voltam a enxergar o formulário e só recuperam os canais privados depois de registrar novamente. Registros legados sem `guild_id` só são apagados para usuários confirmados como membros deste servidor.
- Mantém o bloqueio do canal de registro para Membro e a atribuição automática do cargo após salvar o nick.
- Atualiza README, guias, pacote, lockfile e VERSION.txt para 2.22.0.

---

## 2.21.0 — 25/11/2026 · Registro e identidade Minecraft

- Adiciona registro de jogadores vinculado ao ID do Discord no snapshot Supabase existente.
- Sincroniza nick, apelido e cargo Membro; restringe #registro a quem precisa cadastrar, mantendo exceções para equipe e cargos autorizados.
- A loja consulta o nick automaticamente e deixa a atualização cadastral como ação secundária; preserva compras, kits, preços, estoque, pagamentos e entregas.
- Adiciona /conta e atualização administrativa de nick, logs de registro e reconciliação na entrada/inicialização.
- Mantém backup, transcrições de tickets, limpeza, monitoramento e inicialização automática da versão 2.20.0.

---

## 2.20.0 — 22/11/2026

- Ao fechar tickets, a conversa completa é exportada para o canal privado `#logs`; anexos pequenos são copiados para os logs e mantidos localmente.
- Rascunhos abandonados expiram após 7 dias; tickets fechados só são removidos do estado depois de exportados e após 90 dias.
- Backups automáticos a cada 12 horas, verificação SHA-256, retenção limitada e restauração offline com cópia de segurança prévia.
- `/backup status`, `/backup criar` e `/backup listar` para administração dos backups.
- Monitoramento da API Bridge, último contato autenticado do Plugin-ASTHEN, idade da fila e alertas de queda/recuperação em `#logs`.
- Inicialização automática no logon do Windows e serviço systemd no Linux, com reinício após falhas.
- Bloqueio de instâncias duplicadas do bot e sincronização da versão `VERSION.txt` com o pacote.

---

## 2.18.0 — 18/11/2026

- O menu de #kits mostra o preço e a quantidade disponível em cada opção, antes da seleção do produto.
- Kits sem unidades aparecem como esgotados, exibem 0/N disponíveis e informam a reposição de domingo; a confirmação continua bloqueada pelo estoque atual do Supabase.
- O painel público é atualizado após aprovações e liberações de estoque, na inicialização do bot e automaticamente aos domingos às 00:00 (horário de Brasília).
- Mantida a reposição semanal lógica por data de início da semana; nenhuma limpeza manual ou alteração no SQL é necessária.
- Adicionados testes para o texto de disponibilidade e para o instante exato da reposição semanal.

---

## 2.17.0 — 17/11/2026

- Recuperação de entregas diferencia timeout de transporte (reenvio com o mesmo request_id) de TIMEOUT final confirmado pelo plugin (nova tentativa com identificador novo).
- Tickets de suporte e compra são serializados por servidor, usuário e tipo para impedir canais duplicados em cliques simultâneos.
- Pedidos aprovados podem registrar cancelamento/estorno; a reserva semanal é liberada uma única vez pelo RPC idempotente do Supabase.
- O fluxo bloqueia a liberação enquanto um kit estiver pendente no Minecraft; para kits já entregues exige confirmação explícita de remoção no jogo.
- Diagnóstico da loja diferencia credenciais configuradas de esquema Supabase efetivamente verificado; mensagens apontam para supabase/SETUP.sql.
- Adicionados testes para o bloqueio de tickets e para a chamada idempotente de liberação de estoque.
- Incluído prompt técnico para o Plugin-ASTHEN 1.3.1 corrigir a persistência antes da entrega e remover a Bridge legada duplicada.

---
## 2.16.0 — 16/11/2026

- A loja fixa #kits mostra a seleção de kits diretamente no painel; a lista privada completa continua disponível quando há mais de 25 kits.
- Novas compras são Bedrock por padrão e não exibem seleção de plataforma. Pedidos antigos com payload já enfileirado preservam a plataforma original para evitar conflitos de request_id.
- Aprovar um pagamento não edita a mensagem original do pedido. O ticket recebe a confirmação final somente depois da resposta do plugin.
- Mensagens de sucesso foram simplificadas para uma única linha "Kit entregue"; pendências e falhas continuam identificadas.
- #logs remove sobrescritas antigas e fica restrito a cargos com Administrator e ao bot.
- O BOT-ASTHEN aceita POST /plugin/v1/events, rota usada pelo Plugin-ASTHEN 1.3.0 para KIT_PENDING → KIT_DELIVERED; /plugin/v1/delivery-update permanece compatível.
- Textos de ticket convertem sequências literais \n em quebras de linha reais.
- Catálogo sincronizado atualiza o painel existente sem duplicar a mensagem; fila persistente, DKB_SECRET e estoque semanal são preservados.

---

## 2.15.0 — publicada

- Painel `#kits` permanece clicável mesmo quando só existe o Kit Demonstração; o demo abre uma prévia sem compra, Pix ou entrega.
- Corrigidas as quebras de linha do painel `#atendimento`.
- `/configurar` passa a usar `atendimento` e `kits`; `logs` e `compradores` mantêm seus nomes.
- Na inicialização, o bot reconhece automaticamente `#atendimento`, `#kits`, `#logs` e `#compradores`, inclusive nomes com emoji e separadores.
- Painéis existentes são encontrados e preservados no boot; só são publicados quando não há mensagem válida. Sincronizar kits e editar metadados não altera o painel fixo.
- README reduzido a uma página inicial; instalação, canais, loja, tickets e Supabase reunidos em `docs/GUIA.md`.
- Removidos manuais duplicados e wrappers Linux redundantes; scripts principais permanecem em `linux/`.
- PR #5 integrada ao `main`; CI da PR e do `main` aprovados: verificações de sintaxe e slash commands, 57 testes automatizados, zero falhas.
- Release `v2.15.0` publicada com `ASTHEN-BOT-v2.15.0.zip`.
- Ainda falta validar no Discord real a descoberta dos canais, migração única dos painéis e permissões de `#logs`, além do fluxo de compra/entrega em Paper.

---
## 2.14.0 — 16/11/2026

- Removida a sincronização redundante da tabela `asthen_bot_kits`; os kits ficam no snapshot `asthen_bot_state.payload` e vêm exclusivamente do Plugin-ASTHEN.
- Supabase agora exige somente `asthen_bot_state`, `asthen_bot_weekly_stock`, `asthen_bot_stock_reservations` e `reserve_asthen_weekly_kit_stock(...)`.
- Respostas HTTP 4xx de sincronização não geram tentativas repetidas indefinidamente; os detalhes do erro são mostrados uma vez.
- `/kit criar` e `/kit remover` foram removidos. O plugin cria e sincroniza os kits; Discord oferece apenas `/kit listar` e `/kit editar`.
- A loja mostra um Kit Demonstração não persistido antes da primeira sincronização; o demo não gera compra, Pix, reserva ou entrega.
- Documentação do Supabase e da loja reescrita, variável `SUPABASE_KITS_TABLE` removida do instalador e dados locais/backups protegidos pelo `.gitignore`.
- Removidas as antigas migrações 002–004 da tabela redundante de kits.
- Adicionados testes de demo, catálogo sincronizado e esquema Supabase reduzido.

> Ainda depende de CI e de teste de compra real no Discord/Paper. Não tratar como release até a validação.

---
## 2.13.0 — 16/11/2026

- Código integrado em `main` pela PR #3.
- CI da PR: verificações de sintaxe e slash commands aprovadas; 48 testes automatizados passaram.
- Release publicada com o pacote `ASTHEN-BOT-v2.13.0.zip`.
- O teste manual no Discord real e o ciclo conjunto com Paper/Geyser/Floodgate ainda precisam ser feitos no servidor de teste.

### Integridade dos dados e testes
- Testes do armazenamento usam diretório temporário isolado por execução; npm test não deve gravar no data/state.json da instalação.
- loadStore() distingue arquivo ausente de arquivo corrompido; em corrupção, preserva o original, cria cópia de recuperação e interrompe a inicialização em vez de salvar estado vazio.
- Adicionada injeção do diretório de dados por ASTHEN_DATA_DIR, mantendo data/ como padrão de produção.

### Bridge e entrega
- Jobs de entrega passam a ser persistidos em data/bridge-queue.json antes de serem oferecidos ao plugin.
- A fila recupera jobs leased após reinício usando o mesmo request_id, mantém payload, tentativas, lease e resultado.
- Resultados são gravados antes da confirmação HTTP; respostas duplicadas idênticas são idempotentes e conflitos de payload são recusados.
- Adicionado POST /plugin/v1/delivery-update, autenticado, para atualizar um KIT_PENDING previamente conhecido para KIT_DELIVERED.
- A Bridge reconcilia resultados já persistidos depois de reiniciar, para atualizar o ticket no Discord.
- Long Polling de 25 segundos e polling antigo continuam disponíveis.
- Encerramento da Bridge fecha os sockets HTTP pendentes.

### Tickets e operação
- Retries concorrentes do mesmo ticket são bloqueados.
- Novo request_id só pode ser criado depois de falha terminal confirmada; timeout e estado ambíguo reutilizam o mesmo ID.
- KIT_PENDING e KIT_DELIVERED não oferecem uma nova entrega.
- Falha ao enviar mensagem no Discord não muda o resultado real da entrega Minecraft.
- Pedidos aprovados em estado recuperável são reconciliados ao iniciar o bot.
- Permissões de equipe em tickets privados passam a corresponder à visibilidade real do canal.
- Fechamento e decisões de pagamento geram histórico estruturado no ticket.

### Loja e Supabase
- Catálogo comercial e menus administrativos usam paginação de 25 opções, permitindo acessar até 200 kits.
- Flush do Supabase é serializado e aguarda sincronizações concorrentes; shutdown aguarda o flush por até 20 segundos.
- Adicionados testes para armazenamento isolado, arquivo corrompido, fila persistente, atualização KIT_PENDING, paginação e flush concorrente.

### Compatibilidade e pendências
- Plugin-ASTHEN 1.2.0 continua compatível com polling e POST /plugin/v1/result existentes.
- O endpoint de atualização posterior só será usado quando o Plugin-ASTHEN 1.3.0 implementar a chamada POST /plugin/v1/delivery-update.
- A fila persistente fica em data/bridge-queue.json. Preserve a pasta data/ durante atualização.
- Ainda são necessários testes manuais com Discord real e integração Paper/Geyser/Floodgate. A PR não declara esses testes como concluídos.

---
## 2.11.0 — 15/11/2026

### Loja e estoque semanal
- Cada kit passa a ter um limite de 10 unidades por semana, por servidor Discord.
- O catálogo, a prévia e a revisão mostram o saldo semanal disponível.
- A unidade é reservada somente quando a equipe confirma o pagamento.
- A reserva usa uma função SQL atômica e idempotente no Supabase; duas aprovações simultâneas não ultrapassam o limite e o mesmo ticket não consome duas unidades.
- A semana reinicia automaticamente aos domingos às 00:00 no fuso America/Sao_Paulo; não depende de cron nem do horário de funcionamento do bot.
- A aprovação é bloqueada quando o Supabase ou a migração 005 não estão disponíveis.

### Entrega offline
- As mensagens do bot distinguem jogador offline de inventário cheio.
- O fluxo documentado usa kits.require-online=false para manter a entrega pendente até o jogador entrar.
- Quando o inventário está cheio, o plugin mantém o kit pendente e pede para liberar espaço e usar /dk claim.
- A foto comercial do kit continua aparecendo na prévia e no ticket de pagamento.

### Supabase e distribuição
- Adicionadas as tabelas asthen_bot_weekly_stock e asthen_bot_stock_reservations e a RPC reserve_asthen_weekly_kit_stock.
- Adicionada a migração 005 e atualizado o SETUP.sql.
- O ZIP de distribuição passa a usar o nome ASTHEN-BOT-v2.11.0.zip em uma Release do GitHub.

---

## 2.10.0 — 15/11/2026

### Integração com Plugin-ASTHEN 1.2.0
- O preço passa a ter uma única fonte da verdade: `/dk price <nome> <valor>` no Minecraft.
- O bot lê `price_cents` para mostrar o preço exato e usa `for_sale` para decidir se o kit pode ser comprado.
- Remover o preço no plugin limpa o preço anterior no catálogo; kits sem preço ou desativados ficam indisponíveis.
- `/kit criar` configura nome comercial, descrição e imagem, sem pedir preço.
- `/kit editar` deixa de alterar preço e controla apenas os dados comerciais e o bloqueio manual da loja.
- `/bridge status` mostra o preço recebido e se cada kit está à venda.

### Entrega em Shulker Box
- Mensagens de entrega explicam que o jogador recebe uma Shulker Box com o kit dentro.
- A documentação registra cor, nome, preservação dos slots, espaço de inventário e retirada de kits pendentes com `/dk claim`.
- A compilação do Plugin-ASTHEN 1.2.0 no GitHub Actions foi verificada; a abertura da caixa e a retirada ainda dependem de teste no servidor Paper real.

### Supabase e documentação
- Adicionados `price_cents`, `plugin_for_sale` e `for_sale` à tabela `asthen_bot_kits`.
- Nova migração `004_asthen_bot_plugin_sale_contract.sql` para instalações existentes.
- README, comandos, integração e arquitetura atualizados para o contrato do plugin 1.2.0.

---

## 2.9.0 — 14/11/2026

### Kits e loja
- Novo comando administrativo `/kit criar` para cadastrar na loja kits que já foram criados no Minecraft pelo Plugin-ASTHEN.
- Cadastro comercial em uma janela: nome exibido, preço em reais, descrição e URL HTTPS da imagem.
- `/kit editar` continua permitindo ajustes individuais.
- `/kit listar` mostra o estado no Minecraft e o estado do cadastro comercial.
- A família `/kit` agora exige a permissão **Administrador**.
- A sincronização guarda separadamente o estado do plugin, a configuração comercial e a disponibilidade manual.

### Supabase
- Adicionados os campos `store_configured`, `manually_unavailable` e `missing_from_plugin` à tabela `asthen_bot_kits`.
- Novo script completo `supabase/SETUP.sql` para criar as duas tabelas com uma única execução.
- Nova migração `003_asthen_bot_kit_catalog_status.sql` para projetos que já tinham a tabela de kits.

### GitHub e documentação
- README reorganizado com fluxo de kits, comandos, estrutura do projeto e instalação.
- Documentação de comandos, integração e Supabase alinhada ao comportamento atual.
- Adicionados modelo de pull request e modelo para sugestões de recursos.

---

## 2.8.0 — 14/11/2026

### Loja
- Kits desativados ou removidos do plugin continuam visíveis como indisponíveis.
- Produtos antigos e seus dados comerciais deixam de ser apagados pela sincronização.
- Ação de remover kit passa a marcar o produto como indisponível.
- A sincronização aceita preço opcional do plugin e preserva o preço salvo quando o campo não existe.

### Compras e entrega
- O cliente escolhe Java ou Bedrock depois de informar o nick.
- A plataforma fica salva no pedido, nos logs e nos avisos.
- A aprovação envia a plataforma correta ao plugin.
- Timeout gera uma segunda tentativa automática com o mesmo requestId.
- Falhas conhecidas passam a ter mensagens mais claras para o comprador.
- Pedidos antigos sem plataforma ficam pausados até a equipe escolher Java ou Bedrock.

### Segurança e integração
- Módulo `asthen-bridge.js` copiado do repositório do plugin para o bot.
- API local usa `DKB_HOST` (padrão 127.0.0.1) e `DKB_PORT` (padrão 8787).
- Comando que exibia a chave foi removido; `DKB_SECRET` deve ser copiado localmente entre `.env` e `config.yml`.
- Supabase deixa de excluir linhas antigas de produtos.

---

## 2.7.0 — 14/11/2026

### Catálogo ligado ao Plugin-ASTHEN
- Kits criados no Minecraft são importados automaticamente quando o plugin sincroniza POST /plugin/v1/kits.
- O bot preserva nome técnico do plugin e nome de exibição separado para a loja.
- Novos kits entram sem preço; o administrador configura nome exibido, preço, descrição e imagem com /kit editar.
- /kit remover remove o produto do catálogo sem apagar o arquivo real do kit no Minecraft.
- Quando o plugin informa que um kit foi excluído, o catálogo e a tabela asthen_bot_kits são reconciliados e a entrada antiga é removida.
- Removidos os kits de demonstração da migração antiga.

### Administração e tickets
- Comandos reduzidos a /configurar, /kit listar, /kit editar, /kit remover, /bridge status e /bridge chave.
- Removido /pix: a loja usa a chave Pix fixa keybytes.a@gmail.com e o QR correspondente.
- Menu de suporte reescrito para assuntos do servidor Minecraft.
- Mensagem de pagamento compactada em um único embed, com imagem do kit, QR Pix, chave e botão de cópia.
- Comprovante solicitado como anexo de imagem ou PDF; identificador interno e descrição dos itens não aparecem no ticket.
- Avisos técnicos de falha na entrega enviados de forma privada ao administrador que aprovou o pedido.
- Confirmação, recusa, repetição de entrega e fechamento restritos à equipe autorizada ou administradores.
- Anúncio de compra inclui o valor e exibe o comprador uma única vez.

### Chave e Supabase
- A chave de integração é gerada quando ainda não existe e mantida em DKB_SECRET; atualização normal do bot não gera uma nova chave.
- Removido o comando de regeneração. /bridge chave apenas mostra o valor salvo.
- Adicionada a tabela normalizada asthen_bot_kits em supabase/002_asthen_bot_kits.sql.
- O snapshot local continua em data/state.json; o catálogo também é sincronizado para a tabela de kits do Supabase.

### Instalação e documentação
- Adicionado SUPABASE_KITS_TABLE ao instalador.
- README, guia de comandos, integração e handoff do plugin atualizados para o fluxo de dois computadores.
- Incluída a orientação para preservar .env e data ao atualizar a pasta do bot.

---

## 2.6.1 — 14/11/2026

### Correções e compatibilidade com a 2.4.0
- Restaurado o menu suspenso de departamentos do suporte, com cinco opções: Dúvidas & Compras, Licenças & Suporte, Reportar Bugs, Parcerias & Comercial e Marketing & Serviços.
- Restaurado o comando `/kit preco` para alterar o preço de um produto já cadastrado.
- Painéis de suporte e loja agora são recriados quando a mensagem antiga foi apagada ou deixou de existir, com atualização do ID salvo.
- A sincronização da loja também recria o painel se a mensagem desaparecer.
- Restaurado o botão privado para copiar a chave Pix no ticket.
- Ao fechar um pedido ainda pendente, o bot registra a decisão "fechado sem resultado" no canal de logs antes de excluir o ticket.
- A confirmação de fechamento é publicada uma única vez no canal, sem duplicação de resposta privada.

### URL de integração entre dois computadores
- Adicionado `INICIAR-TUNEL.bat` para criar um Cloudflare Quick Tunnel direcionado à API local na porta 8787.
- README e guias explicam como gerar, copiar e configurar a URL HTTPS temporária no plugin que está em outro computador.
- O executável `cloudflared.exe` local é ignorado pelo Git e não é distribuído no ZIP.

---

# Changelog ASTHEN BOT

## 2.6.0 — 14/11/2026

### Integração com Plugin-ASTHEN
- Adicionada uma API HTTP local ao bot, compatível com o transporte `poll` do Plugin-ASTHEN.
- Criadas as rotas autenticadas `GET /plugin/v1/pull`, `POST /plugin/v1/result` e `POST /plugin/v1/kits`.
- A chave compartilhada `DKB_SECRET` é gerada pelo bot na primeira inicialização e salva no arquivo `.env`.
- Adicionados os comandos administrativos `/bridge status`, `/bridge chave` e `/bridge regenerar`, com respostas privadas.
- Ao aprovar um pagamento, o bot envia nick Java, plataforma `java`, nome exato do kit e `request_id` ao plugin.
- Adicionado retorno de status da entrega e ação para repetir solicitações sem duplicar uma entrega já processada.

### Loja e tickets
- Fluxo atualizado: seleção do kit → prévia com nome, preço, descrição e imagem → trocar/confirmar → formulário do nick Java → abertura do ticket privado.
- O ticket de pagamento mostra o nome do produto e a imagem comercial cadastrada, além do preço, descrição e nick.
- O cadastro `/kit adicionar` aceita um link HTTPS opcional para a imagem.
- Os nomes de kit e nicks Java são validados conforme os formatos aceitos pela bridge.

### Supabase e armazenamento
- Restaurada uma sincronização opcional do snapshot com Supabase, mantendo `data/state.json` como salvamento local primário.
- Adicionado o SQL `supabase/001_asthen_bot_state.sql`.
- A URL base do Supabase é normalizada; a chave nova `sb_secret_...` é enviada no cabeçalho `apikey`.
- Adicionado diagnóstico do estado do Supabase em `/bridge status`.

### Verificação e documentação
- Adicionados testes nativos de Node para autenticação, polling, resposta do plugin e validação de pedidos.
- O GitHub Actions executa verificações de sintaxe, comandos e testes.
- Reescrito o README para o fluxo real e adicionados guias de integração e implementação do plugin.

### Compatibilidade e pendências
- A bridge do bot está implementada, mas a integração ponta a ponta depende de atualizar o Plugin-ASTHEN para aceitar a chave gerada pelo bot em `bridge.secret`. O código atual do plugin ainda gera sua própria chave quando o campo está vazio.
- O teste local deve ser feito em um servidor Paper na mesma máquina Windows. Um mundo single-player vanilla não carrega plugins Paper.
- A etapa de VPS e o teste de entrega dentro do Minecraft ainda precisam ser feitos. Não considerar a integração pronta para produção antes desses testes.
- O plugin atual entrega os itens cadastrados em Shulker Box; não anuncia KeepInventory ao morrer como funcional até esse recurso existir e ser testado.

---

## [2.4.0] - 2026-11-13

### Inicialização e Supabase
- Removido o `.env.example`; o bot cria o `.env` no primeiro início e solicita token, Application ID e credenciais opcionais do Supabase.
- Os módulos de banco só são carregados depois que o `.env` foi preenchido, evitando ler URL/chave vazias antes da configuração.
- A configuração do Supabase aceita a chave secreta nova `sb_secret_...` no cabeçalho `apikey`, sem tentar tratá-la como JWT.
- `data/state.json` é criado e atualizado localmente antes de qualquer sincronização online, inclusive quando o Supabase está funcionando.
- Erros HTTP 401/403 e 404 mostram instruções de diagnóstico sem revelar as chaves.

### Atendimento
- Painel de suporte trocado por um menu de seleção de departamentos no estilo do seletor nativo do Discord.
- Categorias: Dúvidas & Compras, Licenças & Suporte, Reportar Bugs, Parcerias & Comercial e Marketing & Serviços.
- Menção/identificação do solicitante movida para dentro do embed do ticket; a mensagem solta acima do embed não marca mais o comprador.
- Após confirmar ou recusar pedido, o embed de pagamento é preservado e o bot envia uma única mensagem pública: “O canal continua aberto. Use Fechar quando o atendimento terminar.”
- Ao fechar, a confirmação é pública no canal em vez de duplicar uma resposta privada e outra pública.

### Loja
- Removidos os kits de demonstração e migrados os catálogos existentes para produtos reais.
- Adicionados Kit Keep (R$ 125,00), Kit Ferro (R$ 15,00), Kit Dima (R$ 25,00), Kit Netherita (R$ 30,00), Kit Elytra (preço pendente) e Kit Construção (preço pendente).
- Ao selecionar um produto, o cliente vê uma descrição e o preço antes de continuar para informar o nick.
- Itens com preço pendente aparecem no catálogo, mas não podem ser comprados até que um administrador configure o valor com `/kit preco`.

---

## [2.3.0] - 2026-11-13

### Pix
- Removida a geração de QR Code por código: o pedido agora anexa a imagem original enviada pelo responsável da loja.
- A imagem fica dentro do projeto em `assets/pix-keybytes.jpg`, evitando depender de um link temporário do CDN do Discord.
- Removida a dependência `qrcode` e os campos de recebedor/cidade que não são usados pela imagem pronta.

### Banco e tickets
- Tickets abertos continuam persistidos no Supabase e no backup local `data/state.json`.
- Ao excluir o canal do ticket, o registro é removido do snapshot Supabase e do backup local.
- A exclusão manual de um canal também limpa o registro; na inicialização, canais inexistentes são reconciliados.
- Tickets marcados como fechados por versões anteriores são reabertos no estado se o canal ainda existir.
- O encerramento normal por Ctrl+C/SIGTERM aguarda a sincronização do último snapshot com o Supabase; a exclusão de canal também força a sincronização da limpeza.
- O banco guarda somente o estado atual, sem histórico de tickets fechados.

---

## [2.2.0] - 2026-11-13

### Loja e Pix
- Pedido e pagamento agora aparecem em um único embed, sem exibir identificador interno do pedido.
- QR Code Pix estático é gerado automaticamente a partir da chave configurada.
- Chave Pix aparece na mensagem e tem botão para exibi-la em resposta privada copiável.
- Orientações de comprovante, entrega do kit e prazo de análise de até dez minutos ficam no início do pedido.
- Menção do comprador permanece na mensagem do ticket; o campo duplicado de cliente foi removido.
- Confirmar, recusar e fechar pedidos exigem permissão de Administrador do servidor.
- Fechamentos de pedidos pendentes sem decisão geram log específico: "Pedido fechado sem resultado".

### Banco de dados
- Adicionada integração REST opcional com Supabase e backup local em `data/state.json`.
- Adicionado SQL do Supabase e guia de configuração.

### Dependências
- Adicionada a biblioteca `qrcode` para gerar a imagem Pix.

---

## 2.1.0

### Atendimento
- Botões sem emojis genéricos e com cores distintas por assunto.
- Textos de orientação completos e específicos para bug, hack, dúvida e outros assuntos.

### Loja
- Painel substituído por um único botão de entrada para o catálogo.
- Seleção de kit em menu próprio, seguida do formulário de nick do Minecraft.
- Tela de revisão com edição de nick, confirmação e cancelamento.
- O ticket de pagamento só é criado após a confirmação final.
- Ticket mostra produto, preço, nick, Pix e instruções para enviar o comprovante.
- Botões Fechar, Confirmar e Recusar na mesma linha.
- Confirmar e Recusar registram a decisão no canal privado de logs e não fecham o ticket.
- Compra aprovada gera anúncio automático no canal de compradores.

### Configuração e dados
- `/configurar` unifica os canais de suporte, loja, logs, compradores e o cargo da equipe.
- Canal de logs fica oculto para @everyone e liberado para a equipe configurada e administradores.
- Painéis já publicados são atualizados automaticamente na inicialização; botões antigos de compra continuam compatíveis durante a migração.
- Compras em preparação também são salvas localmente e podem ser retomadas.
- Salvamento atômico de `data/state.json` após alterações.

## 2.0.0

### Alterado
- Painel de suporte trocado por botões diretos para reportar bug, reportar hack, tirar dúvida ou abrir atendimento geral.
- Painel da loja agora exibe botões de compra para cada kit. O clique abre o pedido privado diretamente.
- Resposta privada de abertura agora inclui o botão Ir para o canal.
- Tickets são criados na categoria do canal usado em /configurar; a configuração separada de categorias foi removida.
- Cadastro de kits virou um fluxo guiado em etapas: nome, preço e descrição.
- Painel da loja é atualizado automaticamente quando um kit é adicionado ou removido.
- Fechamento de tickets simplificado: botão Fechar ticket exclui o canal após três segundos.
- Tickets de suporte e loja passaram a ser independentes para cada usuário.
- Removidos os rodapés com nome da central e número da versão.
- Comandos administrativos simplificados para /configurar, /pix e /kit.

### Adicionado
- Três produtos de demonstração no catálogo inicial: Kit Demo 1, Kit Demo 2 e Kit Demo 3.
- Link direto para baixar o ZIP completo pelo README.
- Teste automatizado de sintaxe JavaScript e estrutura dos comandos do Discord no GitHub Actions.

### Removido
- Seleção de categoria de ticket em comando separado.
- Menu intermediário Ver kits.
- Seleção de assunto por menu suspenso no suporte.
- Formulário de nick antes de abrir pedido.
- Botões de aprovar/recusar pedido e fluxo de logs/transcrições.
- Textos longos explicando o funcionamento da loja dentro do painel.

## 1.2.0

### Adicionado
- Imagem opcional do kit por link (/asthen kit adicionar imagem: e /asthen kit imagem), exibida na prévia do pedido.
- /asthen kit listar.
- Fechamento automático do canal de pedido ao Autorizar ou Não autorizar (ticket de suporte continua manual).
- Resumo do pedido no canal de logs e aviso ao cliente por mensagem privada.
- src/config.js: nome, cor, textos e regras em um único arquivo.
- INSTALAR.bat (instala Node.js e dependências, configura o .env) e INICIAR.bat.
- Workflow release-zip: gera o ZIP organizado na Release.

### Alterado
- Embeds em azul (#2F6BFF) e botão da loja azul.
- BOT_NAME e BOT_COLOR saíram do .env: agora ficam em src/config.js.
- Configuração local por servidor em data/state.json.
- Node.js mínimo caiu de 24.17 para 20 (o discord.js funciona nele), evitando erros de instalação.
- Scripts de Linux movidos para linux/.
- Sem Message Content Intent ativado, o bot liga mesmo assim (transcrição sem texto).
- A transcrição passou a incluir os dados dos embeds (kit, nick, valor).

### Removido
- setup-windows.bat e start-windows.bat (substituídos por INSTALAR.bat e INICIAR.bat).

## 1.1.0

### Adicionado
- Projeto público e reutilizável sob licença MIT.
- Personalização do nome exibido nas embeds por BOT_NAME.
- Personalização da cor das embeds por BOT_COLOR.
- README completo, guias de instalação e comandos administrativos.
- Configuração local por servidor em data/state.json.
- Painéis de suporte e loja com embeds, menus e botões.
- Fluxo privado de pedido com nick, chave Pix, comprovante e análise da equipe.
- Transcrição opcional de tickets no fechamento.

### Melhorado
- Organização do código em módulos separados.
- Instalação guiada para Windows e Linux/VPS.
- Validação de versão do Node.js e configuração inicial.
- Registro dos slash commands no servidor de teste quando GUILD_ID está definido.

## 1.0.0

### Inicial
- Primeira estrutura do bot de suporte e loja.
- Painel de tickets e fluxo básico de pedidos.
- Configuração inicial para Discord.
