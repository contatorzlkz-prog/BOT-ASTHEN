# ASTHEN BOT

**Discord e Minecraft trabalhando juntos.**

Atendimento privado, catálogo de kits Bedrock e entrega integrada ao **DiscordKitBridge** no servidor Paper.

<p>
  <img src="https://img.shields.io/badge/ASTHEN-2.25.13-555B63?style=flat-square" alt="ASTHEN BOT 2.25.13">
  <img src="https://img.shields.io/badge/Node.js-22%2B-555B63?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22 ou superior">
  <img src="https://img.shields.io/badge/discord.js-14.27.0-555B63?style=flat-square&logo=discord&logoColor=white" alt="discord.js 14.27.0">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/contatorzlkz-prog/BOT-ASTHEN/ci.yml?branch=main&style=flat-square&label=CI" alt="Status da CI">
  </a>
</p>

<p>
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/archive/refs/heads/main.zip">Baixar código-fonte</a> ·
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases">Versões publicadas</a> ·
  <a href="docs/GUIA.md">Guia de operação</a>
</p>

---

## Visão geral

O ASTHEN BOT conecta a loja do Discord ao servidor Minecraft. Os clientes consultam o catálogo e abrem atendimentos privados; administradores conferem pagamentos e gerenciam as etapas administrativas; o **Plugin-ASTHEN / DiscordKitBridge** mantém os kits reais e executa as entregas.

| Área | Funcionamento |
|---|---|
| Atendimento | Tickets privados por cliente, com acesso do proprietário e do bot. |
| Loja | Catálogo Bedrock sincronizado a partir dos kits do plugin. |
| Pagamentos | Conferência manual do comprovante por um administrador. |
| Estoque | Reserva semanal no Supabase no momento da aprovação. |
| Entregas | Fila persistente e comunicação autenticada com DiscordKitBridge. |

O plugin é a fonte oficial dos itens, identificadores, preços e disponibilidade dos kits. O Discord permite ajustar apenas a apresentação comercial de um kit sincronizado.

## Requisitos e instalação

- Node.js **22 ou superior**.
- Dependências registradas em `package-lock.json` (discord.js 14.27.0).

### Windows

1. Baixe e extraia o código-fonte.
2. Execute `INSTALAR.bat`.
3. Informe o token do bot e o Application ID.
4. Inicie com `INICIAR.bat`.

### Linux

Na pasta do projeto:

```bash
bash linux/setup-linux.sh
bash linux/start-linux.sh
```

Para a operação completa da loja, configure os canais do Discord, o Supabase e o DiscordKitBridge.

## Configuração manual do Discord

Os canais-base e as permissões gerais são responsabilidade do administrador do servidor. **Crie os canais e configure as permissões no Discord antes de iniciar a operação.** O bot localiza os canais pelos nomes normalizados, mas não cria canais-base, cargos ou regras globais de permissão.

| Canal | Obrigatório | Uso |
|---|---:|---|
| `#registro` | Sim | Painel para vincular o nick Minecraft. |
| `#atendimento` | Sim | Painel para abrir tickets de suporte. |
| `#kits` | Sim | Painel estático para abrir o catálogo Bedrock. |
| `#logs` | Sim | Logs e transcrições; restrinja manualmente a Administradores e ao bot. |
| `#compradores` | Opcional | Avisos públicos de compras confirmadas. |
| `#comandos-adm` | Para vídeos | Canal onde administradores usam `/videos publicar`. |
| `#vídeos-novos` | Para vídeos | Destino das publicações do TikTok. |

Crie também o cargo **Membro**. Configure manualmente `#registro` para que `@everyone` possa visualizar o painel e o cargo `Membro` não possa visualizar esse canal. Assim, depois que o bot atribuir `Membro`, o canal deixa de aparecer para aquele jogador. O bot não aplica essa regra global por conta própria.

O bot pode publicar ou localizar mensagens de painel dentro dos canais existentes. Isso não significa que ele crie os canais-base. Quando um cliente abre um atendimento ou pedido, o bot cria o **canal privado daquele ticket**, com acesso para o proprietário e o bot. Administradores conseguem visualizá-lo pela permissão nativa `Administrator` do Discord. Nenhum cargo Staff é usado ou necessário.

## Comandos atuais do Discord

Existem **quatro comandos de topo** e cinco subcomandos. Todos exigem a permissão **Administrator** no servidor; a mesma autorização é verificada quando o comando ou a interação é processado.

| Comando | Função |
|---|---|
| `/kit configurar` | Abre a interface para editar nome exibido, descrição e imagem dos kits recebidos do plugin. |
| `/videos publicar link:<URL> frame:<anexo opcional>` | Publica um link do TikTok em `#vídeos-novos`; deve ser usado em `#comandos-adm`. |
| `/backup status` | Lista backups e verifica a integridade. |
| `/backup criar` | Cria um backup manual. |
| `/minecraft status` | Mostra o estado da Bridge, plugin, fila, kits e Supabase. |

Não existem `/configurar`, `/outros`, comandos de Staff ou comandos para alterar permissões globais. Ações administrativas em botões, menus e modais — como aprovar/rejeitar compras, fechar tickets, liberar estoque, recuperar entregas e editar a loja — também exigem `Administrator`.

### Comando de prefixo

`+desregistrados` mostra uma prévia dos membros sem registro. `+desregistrados confirmar` executa a varredura em até 2 minutos. Funciona em qualquer canal e exige `Administrator`; também inclui administradores e o proprietário quando não registrados. Envia uma DM e remove somente o cargo `Membro` — não expulsa nem bane. Ative **Message Content Intent** no Discord Developer Portal e mantenha o cargo do bot acima de `Membro`.

## Registro Minecraft

O jogador abre o painel em `#registro`, informa o nick Minecraft, revisa os dados e confirma em **Confirmar e liberar acesso**. Depois de três segundos, o bot salva o vínculo, tenta atribuir `Membro` e sincroniza o apelido do Discord com o nick Minecraft. A loja usa o nick salvo.

O registro é armazenado em `payload.players` na tabela `public.asthen_bot_state` do Supabase e também no estado local. O bot precisa de **Server Members Intent**, **Gerenciar cargos** e **Gerenciar apelidos**; o cargo do bot deve estar acima de `Membro` e dos cargos dos jogadores que terão o apelido sincronizado.

Consulte [Registro Minecraft](docs/REGISTRO-MINECRAFT.md) para o passo a passo e os limites do fluxo.

## Loja e integração Minecraft

- A loja opera em **Bedrock**. O cliente não escolhe Java/Bedrock no fluxo atual de compra.
- Os kits vêm do DiscordKitBridge; crie e configure os kits no Minecraft.
- Não existe Kit Demonstração. Antes da primeira sincronização, o catálogo informa que ainda não há kits disponíveis.
- `/kit configurar` altera somente a apresentação do produto no Discord. Não altera os itens, preço oficial ou estado de venda do plugin.
- A prévia da loja não exibe a descrição comercial; mantém foto, preço, disponibilidade, estoque e quantidade de itens. O plugin ainda envia a contagem, não os nomes de cada item do kit.

O bot executa a Bridge localmente em `127.0.0.1:8787`. Como o ASTHEN BOT e o servidor Paper ficam no mesmo PC host, configure `bridge.poll.url` como `http://127.0.0.1:8787`: não é necessário Cloudflare Tunnel, Tailscale Funnel, domínio ou abertura de porta no roteador. O plugin atual permite HTTP para endereços locais/privados. `GET /healthz` verifica somente se a API HTTP está viva; não confirma sozinho que o plugin está conectado. `DKB_SECRET` no `.env` do bot precisa corresponder a `bridge.secret` no plugin.

Use [Integração BOT-ASTHEN ↔ DiscordKitBridge](docs/PLUGIN-INTEGRATION.md) para a conexão local. [Configuração de túneis HTTPS](docs/TUNNEL-SETUP.md) fica como alternativa opcional apenas para quando o plugin estiver em outra máquina/rede.

## Supabase

Em uma instalação nova, abra **Supabase → SQL Editor → New query** e execute [supabase/SETUP.sql](supabase/SETUP.sql). O arquivo cria ou atualiza as estruturas de estado e estoque semanal de que o bot precisa. Não execute scripts de versões antigas por cima sem consultar o guia atual.

Configuração local no `.env`:

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SECRET_KEY=sb_secret_SUA_CHAVE
SUPABASE_TABLE=asthen_bot_state
```

Nunca publique o `.env`, tokens, credenciais Supabase, `DKB_SECRET` ou arquivos de dados.

## Desenvolvimento e verificações

```bash
npm ci
npm run check
npm run check:commands
npm test
```

Atalho equivalente:

```bash
npm run verify
```

A suíte automatizada verifica sintaxe, estrutura dos comandos e testes Node. Ela não substitui um teste de entrega num servidor Paper real.

## Dados que devem ser preservados

Antes de atualizar, faça cópia de:

- `.env` — token Discord, `DKB_SECRET` e credenciais Supabase.
- `data/` — estado local, configurações, fila persistente e arquivos de recuperação.
- `backups/` — cópias de segurança locais, se existirem.

Substitua os arquivos do programa sem sobrescrever esses dados. Para detalhes de restauração e manutenção, consulte o [Guia de operação](docs/GUIA.md).

## Documentação

- [Guia operacional](docs/GUIA.md)
- [Registro Minecraft](docs/REGISTRO-MINECRAFT.md)
- [Integração do plugin](docs/PLUGIN-INTEGRATION.md)
- [Túneis HTTPS](docs/TUNNEL-SETUP.md)
- [Histórico de versões](CHANGELOG.md)
- [GitHub Actions](https://github.com/contatorzlkz-prog/BOT-ASTHEN/actions)

---

**ASTHEN BOT · 2.25.13**
