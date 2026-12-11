# ASTHEN Central

Aplicativo desktop Windows em **C# WPF/XAML e .NET Framework 4.8**. A interface usa janela redimensionável, barra de título nativa personalizada, ícones vetoriais, transições curtas, menu de bandeja azul translúcido com blur do compositor do Windows e logs estruturados. Sem Chromium, WebView ou WebGL.

## Operação

- Visão geral do Discord, Minecraft Bedrock e Supabase.
- Gráficos do processo Node.js e métricas reais de tickets e pedidos.
- Lista de pedidos com aprovação/recusa e lista de suporte com fechamento e transcrição.
- Atividade organizada por horário, nível, origem e mensagem.
- Atualizações de app e bot separadas, com SHA-256 antes da instalação.

Os tickets vêm do heartbeat `asthen_runtime_presence`. Quando o processo local está gerenciado pela Central e uma versão antiga não publica o resumo, a Central pode usar `data/state.json`. Para acompanhar um host remoto, o ASTHEN BOT desse host precisa estar na versão 2.25.31 ou posterior.

As ações de aprovação/recusa/fechamento só ficam disponíveis quando o bot está gerenciado localmente pela Central e o Discord está conectado. Elas usam as rotinas internas do bot para manter estoque, entrega, logs e transcrição coerentes.

## Dados

A Central mantém `.env`, `data`, `backups`, plugins e logs na pasta do bot. O `INICIAR.bat` continua independente e pode iniciar o bot pelo CMD.

## Build

O workflow `.github/workflows/central-windows.yml` prepara o runtime Node.js e as dependências, compila `desktop/wpf/ASTHEN-CENTRAL-WPF.csproj`, cria o instalador Inno Setup e publica o SHA-256.

Para preparar localmente:

```powershell
node desktop/wpf/scripts/set-version.mjs
node desktop/wpf/scripts/prepare.mjs
msbuild desktop/wpf/ASTHEN-CENTRAL-WPF.csproj -restore /p:Configuration=Release /p:Platform=x64
```

O script sincroniza a versão a partir de `desktop/CENTRAL_VERSION.txt`. O app usa manifestos separados para atualizações da Central e do bot.
