# Integração — BOT-ASTHEN 2.25.32 + DiscordKitBridge

Este é o procedimento atual para a Bridge incluída no BOT-ASTHEN 2.25.32 e o DiscordKitBridge. Os procedimentos de versões antigas ficam separados no fim do documento.

## 1. Arquitetura atual

- O BOT-ASTHEN executa a Bridge Node.js incluída em `bot-integration/asthen-bridge.js`.
- A API da Bridge escuta, por padrão, em `127.0.0.1:8787`.
- O DiscordKitBridge roda no Paper e faz conexões de saída para consultar o bot (modo `poll`).
- O plugin envia a lista de kits e os resultados de entrega ao bot.
- O Supabase mantém o snapshot do bot e as reservas semanais da loja.

**Não copie uma Bridge antiga para dentro do bot.** O código atual já está neste repositório e é iniciado pelo próprio ASTHEN BOT. O bot exige Node.js 22 ou superior.

### Requisitos do plugin

O código atual do DiscordKitBridge usa Paper 26.3 e Java 25. Para entregar kits Bedrock, mantenha Geyser e Floodgate instalados e funcionando. O plugin verifica a plataforma pelo Floodgate; não confie apenas em prefixos de nick.

## 2. Segredo compartilhado

1. Inicie o ASTHEN BOT. Quando `DKB_SECRET` ainda não existe, ele gera um segredo forte e o grava no `.env`.
2. Abra o `.env` no computador do bot e copie o valor de `DKB_SECRET`.
3. No servidor Paper, coloque exatamente o mesmo valor em `bridge.secret` no arquivo `plugins/DiscordKitBridge/config.yml`, ou configure a variável de ambiente `DKB_SECRET` no processo do servidor.
4. Nunca publique nem envie o segredo por Discord, prints, issues ou repositórios.

O segredo precisa continuar igual nos dois lados. Preserve o `.env` ao atualizar o bot; não gere uma chave nova sem atualizar também a configuração do plugin.

## 3. Configuração do DiscordKitBridge

O modo recomendado é `poll`: o servidor Paper não precisa abrir uma porta de entrada para o bot. No `config.yml` do plugin, confira estes campos:

```yaml
bridge:
  enabled: true
  mode: "poll"
  secret: "MESMO_VALOR_DE_DKB_SECRET"
  poll:
    url: "http://127.0.0.1:8787"
    interval-seconds: 3
    max-per-poll: 5
    connect-timeout: 10
    http-timeout: 35
    long-poll:
      enabled: true
      wait-seconds: 20
```

Com o bot e o servidor Paper na mesma máquina, use a URL local `http://127.0.0.1:8787`, sem acrescentar `/plugin/v1` e sem barra final. O plugin atual permite HTTP para loopback e endereços privados; por isso, este cenário não precisa de túnel, HTTPS público ou porta aberta no roteador. Se os dois processos estiverem em máquinas diferentes, use o IP privado do PC do bot e limite o firewall à rede local; para redes distintas, consulte [TUNNEL-SETUP.md](TUNNEL-SETUP.md).

No código atual do plugin, `long-poll.enabled` é habilitado por padrão. A consulta usa `wait-seconds: 20`; o bot aceita `wait_ms` até 25.000 ms. O `http-timeout` precisa ser maior que o tempo de espera; 35 segundos é a configuração recomendada. `connect-timeout: 10` limita o estabelecimento da conexão.

O bot e o servidor Paper precisam permanecer online. Para a instalação no mesmo PC host, não inicie nenhum túnel: a conexão loopback é direta. O túnel HTTPS é somente uma alternativa para quando o plugin precisar alcançar o bot por outra rede.

## Diagnóstico quando a loja não recebe kits

1. No mesmo PC host, confirme `bridge.enabled: true`, `bridge.mode: "poll"` e `bridge.poll.url: "http://127.0.0.1:8787"`. O endereço `https://SEU-BOT.exemplo.com` é apenas um placeholder; o plugin não inicia o polling enquanto ele permanecer assim.
2. Confirme que `bridge.secret` no arquivo `plugins/DiscordKitBridge/config.yml` é exatamente o `DKB_SECRET` no `.env` do bot. Não envie essa chave por Discord ou prints.
3. Reinicie/recarregue o plugin com `/dk reload` e consulte `/minecraft status` no bot.
4. Se o status mostrar **Autenticação recusada**, o plugin alcançou a API, mas o segredo está diferente. Se mostrar **Aguardando primeiro contato**, o Paper ainda não alcançou a Bridge: confira URL, processo do bot, porta e se os dois programas estão no mesmo computador.
5. Quando o plugin envia a lista, o bot grava primeiro em `data/state.json` e depois espera a confirmação do snapshot `asthen_bot_state` no Supabase. Falhas temporárias em um servidor Discord são repetidas; um erro do Supabase aparece no log `[Asthen Supabase]`.

O endpoint público `/healthz` confirma apenas que a API está viva; ele não confirma que o plugin autenticou ou enviou a lista de kits.

## 4. Kits e loja Bedrock

**O DiscordKitBridge é a origem oficial dos kits.** Cadastre os kits no Minecraft e configure preço/ativação no plugin. O plugin envia a lista completa ao bot por `POST /plugin/v1/kits`; o catálogo do Discord mostra apenas os produtos reais recebidos.

Comandos do plugin usados na operação:
- `/dk create <nome>`: cadastra a Shulker Box segurada como kit.
- `/dk price <nome> <valor>`: define o preço no plugin.
- `/dk enable <nome>` e `/dk disable <nome>`: ativa ou desativa a venda.
- `/dk claim`: permite ao jogador receber uma entrega que ficou pendente por inventário cheio.
- `/dk pending`: permite aos administradores do plugin inspecionar entregas que precisam de atenção, conforme a permissão do plugin.

Novas compras feitas na loja do BOT-ASTHEN são **Bedrock**. Não há seletor de Java/Bedrock no fluxo atual do Discord. Pedidos antigos já enfileirados preservam o payload/plataforma original durante recuperação; isso não altera a regra das novas compras.

No Discord, `/kit configurar` altera apenas o nome comercial, a descrição e a imagem do produto sincronizado. Não cria kit nem altera os itens, preço oficial ou disponibilidade do plugin. Não existem comandos atuais do bot `/kit listar` ou `/kit editar`.

**Não existe Kit Demonstração.** Antes da primeira sincronização, o catálogo fica sem kits reais e informa que ainda não há produtos disponíveis.

### Jogador offline e inventário cheio

No `config.yml` atual do plugin:
- `kits.require-online: true` é o padrão; o jogador precisa estar online para a entrega.
- `delivery.pending-if-inventory-full: true` é o padrão; se a Shulker Box não couber, o kit completo pode ficar pendente em vez de ser parcialmente entregue.
- O jogador pode usar `/dk claim` para receber a pendência depois de liberar espaço. A entrada no servidor também pode disparar a tentativa de entrega conforme os listeners/configuração instalados.

Para permitir que uma compra seja registrada quando o jogador estiver offline, altere `kits.require-online` para `false` conscientemente. Isso é uma escolha de configuração do plugin, não o padrão atual.

## 5. Contrato HTTP da Bridge atual

As rotas do protocolo do plugin exigem autenticação:

```http
Authorization: Bearer <DKB_SECRET>
```

A única exceção é o endpoint público `GET /healthz` (e o alias legado `GET /health`): ele responde somente `{"status":"ok"}`, sem expor segredos, kits, fila, tickets ou jogadores. A consulta não atualiza o horário de último contato autenticado do plugin; portanto, confirma apenas que a API HTTP está viva e **não prova que o plugin Minecraft está conectado**.

| Método e rota | Uso atual |
|---|---|
| `GET /healthz` | Liveness HTTP pública, sem autenticação; não confirma conexão do plugin. |
| `GET /plugin/v1/pull?limit=5&wait_ms=20000` | Plugin busca pedidos. `wait_ms` é opcional; com long polling, a Bridge aguarda até chegar um pedido ou o prazo terminar. |
| `POST /plugin/v1/result` | Plugin envia o resultado final da entrega. |
| `POST /plugin/v1/kits` | Plugin envia a lista sincronizada de kits, com nome, estado, quantidade de itens e dados de preço/venda. |
| `POST /plugin/v1/events` | Plugin envia uma atualização posterior, como `KIT_PENDING → KIT_DELIVERED`. |

A Bridge responde:
- `200` com a lista de pedidos quando há solicitações disponíveis;
- `204` quando a espera termina sem pedidos — isso é normal, não é falha;
- `200 {"success":true}` quando um resultado/evento foi aceito e persistido.

Para eventos, `event_id` deve ser determinístico no formato `<request_id>:<status>`. O endpoint legado `POST /plugin/v1/delivery-update` também é aceito pela Bridge para compatibilidade com versões antigas do plugin; novas integrações devem usar `/plugin/v1/events`.

A Bridge aplica autenticação, validação de payload, limite de requisições e persistência da fila. Ela não executa comandos arbitrários do Minecraft.

## 6. Fila, idempotência e recuperação

A fila do bot fica em `data/bridge-queue.json`. Preserve a pasta `data/` durante atualizações. Depois de um reinício, solicitações ainda não concluídas voltam a ser disponibilizadas com o mesmo `request_id`.

- Repetir o mesmo `request_id` não deve criar uma segunda entrega.
- Timeout de comunicação não prova que a entrega falhou. A solicitação original permanece persistida e o bot pode reutilizar seu identificador.
- `KIT_PENDING` representa uma entrega pendente no servidor; não crie outro pedido apenas porque o jogador ainda não retirou a caixa.
- Quando o plugin confirmar a retirada posterior, ele envia o evento `KIT_DELIVERED` com o identificador do pedido original.
- Falhas finais devem ser tratadas pela revisão do ticket. Uma nova tentativa com outro ID só deve ocorrer quando o resultado anterior permitir isso com segurança.

### Mochila permanente

O produto Mochila é um fluxo especial integrado ao plugin AsthenBackpack. Quando o plugin informa `ALREADY_OWNED`, o bot registra o pedido como cancelado e comunica a necessidade de conferência/reembolso manual. O bot não executa estorno Pix.

## 7. Supabase do BOT-ASTHEN

Execute [supabase/SETUP.sql](../supabase/SETUP.sql) no SQL Editor do projeto Supabase. O script configura:
- `asthen_bot_state`: snapshot do estado do bot;
- `asthen_bot_weekly_stock`: contadores de estoque semanal;
- `asthen_bot_stock_reservations`: reservas por pedido, com marcação de liberação;
- funções de reserva e liberação idempotentes.

O registro Minecraft fica em `payload.players` dentro do snapshot `asthen_bot_state`. Não crie uma tabela separada de kits ou jogadores para esta versão.

A reserva semanal ocorre quando um administrador aprova a compra no Discord, não quando o cliente abre o catálogo ou cria o ticket. A operação de liberação é usada no fluxo de cancelamento/estorno e é idempotente.

## 8. Procedimentos legados — não usar em instalações atuais

Esta seção preserva contexto para servidores que ainda executam versões antigas; não representa a configuração recomendada para BOT-ASTHEN 2.25.32 + DiscordKitBridge.

### Plugin 1.2.0: polling tradicional

O plugin 1.2.0 fazia consultas periódicas sem o parâmetro `wait_ms`, normalmente a cada três segundos. Esse modo continua compatível com a Bridge, mas gera consultas vazias repetidas. Não é a configuração preferida para o plugin 1.6.0.

### Plugin 1.3.0: adoção inicial de Long Polling e eventos

A versão 1.3.0 introduziu `wait_ms` e a rota de eventos para a atualização posterior de pendências. Esses conceitos fazem parte da integração atual, mas o procedimento de atualização e o prompt daquele lançamento são históricos. Não aplique o prompt 1.3.0 sobre uma instalação 1.6.0 sem comparar as versões primeiro.

As instruções antigas de copiar `asthen-bridge.js` para o plugin ou para uma instalação do bot também são legadas. A Bridge oficial já vem no repositório BOT-ASTHEN.

### Comandos de versões antigas do bot

Referências a `/kit listar`, `/kit editar`, `/configurar` e `/outros` descrevem versões anteriores e não são comandos do BOT-ASTHEN 2.25.13. Use [GUIA.md](GUIA.md) para os comandos atuais.

## 9. Checklist da instalação atual

- [ ] O BOT-ASTHEN está na versão 2.25.13 e usa Node.js 22+.
- [ ] O DiscordKitBridge instalado é 1.6.0, com Paper/Java compatíveis.
- [ ] O bot e o plugin usam o mesmo `DKB_SECRET`.
- [ ] No mesmo PC host, `bridge.poll.url` é `http://127.0.0.1:8787`; use HTTPS/túnel somente se o plugin estiver em outra rede.
- [ ] `long-poll.enabled` está habilitado e `http-timeout` é maior que `wait-seconds`.
- [ ] O plugin envia os kits reais e o catálogo não depende de Kit Demonstração.
- [ ] Uma compra de teste Bedrock aprovada chega ao servidor e o resultado aparece no ticket.
- [ ] Os testes de Shulker Box, Floodgate e inventário são feitos num Paper real; a suíte Node do bot não comprova esses comportamentos dentro do jogo.
