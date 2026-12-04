import type { DbtProjectParticipant } from '../../../../extensionApi/dbt';

/**
 * The extensions that keep files of their own in dbt projects (the Rosetta
 * CLI extension: `rosetta/main.conf`), in the order they were added.
 */
const participants: DbtProjectParticipant[] = [];

export const addProjectParticipant = (
  participant: DbtProjectParticipant,
): { dispose: () => void } => {
  participants.push(participant);
  return {
    dispose: () => {
      const index = participants.indexOf(participant);
      if (index >= 0) participants.splice(index, 1);
    },
  };
};

export const listProjectParticipants =
  (): ReadonlyArray<DbtProjectParticipant> => participants;

/** Runs `step` for every participant, one after the other. */
export const eachParticipant = async (
  step: (participant: DbtProjectParticipant) => Promise<unknown> | undefined,
): Promise<void> => {
  // One after the other: they write into the same project folder.
  // eslint-disable-next-line no-restricted-syntax
  for (const participant of participants) {
    // eslint-disable-next-line no-await-in-loop
    await step(participant);
  }
};
