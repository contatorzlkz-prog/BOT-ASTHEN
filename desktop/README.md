# ASTHEN Central

Aplicativo desktop para Windows feito em **C# WPF/XAML e .NET Framework 4.8**. A interface é desenhada em XAML, com navegação desktop, ícones vetoriais, transições curtas e superfícies translúcidas leves. Não há HTML, Chromium, WebView ou WebGL.

## Gestão do bot

- Iniciar, reiniciar e encerrar o processo Node.js do bot sem abrir CMD.
- Ver o estado confirmado do Discord, Bridge Bedrock e Supabase.
- Acompanhar CPU, memória, servidores, fila de entregas e catálogo de kits.
- Ver tickets abertos e pedidos pendentes no painel.
- Aprovar/recusar pedidos e fechar tickets usando as mesmas rotinas do bot, incluindo reserva de estoque, entrega e transcrição.
- Consultar atividade, configurar a inicialização do Windows e atualizar bot/Central separadamente.

As ações de aprovação e fechamento ficam disponíveis quando o bot está conectado e é gerenciado pelo processo local desta Central. A presença compartilhada do Supabase permite acompanhar outro host, mas o controle remoto do processo desse host ainda não está disponível.

## Dados locais

A Central mantém `.env`, `data`, `backups`, plugins e logs na pasta original do bot. Ela usa o mesmo `node.exe src/index.js` que o `INICIAR.bat`; a Central é opcional e o bot permanece independente.

## Build

O workflow `.github/workflows/central-windows.yml` compila no runner Windows do GitHub Actions e publica `central-v<versão>` com instalador Inno Setup e SHA-256.

Para preparar localmente:

```powershell
node desktop/wpf/scripts/set-version.mjs
node desktop/wpf/scripts/prepare.mjs
msbuild desktop/wpf/ASTHEN-CENTRAL-WPF.csproj /p:Configuration=Release /p:Platform=x64
```

O script prepara Node.js e dependências de produção do bot antes de empacotar.

## Atualizações

A Central consulta manifestos separados para bot e aplicativo. O download é feito do repositório oficial `contatorzlkz-prog/BOT-ASTHEN` e validado por SHA-256 antes de instalar. A atualização do bot preserva os arquivos e dados de usuário.
