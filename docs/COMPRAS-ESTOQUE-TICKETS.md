# Compras, estoque e tickets — ASTHEN BOT

## Canais e dependências

| Canal | Papel | Obrigatório? |
|---|---|---|
| `#kits` | Painel público e entrada da loja de kits do Plugin-ASTHEN | Sim, para abrir pedidos |
| `#atendimento` | Painel público para abrir tickets de suporte | Sim, para abrir suporte |
| `#logs` | Auditoria de decisões, cancelamentos e transcrições | Sim, para aprovar/rejeitar pedidos e arquivar tickets |
| `#compradores` | Divulgação pública de compras confirmadas | Não; falhas ficam pendentes e não bloqueiam a compra |

O bot precisa conseguir consultar e enviar mensagens em `#kits` e `#atendimento`. Em `#logs`, precisa de ver canal, ler histórico, enviar mensagens, anexar arquivos e incorporar links. `#compradores` é secundário; o anúncio é idempotente e pode ser repetido pela reconciliação. Se não houver permissão de ler o histórico, o anúncio fica pendente em vez de arriscar duplicação.

## Loja e catálogo

- A loja utiliza apenas kits com `pluginManaged: true` recebidos do DiscordKitBridge.
- A lista do plugin é a fonte de verdade para nome técnico, estado habilitado, preço e disponibilidade de venda.
- Produtos manuais antigos e itens removidos do plugin permanecem no armazenamento histórico, mas não são exibidos como compráveis.
- Entradas repetidas com o mesmo nome normalizado são consolidadas antes de montar o catálogo.
- O fluxo de compra atual é Bedrock. Não há kit fictício ou Kit Demonstração criado para preencher catálogo vazio.
- O jogador precisa ter registro Minecraft e o pedido salva o nickname usado na confirmação. O suporte continua disponível antes do registro Minecraft.

## Aprovação e auditoria

Somente contas com a permissão Discord `Administrator` podem aprovar ou rejeitar pedidos, fechar tickets e registrar liberação de reserva. Cargo com nome Staff ou `staffRoleId` não concede acesso administrativo aos pedidos nem aos tickets privados.

A aprovação segue esta ordem:

1. Validar ticket, estado e administrador.
2. Confirmar que `#logs` está disponível.
3. Reservar a unidade semanal com um identificador determinístico baseado no ticket (exceto Mochila permanente).
4. Persistir a intenção da decisão.
5. Publicar ou localizar o marcador idempotente da decisão em `#logs`.
6. Somente depois da auditoria, marcar o pedido aprovado e iniciar a entrega pela Bridge.
7. Tentar publicar em `#compradores`; falha nessa etapa não reverte a aprovação nem bloqueia a entrega.

Se a publicação obrigatória em `#logs` falhar, o pedido permanece pendente e a entrega não começa. A reserva idempotente fica vinculada ao mesmo ticket para que uma repetição não consuma outra unidade. O estado da decisão e o administrador responsável ficam salvos; a reconciliação após reinício localiza/publica a auditoria antes de tornar a aprovação efetiva.

A rejeição não reserva estoque. Se houve uma aprovação interrompida depois da reserva, a rejeição só é concluída após o Supabase confirmar a liberação dessa reserva.

## Estoque semanal

- Cada kit normal possui limite de 10 unidades por semana, por servidor, com virada domingo às 00:00 no horário de Brasília.
- Reserva usa o RPC `reserve_asthen_weekly_kit_stock` e chave `(guild_id, request_id)`; repetir o mesmo pedido retorna a reserva existente em vez de incrementar o contador.
- Liberação usa `release_asthen_weekly_kit_stock`; o registro da reserva e o campo `released_at` impedem decrementar o estoque novamente.
- Mochila permanente não consome o limite semanal.
- Entrega em processamento, pendência de claim ou resultado não final não libera estoque automaticamente.
- O cancelamento exige ação manual administrativa e confirmação explícita do estado no Minecraft. O bot não confirma pagamentos Pix, não inicia estorno e não integra provedor de reembolso. A equipe trata eventual reembolso fora do bot.

O SQL e as tabelas existentes do Supabase são mantidos; não é necessário criar uma tabela paralela para a loja.

## Privacidade e ciclo de vida dos tickets

- Cada ticket novo libera acesso apenas ao proprietário e ao próprio bot. Administradores com a permissão Discord `Administrator` continuam podendo administrar todos os tickets.
- Cargos comuns, inclusive um cargo Staff configurado anteriormente, não recebem acesso aos tickets de terceiros.
- Na inicialização, tickets existentes são reconciliados para remover overwrites de cargos não administrativos e preservar somente proprietário, bot e negação padrão.
- Tickets de suporte podem ser abertos antes do registro Minecraft; tickets de compra exigem o registro.
- Fechar um ticket exige auditoria em `#logs` e exportação da transcrição.
- A transcrição é salva localmente e publicada em `#logs` antes da exclusão do canal. Se o histórico atingir o limite, o arquivo exceder o tamanho permitido, um anexo não puder ser baixado/enviado ou a publicação falhar, a transcrição é marcada como incompleta e o canal permanece aberto.
- O estado do ticket só passa a fechado depois que a exclusão do canal for confirmada pelo Discord. Falhas de permissão ou API deixam o ticket recuperável.
- Se um canal tiver sido removido externamente antes de uma nova tentativa, o registro antigo recebe um evento explícito `ticket_channel_missing` e a marca `transcriptUnavailable`; o bot não afirma que exportou uma transcrição.

## Recuperação da entrega

A Bridge usa request IDs persistidos no ticket. Quando o plugin fica indisponível, o pedido permanece aprovado, a reserva continua ocupada e o estado de entrega fica recuperável. A retomada usa o mesmo request ID; uma nova tentativa com outro ID só é criada em estados finais explicitamente permitidos. Respostas já persistidas pelo plugin são reconciliadas sem nova concessão.

## Verificação local

Execute `npm run verify` para validar sintaxe, definições dos comandos e toda a suíte de testes. A CI do GitHub executa essas mesmas etapas em cada atualização da PR.

### Recuperação e deduplicação de auditoria

Os marcadores de decisão, cancelamento, mochila já possuída e anúncio público são procurados com paginação do histórico do canal. Assim, uma mensagem antiga continua sendo reconhecida mesmo depois de mais de 100 mensagens novas. A reconciliação também revisa canais ainda existentes cujo ticket foi marcado como fechado por versões anteriores, para retirar permissões antigas de cargos comuns.
