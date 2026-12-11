# ASTHEN Central

Aplicativo desktop para Windows feito com Rust + Tauri v2. A interface fica embutida no executável; não há site, servidor HTTP local ou janela de navegador externa.

## O que a central gerencia

- Iniciar, reiniciar e encerrar o processo Node do bot sem abrir CMD.
- Estado do processo, RAM, CPU, conexão Discord e Bridge Bedrock.
- Histórico de eventos importantes, com filtro e limpeza local.
- Configurações do bot armazenadas no perfil do usuário.
- Plugins locais em `data/plugins`.
- Atualização da central consultando releases oficiais do GitHub e validando SHA-256.

O botão X oculta a janela na bandeja. A opção **Sair completamente** encerra a central e o processo gerenciado. A opção Parar solicita encerramento controlado ao bot e aguarda a sincronização; só força o encerramento ao ultrapassar o limite de segurança.

## Dados locais

A instalação usa a pasta de dados de aplicativo do usuário Windows. Credenciais, estado, plugins, backups e logs ficam separados dos arquivos do instalador e não são enviados ao GitHub.

O instalador empacota o runtime Node usado pelo bot, por isso não exige uma instalação Node adicional para executar o ASTHEN BOT pela central.

## Build

O workflow `.github/workflows/central-windows.yml` compila no runner Windows do GitHub Actions e publica uma release `central-v<versão>` com instalador NSIS e SHA-256. O workflow usa Node 26, Rust stable/MSVC e WebView2 do Windows.

Para preparar a interface localmente:

```powershell
node desktop/scripts/set-version.mjs
node desktop/src-tauri/scripts/prepare.mjs
cd desktop/src-tauri
cargo tauri build --bundles nsis
```

O script prepara os recursos do bot e as dependências de produção antes de empacotar.

## Atualizações

A central consulta releases com prefixo `central-v`. A instalação é baixada somente do repositório oficial `contatorzlkz-prog/BOT-ASTHEN`, verifica o arquivo SHA-256 e então inicia o instalador silenciosamente. O update da central carrega a versão correspondente do bot e preserva o arquivo `.env`, os dados, plugins e backups do usuário.

A atualização ainda não utiliza assinatura Tauri própria; o pacote é protegido neste fluxo por HTTPS e comparação SHA-256 com o arquivo publicado na mesma release. Para distribuição pública em larga escala, o próximo passo é configurar assinatura de código Windows e proteção contra falsificação do manifesto da release.


## Interface e credenciais

A versão 2.25.26 separa a navegação em Visão geral, Atualizações, Atividade e Configurações. A área de atualizações compara o pacote do bot e o instalador da Central de forma independente.

As Configurações leem o `.env` diretamente da pasta vinculada. A interface mostra apenas se os requisitos de Discord, Supabase e Bridge foram encontrados; tokens e chaves não são retornados para o frontend. O botão **Abrir .env** abre o arquivo local no Bloco de Notas. Não é necessário digitar novamente credenciais que já estão salvas.


## Presença, desempenho e inicialização

A Central consulta primeiro o heartbeat local e, quando necessário, a presença privada do Supabase. Assim, outra instalação com o mesmo projeto Supabase consegue mostrar o bot como online sem identificar quem o iniciou. A presença remota expira automaticamente quando o processo deixa de enviar heartbeat.

O painel não varre todos os processos do Windows nem redesenha gráficos continuamente. A atualização periódica ocorre em intervalos maiores; os controles de parar e reiniciar só atuam quando o processo está sob gerenciamento desta instalação.

Em Configurações, **Iniciar com o Windows** registra a Central no início de sessão do usuário. A entrada pode ser desativada pelo próprio aplicativo ou no Gerenciador de Tarefas > Aplicativos de Inicialização.

O runtime do bot é preparado no processo de build e distribuído junto do instalador. A primeira instalação copia Node.js e dependências já resolvidas para a pasta local do bot; as atualizações mostram etapas de download, verificação, extração, backup e preparação. Credenciais, dados, plugins e backups permanecem locais.


Build de distribuição 2.25.26: o instalador é produzido com o runtime Node.js e as dependências de produção do bot já preparados dentro de `resources/bot`. A presença entre instalações usa a tabela privada `asthen_runtime_presence` no Supabase e o estado expira quando os heartbeats param.
