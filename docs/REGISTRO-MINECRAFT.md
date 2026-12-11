# Registro Minecraft — ASTHEN BOT 2.25.29

O registro Minecraft é **opcional**. Um jogador pode liberar o acesso ao ASTHEN sem informar ou vincular seu nick. O cadastro permanente continua disponível para quem quiser sincronizar o apelido do Discord.

## Acesso ao servidor

O painel de entrada em `#registro` oferece duas ações:

- **Registrar Minecraft**: abre o fluxo de cadastro e vincula o nick à conta Discord.
- **Entrar sem registrar**: concede o cargo `Membro` sem criar um registro de jogador.

O cargo `Membro` oculta o canal `#registro` para o jogador. Quem entrou sem cadastro ainda pode usar o comando público `/registrar` em outro canal para registrar ou vincular o nick depois.

O jogador não será expulso, bloqueado ou terá o cargo removido por não se registrar. O comando administrativo antigo `+desregistrados` agora é somente informativo: não envia DMs, não remove cargos e não altera permissões.

## Preparação manual no Discord

1. Crie o canal de texto `#registro` e permita que novos membros vejam e usem o painel.
2. Crie o cargo **Membro**. O bot prioriza o ID confirmado `1548836149672288260`; se ele não estiver disponível, aceita um cargo configurado cujo nome contenha “Membro” ou procura os nomes exatos `Membro`/`Membros`.
3. Configure manualmente as permissões gerais de acesso do servidor e dos canais. O botão **Entrar sem registrar** só concede o cargo Membro; ele não reconfigura as permissões globais dos canais.
4. O ASTHEN aplica **Ver canal: Negar** ao cargo Membro somente no canal `#registro`, ID `1575653966853972029`, para que o painel deixe de aparecer depois da liberação.
5. Ative **Server Members Intent** em Discord Developer Portal → Application → Bot → Privileged Gateway Intents.
6. Conceda ao bot **Ver canais**, **Enviar mensagens**, **Ler histórico de mensagens**, **Gerenciar cargos** e **Gerenciar apelidos**. O cargo do bot precisa ficar acima de `Membro` e dos cargos dos jogadores cujos apelidos serão sincronizados.
7. Crie `#logs` e restrinja-o manualmente aos administradores e ao bot. O bot publica nele os registros permanentes e eventuais pendências.

O ASTHEN não cria canais ou cargos e não altera as permissões gerais do servidor. A única permissão de canal aplicada automaticamente é a negação de visualização de `#registro` para o cargo Membro.

## Registro permanente

O jogador pode iniciar o cadastro pelo botão **Registrar Minecraft** ou pelo comando `/registrar`:

1. Informa o nick Minecraft.
2. O bot valida o formato e verifica se o nick já está vinculado a outra conta Discord no mesmo servidor.
3. O bot mostra uma confirmação privada. O jogador pode confirmar ou cancelar.
4. Depois da confirmação, o vínculo é salvo; o cargo Membro é concedido, o canal `#registro` fica oculto e o apelido do Discord é sincronizado com o nick Minecraft.

Se o jogador já entrou sem registrar, o comando `/registrar` continua disponível mesmo depois que o canal `#registro` fica oculto. Registrar posteriormente não é requisito para permanecer no servidor.

## Loja e pedidos

Qualquer membro com acesso aos canais da loja pode abrir e consultar o catálogo sem registro permanente.

Para finalizar uma compra, o comprador precisa informar o nick Minecraft no próprio pedido. Esse nick é guardado no rascunho e no ticket para a entrega do kit, mas **não cria nem altera o cadastro permanente**. O botão **Editar nick** permite corrigir a identificação antes de finalizar. Para vincular a conta Discord ao nick de forma permanente, o jogador deve usar `/registrar`.

A validação do nick usado em um pedido impede que o comprador informe um nick que já esteja vinculado a outra conta registrada no mesmo servidor.

## Tickets e atendimento

O proprietário mantém acesso aos próprios tickets ASTHEN independentemente de ter feito o registro Minecraft. O registro não é usado como condição de visibilidade do atendimento.

Cada ticket continua privado para o proprietário e para o bot. Administradores podem acessá-lo pela permissão nativa `Administrator` do Discord. Um usuário comum não recebe acesso aos tickets de outras pessoas.

## Persistência e Supabase

Os cadastros permanentes são guardados localmente e sincronizados no snapshot da tabela `public.asthen_bot_state`, dentro de `payload.players`. Cada registro contém `discord_id`, `minecraft_nick`, `created_at`, `updated_at` e `guild_id` quando conhecido.

O nick informado somente para uma compra fica no rascunho e no ticket e não é salvo em `payload.players`.

## Validação do nick

O nick precisa ter de 1 a 32 caracteres e aceita letras, números, sublinhado, ponto e espaço interno. Espaços no início ou no fim são recusados. Um nick já vinculado a outra conta do mesmo servidor não pode ser reutilizado.

## Permissões administrativas

Não existe cargo Staff no sistema do bot. As ações administrativas de compras, tickets, loja e entregas exigem a permissão **Administrator** do Discord. Cargos comuns não substituem essa permissão.

