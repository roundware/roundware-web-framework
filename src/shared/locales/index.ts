// ---------------------------------------------------------------------------
// The apps' own wording (server docs/017, phase 2): a catalogue per language
// and area, locales/<language>/<area>.json, each area an i18next namespace.
// English is complete and the fallback. Adding a language is adding a folder
// and its imports here. Shared by the web and native apps.
// ---------------------------------------------------------------------------

import de_boot from './de/boot.json';
import de_common from './de/common.json';
import de_dialogs from './de/dialogs.json';
import de_embed from './de/embed.json';
import de_help from './de/help.json';
import de_info from './de/info.json';
import de_intro from './de/intro.json';
import de_listen from './de/listen.json';
import de_looping from './de/looping.json';
import de_share from './de/share.json';
import de_speak from './de/speak.json';
import en_boot from './en/boot.json';
import en_common from './en/common.json';
import en_dialogs from './en/dialogs.json';
import en_embed from './en/embed.json';
import en_help from './en/help.json';
import en_info from './en/info.json';
import en_intro from './en/intro.json';
import en_listen from './en/listen.json';
import en_looping from './en/looping.json';
import en_share from './en/share.json';
import en_speak from './en/speak.json';
import es_boot from './es/boot.json';
import es_common from './es/common.json';
import es_dialogs from './es/dialogs.json';
import es_embed from './es/embed.json';
import es_help from './es/help.json';
import es_info from './es/info.json';
import es_intro from './es/intro.json';
import es_listen from './es/listen.json';
import es_looping from './es/looping.json';
import es_share from './es/share.json';
import es_speak from './es/speak.json';
import fr_boot from './fr/boot.json';
import fr_common from './fr/common.json';
import fr_dialogs from './fr/dialogs.json';
import fr_embed from './fr/embed.json';
import fr_help from './fr/help.json';
import fr_info from './fr/info.json';
import fr_intro from './fr/intro.json';
import fr_listen from './fr/listen.json';
import fr_looping from './fr/looping.json';
import fr_share from './fr/share.json';
import fr_speak from './fr/speak.json';
import zh_boot from './zh/boot.json';
import zh_common from './zh/common.json';
import zh_dialogs from './zh/dialogs.json';
import zh_embed from './zh/embed.json';
import zh_help from './zh/help.json';
import zh_info from './zh/info.json';
import zh_intro from './zh/intro.json';
import zh_listen from './zh/listen.json';
import zh_looping from './zh/looping.json';
import zh_share from './zh/share.json';
import zh_speak from './zh/speak.json';

export type Catalogue = Record<string, unknown>;

/** Every catalogue, by language, then area (namespace). */
export const resources: Record<string, Record<string, Catalogue>> = {
	de: { boot: de_boot, common: de_common, dialogs: de_dialogs, embed: de_embed, help: de_help, info: de_info, intro: de_intro, listen: de_listen, looping: de_looping, share: de_share, speak: de_speak },
	en: { boot: en_boot, common: en_common, dialogs: en_dialogs, embed: en_embed, help: en_help, info: en_info, intro: en_intro, listen: en_listen, looping: en_looping, share: en_share, speak: en_speak },
	es: { boot: es_boot, common: es_common, dialogs: es_dialogs, embed: es_embed, help: es_help, info: es_info, intro: es_intro, listen: es_listen, looping: es_looping, share: es_share, speak: es_speak },
	fr: { boot: fr_boot, common: fr_common, dialogs: fr_dialogs, embed: fr_embed, help: fr_help, info: fr_info, intro: fr_intro, listen: fr_listen, looping: fr_looping, share: fr_share, speak: fr_speak },
	zh: { boot: zh_boot, common: zh_common, dialogs: zh_dialogs, embed: zh_embed, help: zh_help, info: zh_info, intro: zh_intro, listen: zh_listen, looping: zh_looping, share: zh_share, speak: zh_speak },
};

/** The languages the wording comes in: a folder each. */
export const CATALOGUE_LANGUAGES = Object.keys(resources);

export const DEFAULT_NAMESPACE = 'common';
