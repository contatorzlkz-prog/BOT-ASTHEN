<p align="center">
  <img src="assets/asthen-banner.png" alt="ASTHEN BOT — integração entre Discord e Minecraft Bedrock" width="100%">
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/v2.25.30/ASTHEN-BOT-v2.25.30.zip">
    <img src="assets/download-button.svg" width="264" height="52" alt="Baixar última versão publicada do ASTHEN BOT">
  </a>
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/central-v2.25.32/ASTHEN-CENTRAL-v2.25.32-setup.exe">Baixar ASTHEN Central para Windows</a>
</p>

<p align="center">
  <a href="docs/GUIA.md">Instalação e operação</a>
  &nbsp;&nbsp; <a href="docs/PLUGIN-INTEGRATION.md">Conexão Minecraft</a>
  &nbsp;&nbsp; <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/issues">Suporte</a>
</p>

## ASTHEN BOT

Atendimento, loja de kits Bedrock, cupons de desconto e integração com Minecraft em um único bot Discord. O catálogo recebe os kits do **DiscordKitBridge**, enquanto tickets privados organizam pagamentos, suporte e histórico dos pedidos.

A identidade visual usa grafite, roxo ASTHEN e tons frios discretos, sem efeitos chamativos.

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="assets/icon-ticket.gif" width="32" height="32" alt="">
      <br><strong>Atendimento</strong>
      <br><sub>Tickets privados, histórico cronológico e transcrições HTML.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="assets/icon-bedrock.gif" width="32" height="32" alt="">
      <br><strong>Loja Bedrock</strong>
      <br><sub>Kits reais do plugin, estoque semanal e entrega integrada.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="assets/icon-shield.gif" width="32" height="32" alt="">
      <br><strong>Controle</strong>
      <br><sub>Nick Minecraft, backups e permissões administrativas.</sub>
    </td>
  </tr>
</table>

## Comandos do Discord

Os comandos administrativos abaixo exigem a permissão nativa **Administrator**.

| Comando | O que faz |
|---|---|
| `/kit configurar` | Abre o painel para alterar o nome exibido, a descrição e a imagem dos kits que já chegaram do plugin. Não modifica itens, preço oficial ou disponibilidade no Minecraft. |
| `/videos publicar link:<URL> frame:<imagem>` | Publica um vídeo do TikTok em `#vídeos-novos`. Use em `#comandos-adm`; a imagem de capa é opcional. |
| `/backup status` | Lista os backups disponíveis e verifica a integridade dos arquivos. |
| `/backup criar` | Cria um backup manual do estado do bot. |
| `/minecraft status` | Exibe o estado da API/Bridge, último contato do plugin, fila de entregas, kits sincronizados e Supabase. |
| `/cupom criar codigo:<código> tipo:<percent/fixed> valor:<valor> [validade] [limite]` | Cria desconto percentual ou fixo em reais, com validade e limite opcionais. |
| `/cupom listar` | Lista os cupons do servidor, estado e utilizações. |
| `/cupom desativar codigo:<código>` | Desativa um cupom sem apagar o histórico. |
| `/cupom historico codigo:<código>` | Mostra quem utilizou o cupom, o desconto, a data e o ticket. |

O bot não gerencia cargos de jogadores. Informar o nick Minecraft é opcional para entrar e jogar. Ele será solicitado somente ao finalizar o primeiro pedido de pagamento, salvo no perfil e reutilizado nas próximas compras. O nick também identifica a entrega no ticket.

## ASTHEN Central para Windows

A ASTHEN Central é um aplicativo desktop em **C# WPF/XAML com .NET Framework 4.8**. A interface usa controles nativos, geometrias vetoriais, animações curtas e materiais translúcidos leves. Não usa Chromium, WebView ou WebGL, e não precisa de uma placa gráfica moderna.

A navegação reúne **Visão geral, Pedidos, Tickets, Desempenho, Atividade, Configurações e Atualizações**. O dashboard mostra o estado confirmado do Discord, Minecraft Bedrock e Supabase, gráficos de CPU/RAM do processo Node.js, tickets abertos, pedidos pendentes e tickets abertos no dia. A fila permite abrir o canal no Discord, aprovar/recusar pedidos e fechar tickets de suporte.

**As ações de pedidos e tickets só ficam ativas quando o bot foi iniciado por esta Central neste computador e o Discord está conectado.** Elas reutilizam as rotinas internas do bot para reserva de estoque, entrega, recusa e arquivamento. Quando a Central apenas acompanha o heartbeat de outro computador pelo Supabase, o painel remoto fica em leitura; o controle remoto do processo do host ainda não está habilitado.

**O bot não depende da Central.** O `INICIAR.bat` continua funcionando sozinho pelo CMD. O aplicativo inicia o mesmo `node.exe src/index.js` em segundo plano, usando o modo gerenciado por stdin. Ambos compartilham a pasta do bot, `data/`, `backups/`, plugins e o mesmo `.env`.

O instalador inclui Node.js e dependências para o host sem Node global. Na instalação, a Central preserva `.env`, `data/`, `backups/`, plugins e logs. A versão da Central é independente da versão do bot; cada uma tem seu próprio manifesto e verificação SHA-256.

## Instalação no Windows

1. Baixe e execute o instalador **ASTHEN-CENTRAL-v2.25.32-setup.exe**.
2. Abra a Central. O runtime local do bot é preparado automaticamente, preservando os dados existentes.
3. A Central reconhece as credenciais do `.env`; use **Abrir .env** em Configurações para editar o arquivo.
4. Clique em **Iniciar** para executar o bot em segundo plano. Fechar a janela minimiza para a bandeja; use **Sair** no menu da bandeja para fechar a Central e parar o processo gerenciado.

### Bot e Minecraft no mesmo PC host

Use a conexão local no `plugins/DiscordKitBridge/config.yml`:

```yaml
bridge:
  enabled: true
  mode: "poll"
  secret: "MESMO_DKB_SECRET_DO_BOT"
  poll:
    url: "http://127.0.0.1:8787"
```

O valor de `bridge.secret` precisa ser igual ao `DKB_SECRET` do `.env` do bot. Com os dois processos no mesmo computador, não é necessário túnel, domínio público nem abertura de porta no roteador.

Ao atualizar, preserve os arquivos `.env`, `data/` e `backups/`. Eles guardam credenciais, configurações, registros e a fila persistente.

## Componentes e referências

- **Bot:** [Node.js](https://nodejs.org/docs/latest/api/) · [discord.js 14.27](https://discord.js.org/docs/packages/discord.js/14.27.0)
- **Servidor e integração:** [PaperMC](https://docs.papermc.io/paper/) · [DiscordKitBridge](https://github.com/ElbsxS1/DiscordKitBridge)
- **Dados:** [Supabase Docs](https://supabase.com/docs) · [Discord Developer Portal](https://discord.com/developers/applications)

Guias mantidos neste repositório: [plugins locais](docs/PLUGINS.md), [operação e restauração](docs/GUIA.md), [registro Minecraft](docs/REGISTRO-MINECRAFT.md) e [configuração da Bridge](docs/PLUGIN-INTEGRATION.md).

**Nota de desenvolvimento:** Claude foi utilizado exclusivamente como apoio pontual para identificar e corrigir bugs.

<p align="center"><sub>ASTHEN BOT · 2.25.30</sub></p>





