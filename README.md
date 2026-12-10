<p align="center">
  <img src="assets/asthen-banner.png" alt="ASTHEN BOT — integração entre Discord e Minecraft Bedrock" width="100%">
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/v2.25.22/ASTHEN-BOT-v2.25.22.zip">
    <img src="assets/download-button.svg" width="264" height="52" alt="Baixar ASTHEN BOT 2.25.22">
  </a>
</p>

<p align="center">
  <a href="https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/central-v2.25.22/ASTHEN-CENTRAL-v2.25.22-setup.exe">Baixar ASTHEN Central para Windows</a>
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
      <br><sub>Registro Minecraft, auditoria, backups e permissões administrativas.</sub>
    </td>
  </tr>
</table>

## Comandos do Discord

Os comandos abaixo exigem a permissão nativa **Administrator**. O bot também verifica essa permissão ao executar a ação.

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

### Verificação de jogadores

| Comando | O que faz |
|---|---|
| `+desregistrados` | Mostra uma prévia dos membros sem registro Minecraft confirmado. Não altera cargos. |
| `+desregistrados confirmar` | Confirma a prévia do mesmo administrador, válida por dois minutos. Envia uma DM e remove somente o cargo `Membro` de quem não possui registro confirmado. Não expulsa nem bane. |

O comando com prefixo exige **Message Content Intent** ativado no Discord Developer Portal. A permissão **Administrator** também protege a gestão de cupons, as aprovações de pedidos, o fechamento de tickets, a liberação de estoque e a recuperação de entregas. Não existe cargo Staff.

## ASTHEN Central para Windows

A central é um aplicativo desktop nativo baseado em Rust/Tauri, não um site. Ela abre em uma janela própria, pode ficar na bandeja do Windows, inicia o processo do bot sem mostrar CMD e reúne monitoramento, logs, configurações, plugins e atualização da central pelo GitHub. O runtime Node.js é incluído no instalador; não é necessário instalar Node separadamente para executar o bot pela central.

Credenciais e dados ficam no perfil local do Windows. O instalador e as atualizações preservam `.env`, `data/`, plugins e backups. A atualização do bot pode ser aplicada ao instalar a nova central; não altere os arquivos de runtime manualmente.

## Instalação no Windows

1. Instale [Node.js 22 ou superior](https://nodejs.org/en/download/).
2. Baixe o ZIP pelo botão acima e extraia a pasta.
3. Execute `INSTALAR.bat` e informe o token do bot e o Application ID.
4. Complete o `.env` com as credenciais do Supabase e o segredo da Bridge.
5. Inicie com `INICIAR.bat`.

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

<p align="center"><sub>ASTHEN BOT · 2.25.21</sub></p>
