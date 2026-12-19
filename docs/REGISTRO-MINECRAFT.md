# Nick Bedrock — COIN BOT

Informar o nick Minecraft é opcional para entrar e jogar no ASTHEN. O canal `#registro` contém apenas esta explicação: não há formulário, botão de cadastro nem liberação de cargo.

## Como funciona na loja

1. O jogador abre o catálogo, consulta os kits e escolhe normalmente. Não precisa informar o nick para ver os produtos.
2. Ao clicar em **Finalizar compra**, o bot sempre pede o nick Bedrock novamente, mesmo quando já existe um nick salvo.
3. O nick é validado e salvo no registro do jogador, vinculado ao ID Discord e ao servidor.
4. Depois de salvar, o bot tenta atualizar o apelido do Discord para o mesmo nick.
5. O nick de cada pedido é salvo no perfil e usado como apelido do Discord; a confirmação seguinte sempre solicita o nick outra vez.

O nick é solicitado em toda confirmação de compra. Abrir o catálogo, navegar pelos produtos e escolher um kit não depende de cadastro. Tickets comuns de atendimento também não pedem nick.

## Canais e permissões

- `#registro`: mensagem fixa explicando que informar o nick é opcional para entrar e jogar.
- `#kits`: catálogo público. Escolher produtos não exige nick.
- `#atendimento`: tickets comuns sem exigência de nick.
- Tickets de pagamento: o nick Bedrock informado naquele pedido é usado para a entrega do kit.

O bot não concede, remove ou altera cargos de jogadores. Não precisa da permissão **Gerenciar cargos** para salvar o nick. Para sincronizar o apelido, o bot precisa de **Gerenciar apelidos** e seu cargo mais alto deve ficar acima do cargo do jogador. Se o Discord impedir a mudança do apelido, o nick continua salvo e a pendência é informada.

## Validação e proteção

O nick deve ter de 1 a 32 caracteres e aceita letras, números, sublinhado, ponto e espaço interno. Espaços no início ou fim são recusados. Um nick já vinculado a outra conta no mesmo servidor não pode ser usado por outro jogador.

A gravação é protegida contra duas contas tentarem salvar o mesmo nick ao mesmo tempo. Se o jogador informar um nick inválido ou já utilizado, o bot não cria o ticket de pagamento.

## Persistência

Os dados são salvos localmente e sincronizados com o Supabase em `public.asthen_bot_state`, dentro de `payload.players`. O registro contém `discord_id`, `minecraft_nick`, `created_at`, `updated_at` e `guild_id`.

O nick fica salvo no perfil para consulta e sincronização, mas nunca substitui a confirmação: cada compra solicita o nick novamente. O bot não cria um comando separado de registro nem mantém um fluxo de confirmação de cadastro.
