<p align="center">
  <img src="assets/coin-banner.svg" alt="COIN BOT — integração entre Discord e Minecraft Bedrock" width="100%">
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/v2.25.40/ASTHEN-BOT-v2.25.40.zip">
    <img src="assets/download-button.svg" width="264" height="52" alt="Baixar última versão publicada do COIN BOT">
  </a>
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/central-v2.25.46/BOT-ASTHEN-v1-v2.25.46-setup.exe">Baixar COIN BOT v1 para Windows</a>
</p>

<p align="center">
  <a href="docs/GUIA.md">Instalação e operação</a>
  &nbsp;&nbsp; <a href="docs/PLUGIN-INTEGRATION.md">Conexão Minecraft</a>
  &nbsp;&nbsp; <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/issues">Suporte</a>
</p>

## COIN BOT

Atendimento, loja de kits Bedrock, cupons de desconto e integração com Minecraft em um único bot Discord. O catálogo recebe os kits do **DiscordKitBridge** e mostra a lista diretamente num seletor na mensagem da loja: o cliente escolhe o kit e segue para Java ou Bedrock sem abrir uma segunda tela de catálogo. Tickets privados organizam pagamentos, suporte e histórico dos pedidos. Runtime atual: **2.25.40** — escolha explícita de plataforma, identificação Java/Bedrock e transcrições com retenção de histórico relevante.

A identidade visual COIN: grafite profundo, dourado metálico e amarelo de alto contraste, com tipografia forte e hierarquia direta.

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

## COIN BOT v1 para Windows

O COIN BOT v1 é um aplicativo desktop em **C# WPF/XAML com .NET Framework 4.8**. Usa controles nativos do Windows, barra de título redimensionável, ícones vetoriais, animações curtas e um menu de bandeja em grafite e dourado com o efeito de blur do compositor do Windows. Não usa Chromium, WebView ou WebGL.

A navegação reúne **Visão geral, Pedidos, Tickets, Desempenho, Atividade, Configurações e Atualizações**. A fila de tickets e pedidos vem do heartbeat do bot e, quando a versão local não publica o resumo, do `data/state.json`. As ações ficam ativas quando o processo é gerenciado pela Central e o Discord está conectado; aprovação e fechamento reutilizam as rotinas internas de estoque, entrega e transcrição.

O atualizador baixa o instalador para arquivo temporário, verifica o SHA-256 e só então o executa. Atualizar a cópia local não é bloqueado apenas porque outro computador está online. A atualização do bot exige que o processo local gerenciado esteja parado. `.env`, `data`, `backups`, plugins e logs são preservados.

O bot continua independente da Central. O `INICIAR.bat` permanece disponível para iniciar o mesmo `node.exe src/index.js` pelo CMD.

## Instalação no Windows

1. Baixe e execute o instalador **BOT-ASTHEN-v1-v2.25.46-setup.exe**.
2. Abra a Central e vincule a pasta local do COIN BOT, caso ainda não esteja vinculada.
3. Para que a Central mostre a fila de um host remoto, atualize também o COIN BOT desse host para **v2.25.32**.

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

O valor de `bridge.secret` precisa ser igual ao `DKB_SECRET` do `.env` do bot. Com os dois processos no mesmo computador, não é necessário túnel, domínio público nem abertura de porta no roteador. O `bridge.poll.url` de exemplo do plugin precisa ser substituído por `http://127.0.0.1:8787`; se continuar como `https://SEU-BOT.exemplo.com`, o plugin não inicia o polling.

Ao atualizar, preserve os arquivos `.env`, `data/` e `backups/`. Eles guardam credenciais, configurações, registros e a fila persistente.

## Componentes e referências

- **Bot:** [Node.js](https://nodejs.org/docs/latest/api/) · [discord.js 14.27](https://discord.js.org/docs/packages/discord.js/14.27.0)
- **Servidor e integração:** [PaperMC](https://docs.papermc.io/paper/) · [DiscordKitBridge](https://github.com/ElbsxS1/DiscordKitBridge)
- **Dados:** [Supabase Docs](https://supabase.com/docs) · [Discord Developer Portal](https://discord.com/developers/applications)

Guias mantidos neste repositório: [plugins locais](docs/PLUGINS.md), [operação e restauração](docs/GUIA.md), [registro Minecraft](docs/REGISTRO-MINECRAFT.md) e [configuração da Bridge](docs/PLUGIN-INTEGRATION.md).


<p align="center"><sub>COIN BOT · 2.25.40</sub></p>

















