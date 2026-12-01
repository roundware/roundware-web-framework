import type { IConfig } from './configTypes';

// The project's merged config, for the few plain functions that run outside
// React (the speaker color helpers in utils/colors.ts). Each app sets it: at
// start with its local defaults, then with the project's merged config
// (mergeProjectConfig). They used to read the build-time config, so a
// project's own speaker colors never reached newly recorded speakers.
let active: IConfig | undefined;

export const setActiveConfig = (config: IConfig) => {
	active = config;
};

export const getActiveConfig = (): IConfig => {
	if (!active) throw new Error('Roundware: setActiveConfig was not called before the config was needed');
	return active;
};
