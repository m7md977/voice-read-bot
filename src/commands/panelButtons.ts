import { ButtonInteraction } from 'discord.js';
import { voiceReadManager } from '../services/voice/VoiceReadManager';
import { PANEL_BUTTONS } from '../services/voice/panel';
import { requireSession } from './shared';

export async function handlePanelButton(interaction: ButtonInteraction): Promise<void> {
  if (!Object.values<string>(PANEL_BUTTONS).includes(interaction.customId) || !interaction.guild) return;

  // A panel left over from before a restart, or from an earlier channel
  if (!voiceReadManager.findSessionByTextChannel(interaction.guild.id, interaction.channelId)) {
    await interaction.update({ content: '⏹️ Reading has ended. Use `/read` to start again.', embeds: [], components: [] });
    return;
  }

  const session = await requireSession(interaction);
  if (!session) return;

  switch (interaction.customId) {
    case PANEL_BUTTONS.pause: session.pause(); break;
    case PANEL_BUTTONS.resume: session.resume(); break;
    case PANEL_BUTTONS.skip: session.skipCurrent(); break;
    case PANEL_BUTTONS.clear: session.clearQueue(); break;
    case PANEL_BUTTONS.stop:
      await interaction.deferUpdate();
      voiceReadManager.endSession(session);
      return;
  }
  await interaction.update(session.renderPanel());
}
