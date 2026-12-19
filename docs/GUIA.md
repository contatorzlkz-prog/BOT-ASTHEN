# Guia operacional do ASTHEN BOT 2.25.18

Este guia descreve o código atual. O contrato HTTP da integração está em [PLUGIN-INTEGRATION.md](PLUGIN-INTEGRATION.md). Para bot e servidor Paper no mesmo PC host, use a conexão local; o guia de túnel HTTPS é apenas uma alternativa para redes separadas.

## 1. Instalação

Requisito: **Node.js 22 ou superior**.

### Windows

1. Extraia o ZIP do projeto.
2. Execute `INSTALAR.bat`.
3. Informe o token do bot e o Application ID.
4. Inicie com `INICIAR.bat`.

### Linux

```bash
bash linux/setup-linux.sh
bash linux/start-linux.sh
```

Não compartilhe o arquivo `.env` nem os segredos da instalação.

Na configuração do arquivo `.env`, preencha `PIX_KEY` com a chave Pix que receberá os pagamentos. O bot não possui chave Pix padrão; sem essa variável, a mensagem de pagamento não será gerada. O QR Pix é montado com o valor do kit.

## 2. Preparação manual do Discord

Crie os canais e o cargo antes de iniciar a operação. O bot detecta nomes padrão existentes, mas **não cria os canais-base, cargos ou permissões globais**.

| Canal | Função |
|---|---|
| `#registro` | Painel de cadastro Minecraft. |
| `#atendimento` | Painel de abertura de suporte. |
| `#kits` | Painel de entrada da loja Bedrock. |
| `#pedidos` | Central única de análise e acompanhamento dos pedidos da loja. |
| `#compradores` | Opcional: anúncios públicos de compras confirmadas. |

#registro, #atendimento, #kits e #pedidos são os canais operacionais. A loja não utiliza canal separado de logs. #compradores é opcional e serve somente para anúncios; sua ausência não impede uma aprovação. 

Crie também o cargo **Membro**. O bot prioriza o ID confirmado `1548836149672288260`; se ele não estiver disponível, aceita um cargo configurado cujo nome contenha “Membro” ou procura os nomes exatos “Membro”/“Membros”. IDs antigos que apontem para outro cargo não são aceitos. Configure manualmente as permissões globais:
- Em `#registro`, permita a visualização para `@everyone` e negue **Ver canal** para `Membro`.
- Em `#pedidos`, permita visualização e envio somente para a equipe administrativa e para o bot.
- Nos canais de painéis, permita que os membros consultem os painéis e que o bot veja o canal, envie mensagens, leia o histórico e use os recursos necessários.
- Configure as demais categorias e canais conforme a política do seu servidor. O bot não reaplica uma política global nem modifica permissões gerais.

O bot pode localizar ou publicar mensagens de painel dentro dos canais existentes. Isso não cria os canais-base. Quando alguém abre um ticket, o bot cria o canal privado daquele atendimento; esse canal é configurado para o proprietário e o bot. Administradores podem acessá-lo pela permissão nativa `Administrator`. Não há cargo Staff.

## 3. Nick Minecraft

Informar o nick é opcional para entrar e jogar. A mensagem de `#registro` explica isso; não existe formulário de cadastro nem botão para liberar cargo.

A loja funciona normalmente sem nick: o jogador abre o catálogo, olha os produtos e escolhe um kit. Ao clicar em **Finalizar compra**, o bot sempre solicita o nick Bedrock novamente, mesmo que já exista um nick salvo. O nick informado é validado, salvo no perfil e usado como apelido do Discord.

Tickets comuns de atendimento não pedem nick. O bot não concede nem remove cargos e não precisa de **Gerenciar cargos**. Para atualizar apelidos, precisa de **Gerenciar apelidos** e de hierarquia suficiente no Discord.

O nick aceita de 1 a 32 caracteres (letras, números, ponto, sublinhado e espaço interno). Não é permitido vincular o mesmo nick a duas contas no mesmo servidor. Os dados ficam em `payload.players` no Supabase e no armazenamento local.

Veja [REGISTRO-MINECRAFT.md](REGISTRO-MINECRAFT.md) para os detalhes do fluxo e das permissões.

## 4. Comandos do Discord

O código registra três comandos de topo, todos protegidos pela permissão efetiva `Administrator` do Discord.

| Comando | Descrição |
|---|---|
| `/registrar` | Abre o cadastro permanente opcional do nick Minecraft. |
| `/kit configurar` | Abre a interface para editar nome exibido, descrição e imagem comercial dos kits sincronizados. |
| `/backup status` | Lista backups e verifica integridade. |
| `/backup criar` | Cria e verifica um backup manual. |
| `/minecraft status` | Mostra API/Bridge, conexão do plugin, fila, catálogo e saúde do Supabase. |

Os comandos disponíveis são `kit configurar`, `backup status`, `backup criar` e `minecraft status`.

A mesma regra `Administrator` protege as interações administrativas: aprovar/rejeitar pedidos; fechar tickets; liberar estoque; recuperar/repetir entregas e gerenciar a apresentação da loja. Um botão antigo continuar visível numa mensagem não concede autorização.

## 5. Loja e kits

A loja é exclusiva para Minecraft Bedrock. O painel de `#kits` usa o banner COIN MC e um seletor integrado ao container. Cada opção mostra emoji configurável, nome e preço; a cor do emoji identifica visualmente a categoria, sem texto de raridade.

O fluxo atual:
1. O jogador seleciona um kit e recebe uma prévia privada com conteúdo, valor e disponibilidade.
2. Clica em **Comprar**, informa o nick Bedrock e confirma o nick exibido.
3. O bot cria um ticket privado e apresenta o resumo, QR Pix com o valor do pedido, chave Pix e prazo de 20 minutos.
4. Somente o envio de imagem ou PDF como comprovante encaminha o pedido para análise. Mensagens de texto não interrompem o prazo.
5. Após receber o comprovante, o bot cria uma única mensagem administrativa em `#pedidos`. Essa mensagem é editada durante as mudanças de estado.
6. A equipe pode aprovar (com confirmação), pedir novo comprovante ou recusar com motivo.
7. A aprovação inicia a entrega pelo DiscordKitBridge. Falhas permanecem no mesmo pedido para nova tentativa ou confirmação manual.
8. O atendimento permanece aberto até a ação **Finalizar atendimento**.

Não existe canal separado de logs e não há limite semanal de 10 unidades. O Kit Keep é tratado pelo bot como produto permanente; a verificação de propriedade antes da abertura do ticket depende da implementação correspondente no plugin.

`/kit configurar` altera somente a apresentação no Discord (nome comercial, descrição e imagem). O plugin continua sendo a fonte dos kits, preços, disponibilidade e comandos de entrega.

## 6. Configuração de pagamento e permissões

Configure no arquivo `.env`:

```env
PIX_KEY=sua-chave-pix
```

A chave não possui valor padrão no código. O QR Pix é montado com a chave configurada e o valor do kit. O QR é renderizado por um serviço externo de geração de imagem; não coloque dados além da chave Pix e do valor do pedido no payload.

No Discord Developer Portal, habilite o intent privilegiado **Message Content Intent** para que o bot receba os anexos enviados nos tickets. O bot também precisa de permissões para ler histórico, visualizar canais privados, enviar mensagens, anexar arquivos, incorporar links e gerenciar canais.

O canal `#pedidos` deve estar configurado em `ordersChannelId` e acessível ao bot e à equipe. A permissão nativa `Administrator` controla aprovação, recusa, solicitação de novo comprovante e finalização administrativa.

## 7. Supabase

Em uma instalação nova ou existente, execute o arquivo completo `supabase/SETUP.sql` em **Supabase → SQL Editor → New query**. O script cria ou atualiza as tabelas e funções necessárias sem apagar os registros existentes.

| Objeto | Função |
|---|---|
| `asthen_bot_state` | Snapshot das configurações, registros de jogadores, catálogo e tickets. |
| `asthen_bot_weekly_stock` | Contador semanal por kit e servidor. |
| `asthen_bot_stock_reservations` | Reservas idempotentes por pedido. |
| `reserve_asthen_weekly_kit_stock(...)` | Reserva até 10 unidades por kit/semana. |
| `release_asthen_weekly_kit_stock(...)` | Libera uma reserva sem duplicar a operação. |

O registro Minecraft fica em `payload.players` no snapshot `asthen_bot_state`; não precisa de tabela separada.

Configure no `.env`:

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SECRET_KEY=sb_secret_SUA_CHAVE
SUPABASE_TABLE=asthen_bot_state
```

Use a URL base do projeto. Mantenha a chave secreta apenas no ambiente privado da instalação. As tabelas de estoque semanal que possam existir em instalações antigas não participam mais do fluxo da loja.

## 8. DiscordKitBridge e conexão local

O bot já inclui a Bridge em `bot-integration/asthen-bridge.js`; não copie uma Bridge antiga do repositório do plugin. Com o ASTHEN BOT e o servidor Paper no mesmo PC host, mantenha a API em `127.0.0.1:8787` e configure no plugin `bridge.poll.url: "http://127.0.0.1:8787"`. Não inicie `INICIAR-TUNEL.bat`, não use Cloudflare/Tailscale e não abra a porta no roteador nesse cenário.

O segredo `DKB_SECRET` é criado e salvo no `.env` do bot quando necessário. Configure o mesmo segredo em `bridge.secret` no plugin e preserve-o nas atualizações. `GET /healthz` confirma apenas que a API HTTP está viva; o status do plugin depende de contato autenticado do próprio DiscordKitBridge.

Se bot e Minecraft estiverem em máquinas diferentes na mesma rede privada, configure a Bridge para escutar no IP privado do host e libere a porta 8787 somente para a rede local. Se estiverem em redes distintas, use um túnel/proxy HTTPS conforme [TUNNEL-SETUP.md](TUNNEL-SETUP.md).

- [Contrato e configuração atual](PLUGIN-INTEGRATION.md)
- [Túnel HTTPS para redes separadas](TUNNEL-SETUP.md)

## 9. Backups, restauração e manutenção

Antes de atualizar, pare o bot e faça cópia de:
- `.env`;
- toda a pasta `data/` (estado local e fila da Bridge);
- `backups/`, se estiver usando os backups locais.

Não substitua esses dados pelos arquivos de outra instalação.

### Tickets e finalização

O painel de abertura de atendimento permanece igual. A equipe finaliza o ticket manualmente pelo botão **Finalizar ticket**. O canal é removido após a confirmação; o bot não gera nem publica transcrições automáticas.

### Limpeza

- Rascunhos de compra sem atividade expiram após sete dias.
- Tickets finalizados não dependem de exportação de transcrição. O histórico operacional necessário permanece nos registros locais e no Supabase.
- Anexos exportados e backups seguem os prazos e limites da implementação em `src/maintenance.js`.

### Backups

O bot cria backups automáticos e disponibiliza as ações manuais `/backup status` e `/backup criar`. Para restaurar:
- Windows: feche o bot e execute `RESTAURAR.bat`.
- Linux: pare o serviço e execute `bash linux/restore-backup.sh`, ou use `node src/maintenance-cli.js restore ID_DO_BACKUP`.

A restauração verifica a integridade e faz uma cópia do estado atual antes de substituir os dados.

## 10. Verificações

```bash
npm ci
npm run check
npm run check:commands
npm test
```

Ou execute tudo com `npm run verify`. Esses testes não simulam um servidor Paper real; valide uma compra/entrega em ambiente de teste antes da operação.
