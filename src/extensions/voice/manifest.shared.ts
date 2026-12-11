/**
 * Manifest of the Voice extension: talking to the AI assistant. A
 * microphone button dictates a message, a button under an answer reads it
 * aloud, and voice mode does both by itself. Ships inside Studio and is
 * built only on the public `api.ai` (speech and chat). UI half only.
 */
export const voiceManifest = {
  name: 'voice',
  publisher: 'rosetta',
  displayName: 'Voice',
  description:
    'Dictate messages to the AI assistant and have its answers read aloud.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  renderer: 'renderer/index',
};
