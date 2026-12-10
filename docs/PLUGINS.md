# Plugins locais do ASTHEN BOT

A central permite instalar módulos próprios em:

`%LOCALAPPDATA%\br.com.asthen.central\data\plugins\`

Cada plugin fica em uma pasta com o mesmo ID declarado no manifesto:

```text
data/
└─ plugins/
   └─ exemplo/
      ├─ plugin.json
      └─ index.js
```

## Manifesto

`plugin.json`:

```json
{
  "id": "exemplo",
  "name": "Meu plugin",
  "version": "1.0.0",
  "description": "Uma extensão local para o ASTHEN.",
  "main": "index.js",
  "enabled": false
}
```

O ID deve usar letras, números, ponto, hífen ou sublinhado e corresponder ao nome da pasta. O arquivo de entrada deve permanecer dentro da pasta do plugin.

## Entrada do plugin

`index.js`:

```js
export async function setup({ client, discord, logger, dataDir, manifest }) {
  logger.info('Plugin ' + manifest.name + ' iniciado.');

  client.on('ready', () => {
    logger.info('Plugin conectado ao Discord.');
  });
}
```

A função `setup(context)` recebe:

- `client`: cliente conectado do discord.js.
- `discord`: API do discord.js instalada pelo próprio bot.
- `logger`: console para avisos e erros.
- `dataDir`: pasta persistente do plugin.
- `manifest`: ID, nome e versão declarados.

A central lista plugins com manifesto válido e permite habilitar/desabilitar cada um. A mudança entra em vigor no próximo início do bot. Um plugin desativado não é importado.

## Segurança

Plugins não são isolados em sandbox. Um módulo ativo executa código Node.js com as permissões do processo do bot e pode acessar arquivos, rede, credenciais e o cliente Discord. Instale somente código que você e seu sócio revisaram e confiam. Não coloque tokens em manifests, logs ou commits. A central não baixa plugins automaticamente de terceiros.
