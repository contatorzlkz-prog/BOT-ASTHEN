# Registro Minecraft — ASTHEN BOT 2.25.8

## Modelo de acesso

- `@everyone`: vê somente `#📝・registro`.
- `Membro`: recebe acesso aos canais comuns depois de concluir o cadastro.
- `PC`, `Mobile`, `Console`: cargos cosméticos do Onboarding; não liberam canais.
- `Staff` e gerência: recebem acesso somente às áreas de trabalho que correspondem à função.
- Tickets: o dono só tem acesso enquanto estiver registrado.

O nick Minecraft é a identidade principal da conta. Após o registro, o bot sincroniza esse nick com o apelido do Discord. Para funcionar, o bot precisa de **Gerenciar apelidos** e seu cargo mais alto deve ficar acima dos cargos do jogador, inclusive PC, Mobile ou Console.

## Configuração

1. Em `/configurar`, selecione o canal `📝・registro` e o cargo `Membro`. Se o canal não existir, o bot pode criá-lo em `👋 Entrada`.
2. Ative **Server Members Intent** em Developer Portal → Bot → Privileged Gateway Intents.
3. Dê ao bot **Gerenciar cargos**, **Gerenciar apelidos**, **Gerenciar canais**, **Ver canais**, **Enviar mensagens** e **Ler histórico de mensagens**.
4. Posicione o cargo do bot acima de `Membro`, `Mobile`, `PC`, `Console` e dos demais cargos dos jogadores para permitir a atribuição de cargo e a sincronização dos apelidos.
5. Execute `/outros seguranca analisar` para conferir a prévia.
6. Execute `/outros seguranca aplicar membro:@Membro confirmar:true` para aplicar a política e exigir que todos façam novo registro.

## Fluxo

1. O membro entra e pode ter `PC`, `Mobile` ou `Console` selecionado no Onboarding.
2. Nenhum desses cargos libera canais; ele continua vendo apenas `#📝・registro`.
3. Envia o nick Minecraft no formulário.
4. O bot salva o vínculo, concede `Membro`, define o apelido do Discord com o nick Minecraft, libera os canais e oculta `#📝・registro`.
5. A loja e os tickets usam o nick salvo automaticamente.

O log de cada cadastro é enviado como um único embed consolidado. Se faltar permissão ou a hierarquia impedir a troca do apelido, o registro permanece salvo e a pendência aparece no log para a equipe corrigir.

## Reinício geral

O reinício é parte de `/outros seguranca aplicar` e exige confirmação. O bot faz a verificação da hierarquia antes de aplicar a política; remove `Membro` de todos que consegue gerenciar e limpa os vínculos Minecraft daquele servidor. O proprietário do servidor é uma exceção porque o Discord não permite que o bot remova cargos dele. Outros cargos não são apagados.

## Supabase

Não execute migração nem crie outra tabela. Os jogadores ficam em `payload.players` na tabela `asthen_bot_state`, com `discord_id`, `minecraft_nick`, `created_at`, `updated_at` e `guild_id` quando conhecido. A chave secreta existente continua sendo usada apenas no backend.

## Validação

A validação preserva os caracteres aceitos pelo fluxo Bedrock legado: letras, números, sublinhado, ponto e espaço interno, até 32 caracteres.


## Integridade, concorrência e recuperação

- Cada servidor continua tendo seu próprio vínculo por `guild_id`; um registro antigo sem esse campo nunca é assumido como pertencente ao servidor atual.
- Uma chave antiga no formato `guildId:discordId` só é migrada quando os dois IDs são válidos e o Discord ID da chave confere com o conteúdo do registro. O bot cria uma cópia de segurança de `data/state.json` antes da migração. O processo é idempotente.
- Registros antigos com chave apenas pelo Discord ID, sem `guild_id`, permanecem preservados e fora das buscas específicas por servidor. Eles não são apagados pelo reset de outro servidor e precisam de identificação manual confiável antes de qualquer migração.
- Uma conta pode manter vínculos diferentes em servidores diferentes. Dentro do mesmo servidor, o nick Minecraft não pode ser vinculado a duas contas Discord.
- Só pode existir uma confirmação pendente por conta Discord em cada servidor. A confirmação continua em duas etapas; uma confirmação antiga é recusada se o registro mudou enquanto o botão estava aberto.

### O que acontece quando o bot reinicia

A confirmação temporária fica em memória e não é persistida como se fosse um registro concluído. Se o bot reiniciar antes de salvar, o botão pendente deixa de valer e a pessoa deve abrir o formulário novamente. Se reiniciar depois de salvar, o arquivo local já contém o registro; no próximo início, o bot combina os snapshots local e remoto e reconcilia o cargo e o apelido.

### Indisponibilidade do Supabase e apelido

O arquivo local continua sendo salvo antes da sincronização remota. Se o Supabase estiver indisponível, o bot continua usando os dados locais e tenta restabelecer a leitura/sincronização quando a conexão retornar; o merge usa as chaves dos registros para evitar duplicação.

A falha ao alterar o apelido não remove o registro Minecraft. O bot valida permissão e hierarquia antes de chamar o Discord. Uma tentativa que falha por permissão não fica em loop; pode ser refeita na reconciliação de inicialização, após mudanças de cargos relevantes ou quando a hierarquia do cargo do bot for corrigida. Essa reconciliação de apelidos não altera permissões de canais.
