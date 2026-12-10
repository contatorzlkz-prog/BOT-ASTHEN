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

## 2. Preparação manual do Discord

Crie os canais e o cargo antes de iniciar a operação. O bot detecta nomes padrão existentes, mas **não cria os canais-base, cargos ou permissões globais**.

| Canal | Função |
|---|---|
| `#registro` | Painel de cadastro Minecraft. |
| `#atendimento` | Painel de abertura de suporte. |
| `#kits` | Painel de entrada da loja Bedrock. |
| `#logs` | Logs, transcrições e decisões administrativas. |
| `#compradores` | Opcional: anúncios públicos de compras confirmadas. |
| `#comandos-adm` | Canal obrigatório para usar `/videos publicar`. |
| `#vídeos-novos` | Destino das publicações de vídeo. |

#registro, #atendimento, #kits e #logs são os canais operacionais. #compradores é opcional e serve somente para anúncios; sua ausência não impede uma aprovação. Os dois canais de vídeo são necessários somente se a publicação de TikTok for usada.

Crie também o cargo **Membro**. O bot prioriza o ID confirmado `1548836149672288260`; se ele não estiver disponível, aceita um cargo configurado cujo nome contenha “Membro” ou procura os nomes exatos “Membro”/“Membros”. IDs antigos que apontem para outro cargo não são aceitos. Configure manualmente as permissões globais:
- Em `#registro`, permita a visualização para `@everyone` e negue **Ver canal** para `Membro`.
- Em `#logs`, permita visualização e envio somente para os administradores e para o bot.
- Nos canais de painéis, permita que os membros consultem os painéis e que o bot veja o canal, envie mensagens, leia o histórico e use os recursos necessários.
- Configure as demais categorias e canais conforme a política do seu servidor. O bot não reaplica uma política global nem modifica permissões gerais.

O bot pode localizar ou publicar mensagens de painel dentro dos canais existentes. Isso não cria os canais-base. Quando alguém abre um ticket, o bot cria o canal privado daquele atendimento; esse canal é configurado para o proprietário e o bot. Administradores podem acessá-lo pela permissão nativa `Administrator`. Não há cargo Staff.

## 3. Registro Minecraft

O jogador clica em **Registrar Minecraft**, informa o nick, revisa a prévia e confirma com **Confirmar e liberar acesso**. A confirmação é vinculada ao usuário, expira se não for concluída a tempo e não pode ser confirmada por outra conta.

Após o clique de confirmação, o bot aguarda três segundos, grava o cadastro e tenta aplicar o cargo `Membro`, sincronizar o apelido do Discord e atualizar o acesso do proprietário aos próprios tickets. A atribuição de `Membro` faz o canal `#registro` ficar oculto porque a permissão correspondente foi configurada manualmente no Discord.

O bot precisa de **Server Members Intent**, **Gerenciar cargos** e **Gerenciar apelidos**, além de acesso a `#registro` e `#logs`. Posicione o cargo do bot acima de `Membro` e dos cargos dos jogadores. Se uma etapa falhar, o cadastro continua salvo e a pendência é reportada; corrija as permissões e deixe a reconciliação tentar novamente.

Para usar a varredura de não registrados, ative também **Message Content Intent** em Discord Developer Portal → sua aplicação → Bot → Privileged Gateway Intents. O bot usa essa permissão para reconhecer comandos com prefixo `+` em mensagens de qualquer canal.

Veja [REGISTRO-MINECRAFT.md](REGISTRO-MINECRAFT.md) para os campos armazenados, validação do nick e detalhes da confirmação.

### Varredura manual de não registrados

- `+desregistrados`: consulta os membros e apresenta uma prévia, sem enviar DMs nem alterar cargos.
- `+desregistrados confirmar`: confirma a prévia do mesmo administrador, válida por 2 minutos; envia a DM e remove somente o cargo `Membro` de quem não tem registro confirmado.

O comando pode ser usado em qualquer canal do servidor, mas exige `Administrator`. Administradores e o proprietário também recebem a DM e entram na verificação quando não estão registrados. Contas de bot são ignoradas; registros antigos sem vínculo confiável com o servidor são preservados. A ação não expulsa nem bane ninguém. O bot precisa de `Gerenciar cargos`, e seu cargo deve ficar acima de `Membro`.

## 4. Comandos do Discord

O código registra **cinco comandos de topo**. Os comandos administrativos usam a permissão efetiva `Administrator` do Discord: qualquer cargo que tenha essa permissão ativada nas configurações do próprio cargo pode utilizá-los.

| Comando | Descrição |
|---|---|
| `/kit configurar` | Abre a interface para editar nome exibido, descrição e imagem comercial dos kits sincronizados. |
| `/videos publicar link:<URL> frame:<anexo opcional>` | Publica um vídeo do TikTok. Use dentro de `#comandos-adm`; a publicação vai para `#vídeos-novos`. |
| `/backup status` | Lista backups e verifica integridade. |
| `/backup criar` | Cria e verifica um backup manual. |
| `/minecraft status` | Mostra API/Bridge, conexão do plugin, fila, catálogo e saúde do Supabase. |
| `/cupom` | Abre o painel privado para criar, consultar, ver o histórico e excluir cupons. O desconto aceita `10%` ou `R$ 5,00`; a validade aceita duração (`12h`, `7d`, `2 semanas`) ou `sem prazo`. |
| `/cupom desativar codigo:<código>` | Desativa o código e preserva o histórico. |
| `/cupom historico codigo:<código>` | Lista resgates, cliente, valor abatido, data e ticket. |

Há nove subcomandos no total: um de `kit`, quatro de `cupom`, um de `videos`, dois de `backup` e um de `minecraft`. Além deles, há o comando de prefixo `+desregistrados` descrito acima. Não existem `/configurar`, `/outros`, comando de Staff ou comandos para administrar permissões globais.

A mesma regra `Administrator` protege as interações administrativas: criar, listar e desativar cupons; consultar resgates; aprovar/rejeitar pedidos; fechar tickets; liberar estoque; recuperar/repetir entregas e gerenciar a apresentação da loja. Um botão antigo continuar visível numa mensagem não concede autorização.

## 5. Loja e kits

A loja atual é **Bedrock**. O fluxo de compra não pergunta ao cliente se deseja Java/Bedrock; as novas compras são registradas como Bedrock.

O **DiscordKitBridge** é a origem dos kits. No Minecraft, cadastre o kit e configure seu preço e disponibilidade pelo plugin. O bot recebe a lista por sincronização e a apresenta no canal `#kits`.

`/kit configurar` altera somente a apresentação no Discord (nome comercial, descrição e imagem). Para kits comuns, o resumo pode exibir a contagem de itens quando o plugin a informa; se a contagem estiver ausente, o campo é omitido. A mochila permanente é apresentada como concessão permanente, sem contagem de itens. O plugin atualmente envia somente a quantidade, não a lista com o nome de cada item. A edição no Discord não altera os itens, preço oficial, disponibilidade ou cadastro do plugin. O ASTHEN não cria kits no Discord.

**Cupons de desconto:** o cliente aplica um código no resumo da compra, antes de abrir o ticket. Cada pedido aceita um cupom: percentual (1–100%) ou valor fixo em reais. O desconto nunca deixa o total negativo; um cupom pode cobrir 100% do pedido. O mesmo cliente só pode resgatar cada código uma vez. Cupons podem ter validade e limite global de usos por servidor.

**Não existe Kit Demonstração.** Se ainda não houve sincronização, o catálogo informa que não há kits reais disponíveis. Não use produtos fictícios para testar compras.

## 6. Atendimento, tickets e pagamentos

O cliente abre o catálogo em `#kits` e seleciona um produto. O bot mostra um único resumo com kit, valor, nick Minecraft e estoque; a contagem de itens aparece apenas para kits comuns quando foi informada pelo plugin, nunca para a mochila permanente. O cliente pode clicar em **Aplicar cupom**, informar o código e conferir o preço original, o desconto e o total atualizado. Cada resumo aceita um cupom por vez; o código precisa estar ativo, dentro da validade e abaixo do limite de utilizações. Depois de conferir, o cliente clica uma vez em **Abrir ticket de pagamento**; o bot revalida o produto, o preço, o cupom e o estoque antes de criar o canal privado. A reserva do cupom dura até 15 minutos durante a criação do ticket: se o ticket não for criado, o uso é liberado; se for criado, o resgate entra no histórico e não pode ser repetido pelo mesmo jogador. Se o preço mudar ou o cupom deixar de ser válido, o resumo é atualizado antes da abertura do ticket. O ticket fica acessível ao comprador e ao bot; outros clientes não veem conversas alheias. Administradores têm acesso pela permissão nativa `Administrator` do Discord. Para suporte, o cliente escolhe o assunto em `#atendimento`.

Se a configuração herdada ainda contiver um ID de Staff antigo, o bot tenta remover somente a sobrescrita desse cargo nos canais identificados como tickets ASTHEN. A migração preserva as permissões individuais do proprietário e do bot, não apaga o cargo do servidor e não altera permissões de canais comuns ou globais.

Na compra, o bot apresenta os dados Pix e o QR Code existentes nesta distribuição e solicita o comprovante. **Somente um usuário com Administrator** pode aprovar ou rejeitar o pedido. A aprovação exige #logs, reserva uma unidade do estoque semanal no Supabase e inicia a solicitação de entrega ao plugin. #compradores é opcional: se não existir ou falhar, o bot registra o aviso e conclui a aprovação sem publicar anúncio.

A chave Pix e a imagem QR são dados fixos nesta distribuição. Antes de usar o projeto em outra loja, confira os dois no código e substitua ambos de modo consistente.

## 7. Supabase

Em uma instalação nova ou existente, execute o arquivo completo `supabase/SETUP.sql` em **Supabase → SQL Editor → New query**. O script cria ou atualiza as tabelas e funções necessárias sem apagar os registros existentes.

| Objeto | Função |
|---|---|
| `asthen_bot_state` | Snapshot das configurações, registros de jogadores, catálogo, tickets, cupons e histórico de resgates em `payload.coupons`. |
| `asthen_bot_weekly_stock` | Contador semanal por kit e servidor. |
| `asthen_bot_stock_reservations` | Reservas idempotentes por pedido. |
| `reserve_asthen_weekly_kit_stock(...)` | Reserva até 10 unidades por kit/semana. |
| `release_asthen_weekly_kit_stock(...)` | Libera uma reserva sem duplicar a operação. |

O registro Minecraft fica em `payload.players` e os cupons ficam em `payload.coupons` no snapshot `asthen_bot_state`; não precisam de tabelas separadas. **Não é necessário executar uma migração SQL adicional para os cupons**: basta manter o Supabase já configurado para sincronizar o snapshot.

Configure no `.env`:

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SECRET_KEY=sb_secret_SUA_CHAVE
SUPABASE_TABLE=asthen_bot_state
```

Use a URL base do projeto. Mantenha a chave secreta apenas no ambiente privado da instalação. O estoque semanal reinicia domingo à 00:00 no horário de Brasília. Abrir catálogo ou ticket não consome estoque; a reserva ocorre quando o pagamento é aprovado.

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

### Tickets e transcrições

Ao fechar um ticket, o bot exporta a transcrição para `#logs` antes de excluir o canal. A exportação inclui mensagens e metadados disponíveis; anexos respeitam os limites definidos pelo código. Se a exportação falhar, o canal é mantido para evitar perda da conversa.

### Limpeza

- Rascunhos de compra sem atividade expiram após sete dias.
- Tickets fechados só entram na limpeza depois de a transcrição ter sido exportada; a retenção padrão é de 90 dias.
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
