# ASTHEN BOT

Bot de Discord do ASTHEN, com atendimento, registro de jogadores e integração com a loja do Minecraft Bedrock.

[Baixar ASTHEN BOT 2.25.13](https://github.com/contatorzlkz-prog/BOT-ASTHEN/releases/download/v2.25.13/ASTHEN-BOT-v2.25.13.zip) · [Instalação](docs/GUIA.md) · [Integração Minecraft](docs/PLUGIN-INTEGRATION.md) · [Suporte](https://github.com/contatorzlkz-prog/BOT-ASTHEN/issues)

## O que o bot faz

- Gerencia tickets privados e gera transcrições HTML.
- Sincroniza kits do Minecraft Bedrock por meio do DiscordKitBridge.
- Registra jogadores e mantém os dados do bot no Supabase.

## Comandos

Os comandos administrativos exigem a permissão nativa **Administrator** do Discord.

| Comando | Função |
|---|---|
| `/kit configurar` | Altera o nome exibido, a descrição e a imagem de um kit sincronizado. Não altera os itens, o preço oficial nem a disponibilidade no Minecraft. |
| `/videos publicar link:<URL> frame:<imagem>` | Publica um vídeo do TikTok em `#vídeos-novos`. A imagem de capa é opcional. |
| `/backup status` | Lista os backups e verifica a integridade dos arquivos. |
| `/backup criar` | Cria um backup manual. |
| `/minecraft status` | Mostra o estado da API/Bridge, o último contato do plugin, a fila de entregas, os kits sincronizados e o Supabase. |
| `+desregistrados` | Mostra uma prévia de membros sem registro Minecraft confirmado. Não altera cargos. |
| `+desregistrados confirmar` | Confirma a prévia do mesmo administrador, válida por dois minutos. Envia uma DM e remove somente o cargo `Membro` dos membros sem registro confirmado. Não expulsa nem bane. |

O comando `+desregistrados` exige **Message Content Intent** no Discord Developer Portal. A permissão **Administrator** também protege as ações administrativas dos botões e menus. Não existe cargo Staff.

## Instalação no Windows

1. Instale [Node.js 22 ou superior](https://nodejs.org/en/download/).
2. Baixe e extraia o ZIP.
3. Execute `INSTALAR.bat` e informe o token do bot e o Application ID.
4. Configure o arquivo `.env` com os dados do Supabase e o segredo da Bridge.
5. Inicie com `INICIAR.bat`.

### Bot e Minecraft no mesmo computador

No arquivo `plugins/DiscordKitBridge/config.yml`, use o endereço local:

```yaml
bridge:
  enabled: true
  mode: "poll"
  secret: "MESMO_DKB_SECRET_DO_BOT"
  poll:
    url: "http://127.0.0.1:8787"
```

O valor de `bridge.secret` precisa ser igual ao `DKB_SECRET` do `.env` do bot. Quando os dois processos rodam no mesmo computador, não é necessário túnel, domínio público ou abertura de porta no roteador.

Ao atualizar, preserve `.env`, `data/` e `backups/`.

## Tecnologias e documentação

[Node.js](https://nodejs.org/docs/latest/api/) · [discord.js](https://discord.js.org/) · [PaperMC](https://docs.papermc.io/paper/) · [DiscordKitBridge](https://github.com/ElbsxS1/DiscordKitBridge) · [Supabase](https://supabase.com/docs) · [Discord Developer Portal](https://discord.com/developers/applications)

- [Guia de instalação, operação e restauração](docs/GUIA.md)
- [Registro Minecraft](docs/REGISTRO-MINECRAFT.md)
- [Configuração da Bridge](docs/PLUGIN-INTEGRATION.md)

**Nota de desenvolvimento:** Claude foi utilizado exclusivamente como apoio pontual para identificar e corrigir bugs.
