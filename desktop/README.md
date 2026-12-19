# Central COIN

Aplicativo desktop nativo para Windows, escrito em **Rust + egui**. A interface não usa HTML, CSS, JavaScript, WebView, Electron, WPF ou .NET.

## Interface

- Identidade COIN MC em preto e amarelo-ouro.
- Símbolo de moeda circular em pixel art, desenhado nativamente.
- Painel dividido entre COIN BOT e servidor Minecraft.
- Monitoramento de RAM e CPU por processo e do uso geral do sistema.
- Detecção automática de processos locais, sem depender de internet.
- Páginas de visão geral, serviços, atividade e configurações.

## Integração local

A Central procura o COIN BOT nos diretórios conhecidos e permite selecionar outra pasta. O servidor Minecraft pode ser configurado selecionando uma pasta que contenha `bedrock_server.exe` ou `server.jar`.

Quando ambos estão na mesma máquina, a Central detecta os processos automaticamente. A Central só encerra processos iniciados por ela; processos externos são monitorados sem encerramento forçado.

Os dados de configuração ficam em `%LOCALAPPDATA%\COIN MC\central.json`. O pacote de bot é instalado em `%LOCALAPPDATA%\br.com.asthen.central\bot`, preservando os dados locais fora do pacote do aplicativo.

## Build

```powershell
cargo build --release --manifest-path desktop/coin-central/Cargo.toml
```

O workflow `.github/workflows/central-windows.yml` prepara o runtime do bot, compila a Central em Rust e gera o instalador Windows.
