import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';

export const PANEL_BUTTONS = {
  pause: 'read:pause',
  resume: 'read:resume',
  skip: 'read:skip',
  clear: 'read:clear',
  stop: 'read:stop'
} as const;

export interface PanelState {
  voiceChannelId: string;
  currentText: string | null;
  queueSize: number;
  isPaused: boolean;
}

export function buildPanel(state: PanelState) {
  const text = state.currentText;
  const preview = text && text.length > 300 ? `${text.slice(0, 297)}…` : text;

  const embed = new EmbedBuilder()
    .setColor(state.isPaused ? 0xffaa00 : 0x2db466)
    .setTitle(state.isPaused ? '⏸️ Paused' : '🔊 Reading this channel')
    .setDescription(
      `In <#${state.voiceChannelId}>\n\n` +
      (state.isPaused ? 'New messages are not read while paused.' : preview ?? 'Send a message here and I will read it aloud.')
    );
  if (state.queueSize > 0) embed.setFooter({ text: `${state.queueSize} waiting` });

  const button = (id: string, label: string, emoji: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);

  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    state.isPaused
      ? button(PANEL_BUTTONS.resume, 'Resume', '▶️', ButtonStyle.Success)
      : button(PANEL_BUTTONS.pause, 'Pause', '⏸️'),
    button(PANEL_BUTTONS.skip, 'Skip', '⏭️'),
    button(PANEL_BUTTONS.clear, 'Clear waiting', '🗑️'),
    button(PANEL_BUTTONS.stop, 'Stop', '⏹️', ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [buttons] };
}
