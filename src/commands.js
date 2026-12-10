import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

const administratorOnly = command => command.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

export const commandDefinitions = [
  administratorOnly(new SlashCommandBuilder()
    .setName('kit')
    .setDescription('Gerencia a apresentação dos kits sincronizados do Minecraft.')
    .addSubcommand(subcommand => subcommand
      .setName('configurar')
      .setDescription('Abre o painel para editar nome, descrição e imagem dos kits.'))),


  administratorOnly(new SlashCommandBuilder()
    .setName('cupom')
    .setDescription('Gerencia cupons e descontos da loja.')
    .addSubcommand(subcommand => subcommand
      .setName('criar')
      .setDescription('Cria um cupom percentual ou de valor fixo.')
      .addStringOption(option => option
        .setName('codigo')
        .setDescription('Código usado pelo cliente no checkout.')
        .setMinLength(3)
        .setMaxLength(24)
        .setRequired(true))
      .addStringOption(option => option
        .setName('tipo')
        .setDescription('Como o desconto será calculado.')
        .addChoices(
          { name: 'Percentual (%)', value: 'percent' },
          { name: 'Valor fixo (R$)', value: 'fixed' }
        )
        .setRequired(true))
      .addNumberOption(option => option
        .setName('valor')
        .setDescription('Percentual inteiro ou valor em reais.')
        .setMinValue(0.01)
        .setMaxValue(999999.99)
        .setRequired(true))
      .addStringOption(option => option
        .setName('validade')
        .setDescription('Fim da validade em ISO 8601 com fuso, opcional.')
        .setMaxLength(35)
        .setRequired(false))
      .addIntegerOption(option => option
        .setName('limite')
        .setDescription('Máximo de utilizações no servidor; vazio = ilimitado.')
        .setMinValue(1)
        .setMaxValue(1000000)
        .setRequired(false)))
    .addSubcommand(subcommand => subcommand
      .setName('listar')
      .setDescription('Lista os cupons e a quantidade de usos.'))
    .addSubcommand(subcommand => subcommand
      .setName('desativar')
      .setDescription('Desativa um cupom sem apagar o histórico.')
      .addStringOption(option => option
        .setName('codigo')
        .setDescription('Código do cupom.')
        .setMinLength(3)
        .setMaxLength(24)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('historico')
      .setDescription('Mostra quem utilizou um cupom.')
      .addStringOption(option => option
        .setName('codigo')
        .setDescription('Código do cupom.')
        .setMinLength(3)
        .setMaxLength(24)
        .setRequired(true)))),

  administratorOnly(new SlashCommandBuilder()
    .setName('videos')
    .setDescription('Publica vídeos nas novidades do ASTHEN.')
    .addSubcommand(subcommand => subcommand
      .setName('publicar')
      .setDescription('Publica um vídeo no canal de novidades.')
      .addStringOption(option => option
        .setName('link')
        .setDescription('Link completo do vídeo no TikTok.')
        .setMaxLength(2048)
        .setRequired(true))
      .addAttachmentOption(option => option
        .setName('frame')
        .setDescription('Imagem opcional para a capa da publicação.')
        .setRequired(false)))),

  administratorOnly(new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Consulta e cria cópias de segurança do ASTHEN.')
    .addSubcommand(subcommand => subcommand
      .setName('status')
      .setDescription('Lista os backups e verifica a integridade.'))
    .addSubcommand(subcommand => subcommand
      .setName('criar')
      .setDescription('Cria um backup manual agora.'))),

  administratorOnly(new SlashCommandBuilder()
    .setName('minecraft')
    .setDescription('Diagnóstico da integração com o servidor Minecraft.')
    .addSubcommand(subcommand => subcommand
      .setName('status')
      .setDescription('Verifica API, plugin, fila, kits e Supabase.')))
];
