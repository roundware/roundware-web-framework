// ---------------------------------------------------------------------------
// Which speaker player a project uses, when it hasn't chosen one: its
// recording method decides. Looping projects get looping mode, a base speaker
// plus random others (configDefaults' listen.speaker.mode); the rest get
// classic — every speaker in earshot at once, louder nearer, as in v2 (the
// framework's classic_speakers.ts).
// ---------------------------------------------------------------------------

/** The speaker player looping projects get unless they choose one. */
export const LOOPING_SPEAKER_MODE = 'progressive-sync-basePlusMax5Random';

export function speakerModeFor(
	projectData: Record<string, any> | undefined,
	loopingMode: string = LOOPING_SPEAKER_MODE
): string {
	const chosen = projectData?.ui_config_json?.listen?.speaker?.mode;
	if (chosen) return chosen;
	return projectData?.recording_method === 'looping' ? loopingMode : 'classic';
}
