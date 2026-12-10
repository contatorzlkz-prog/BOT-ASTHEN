# Arquivo de prompts históricos do Plugin-ASTHEN

> **Material de desenvolvimento arquivado.** Os prompts deste diretório registram propostas para as versões 1.3.0 e 1.3.1 do plugin, escritas quando o BOT-ASTHEN estava nas versões 2.15.0/2.16.0. Não são manuais operacionais atuais e não devem ser aplicados literalmente a instalações recentes.

## Referência atual

- **BOT-ASTHEN atual:** 2.25.13, Node.js 22+, discord.js 14.27.0.
- **DiscordKitBridge:** 1.6.0 (referência conferida no pom.xml e nos recursos do repositório).
- **Integração atual:** [docs/PLUGIN-INTEGRATION.md](../docs/PLUGIN-INTEGRATION.md).
- **Operação atual do bot:** [docs/GUIA.md](../docs/GUIA.md).

Consulte os documentos atuais antes de alterar qualquer projeto. Em especial, não use comandos antigos do bot, não copie uma Bridge antiga e não trate requisitos históricos do prompt como funcionalidades presentes.

## Arquivos deste diretório

- [Plugin-ASTHEN 1.3.0 — correções e integração](PLUGIN-ASTHEN-1.3.0-CORRECOES.md)
- [Plugin-ASTHEN 1.3.1 — persistência e Bridge](PLUGIN-ASTHEN-1.3.1-PERSISTENCE-AND-BRIDGE.md)

## Regras para reaproveitamento histórico

1. Confirme as versões e leia os dois repositórios antes de reutilizar qualquer trecho.
2. Use branch e Pull Request; preserve a branch principal.
3. Nunca compartilhe tokens, `DKB_SECRET`, chaves Pix, credenciais Supabase ou dados privados.
4. Não copie a Bridge antiga para dentro do BOT-ASTHEN. A implementação oficial está em `bot-integration/asthen-bridge.js`.
5. Não declare testes Paper, Geyser/Floodgate ou Discord real sem executar esses ambientes.

## Repositórios

- [BOT-ASTHEN](https://github.com/contatorzlkz-prog/BOT-ASTHEN)
- [DiscordKitBridge](https://github.com/ElbsxS1/DiscordKitBridge)
