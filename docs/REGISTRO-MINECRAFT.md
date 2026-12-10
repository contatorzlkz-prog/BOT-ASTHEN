# Registro Minecraft — ASTHEN BOT 2.25.13

Este documento descreve o fluxo implementado no bot. O registro é iniciado pelo painel; não existe comando slash de configuração ou redefinição em massa.

## Preparação manual no Discord

Antes de iniciar:

1. Crie o canal de texto `#registro`. O nome pode conter emoji e separadores, desde que o texto normalizado continue sendo `registro`.
2. Crie o cargo **Membro**. O bot prioriza o ID confirmado `1548836149672288260`; se ele não estiver disponível, aceita um cargo configurado cujo nome contenha “Membro” ou procura os nomes exatos `Membro`/`Membros`.
3. Configure as permissões de acesso inicial do canal:
   - `@everyone`: permitir **Ver canal** e permitir que o jogador use o painel.
   - Não é necessário configurar manualmente a negação para `Membro`: o ASTHEN aplica **Ver canal: Negar** ao cargo Membro somente neste canal, ID `1575653966853972029`, antes de conceder o cargo ao jogador.
4. Ative **Server Members Intent** em Discord Developer Portal → Application → Bot → Privileged Gateway Intents.
5. Conceda ao bot as permissões necessárias, incluindo **Ver canais**, **Enviar mensagens**, **Ler histórico de mensagens**, **Gerenciar cargos**, **Gerenciar canais** e **Gerenciar apelidos**. O cargo do bot deve estar acima de `Membro` e dos cargos dos jogadores cujo apelido será sincronizado.
6. Crie `#logs` e restrinja-o manualmente aos administradores e ao bot; o bot publica nele o resumo dos registros e eventuais pendências.

O ASTHEN detecta o canal e o cargo existentes. Ele não cria o canal, não cria o cargo e não altera as permissões globais dos canais. Se o canal ou o cargo não for localizado, confira os nomes e reinicie o bot.

## Fluxo real

1. O jogador abre `#registro` e clica em **Registrar Minecraft**.
2. O formulário solicita o nick Minecraft.
3. Ao enviar, o bot valida o formato e verifica se o nick já está vinculado a outra conta no servidor.
4. O bot apresenta uma prévia privada com o nick informado. O jogador precisa clicar em **Confirmar e liberar acesso**; também pode cancelar.
5. A confirmação só pode ser usada pelo mesmo usuário e servidor. Ela expira; se isso acontecer, o jogador deve iniciar o registro novamente.
6. Depois da confirmação final, o bot aguarda **3 segundos**, salva o vínculo e sincroniza a identidade do membro:
   - aplica a negação de **Ver canal** para o cargo `Membro` somente no canal `#registro` de ID `1575653966853972029`;
   - atribui o cargo `Membro`, fazendo o canal desaparecer da lista daquele jogador;
   - define o apelido do Discord com o nick Minecraft;
   - atualiza as permissões individuais do proprietário nos tickets ASTHEN existentes.
7. O bot envia um registro consolidado para `#logs`.

O bot não altera permissões gerais do servidor nem de outros canais. Ele gerencia somente a negação **Ver canal** do cargo `Membro` no canal `#registro` de ID `1575653966853972029`. A configuração é idempotente: depois que a negação existe, as próximas sincronizações não fazem novas alterações.

## Persistência e Supabase

O cadastro é guardado localmente e sincronizado no snapshot da tabela `public.asthen_bot_state`, dentro de `payload.players`. Cada registro contém `discord_id`, `minecraft_nick`, `created_at`, `updated_at` e `guild_id` quando conhecido.

Não é necessária uma tabela separada de jogadores nem uma migração SQL específica para o registro. A conexão do Supabase é configurada pelo `.env`; consulte [GUIA.md](GUIA.md#7-supabase).

## Permissões e tickets

Não existe cargo Staff no sistema do bot. A permissão administrativa é exclusivamente a permissão **Administrator** do Discord; cargos, nomes de cargos ou um `staffRoleId` antigo não concedem autorização para aprovar compras, fechar tickets, editar a loja ou administrar entregas.

Cada ticket ASTHEN é privado. O canal concede acesso ao proprietário e ao bot; administradores podem acessá-lo pelo bypass nativo de `Administrator` do Discord. Um usuário comum não recebe acesso aos tickets de outras pessoas. As permissões gerais do servidor e dos canais continuam sendo configuradas manualmente.

## Sincronização parcial

O registro é salvo antes de o bot aplicar o cargo e o apelido. Se faltar **Gerenciar cargos**, **Gerenciar apelidos**, hierarquia ou acesso a `#logs`, o vínculo pode estar salvo mesmo que parte da sincronização fique pendente. O bot informa os erros na resposta e/ou no log; corrija a permissão ou a hierarquia no Discord e permita que a reconciliação do bot tente novamente.

## Validação do nick

O nick precisa ter de 1 a 32 caracteres e aceita letras, números, sublinhado, ponto e espaço interno. Espaços no início ou no fim são recusados. Um nick já vinculado a outra conta do mesmo servidor não pode ser reutilizado.

## Procedimentos antigos

As instruções de `/configurar`, `/outros seguranca analisar`, `/outros seguranca aplicar` e de reinício geral dos registros pertencem a versões antigas. Esses comandos não existem no bot atual. Não os execute nem tente reconstruir o fluxo antigo: configure canais e permissões manualmente no Discord e use o painel atual.
