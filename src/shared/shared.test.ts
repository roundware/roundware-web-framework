import { fetchBootConfig } from "./bootConfig";
import { configDefaults, ConfigProject } from "./configDefaults";
import { resolveFlow } from "./flows";
import { mergeProjectConfig } from "./mergeConfig";
import { LOOPING_SPEAKER_MODE, speakerModeFor } from "./speakerMode";

const project: ConfigProject = { apiUrl: "https://api.test/api/3", serverUrl: "https://api.test/", id: 7 };

describe("configDefaults", () => {
  it("takes the app's server and project", () => {
    const c = configDefaults(project);
    expect(c.project.apiUrl).toBe(project.apiUrl);
    expect(c.project.id).toBe(7);
    expect(c.listen.speaker.mode).toBe(LOOPING_SPEAKER_MODE);
  });

  it("gives each call its own copy", () => {
    const a = configDefaults(project);
    a.listen.speaker.loopFractions!.push(9);
    expect(configDefaults(project).listen.speaker.loopFractions).not.toContain(9);
  });
});

describe("speakerModeFor", () => {
  it("uses the project's choice, else looping or classic by recording method", () => {
    expect(speakerModeFor({ ui_config_json: { listen: { speaker: { mode: "x" } } } })).toBe("x");
    expect(speakerModeFor({ recording_method: "looping" })).toBe(LOOPING_SPEAKER_MODE);
    expect(speakerModeFor({ recording_method: "looping" }, "y")).toBe("y");
    expect(speakerModeFor({ recording_method: "standard" })).toBe("classic");
  });
});

describe("mergeProjectConfig", () => {
  const local = configDefaults(project);

  it("is the local config before the project loads", () => {
    const { config, serverConfig } = mergeProjectConfig(local, undefined);
    expect(config.listen.speaker.mode).toBe(local.listen.speaker.mode);
    expect(serverConfig).toBeNull();
  });

  it("replaces arrays whole, rather than by index", () => {
    const { config } = mergeProjectConfig(local, {
      ui_config_json: { listen: { speaker: { loopFractions: [1, 1] } } },
    });
    expect(config.listen.speaker.loopFractions).toEqual([1, 1]);
  });

  it("lets the project's columns win over ui_config_json", () => {
    const { config } = mergeProjectConfig(local, {
      recording_method: "looping",
      ui_config_json: { speak: { recordingMethod: "standard" } },
    });
    expect(config.speak.recordingMethod).toBe("looping");
    expect(config.speak.uploadAsSpeaker).toBe(true);
  });

  it("gives standard projects the classic player", () => {
    const { config } = mergeProjectConfig(local, { recording_method: "standard" });
    expect(config.listen.speaker.mode).toBe("classic");
  });

  it("reads the old leaf name", () => {
    const { config } = mergeProjectConfig(local, { speaker_shape: "beechLeaf" });
    expect(config.speak.speakerShape).toBe("leaf");
  });

  it("leaves the local config as it was", () => {
    const before = JSON.stringify(local);
    mergeProjectConfig(local, { recording_method: "looping", ui_config_json: { listen: { autoplay: true } } });
    expect(JSON.stringify(local)).toBe(before);
  });
});

describe("resolveFlow", () => {
  it("opens on the splash, then the map, by default", () => {
    const f = resolveFlow(undefined, {});
    expect(f.kind).toBe("both");
    expect(f.first).toBe("splash");
    expect(f.afterSplash).toBe("listen");
  });

  it("opens on Home only when both Listen and Speak are on", () => {
    expect(resolveFlow({ splash: false, opening: "home" }, {}).first).toBe("home");
    expect(resolveFlow({ splash: false, opening: "home" }, { speak_enabled: false }).first).toBe("listen");
  });

  it("always shows the splash for record only, then goes to Speak", () => {
    const f = resolveFlow({ splash: false, opening: "listen" }, { listen_enabled: false });
    expect(f.kind).toBe("recordOnly");
    expect(f.first).toBe("splash");
    expect(f.afterSplash).toBe("speak");
  });

  it("offers neither another recording nor sharing after a looping take", () => {
    const f = resolveFlow(undefined, { recording_method: "looping" });
    expect(f.afterSubmit.makeAnother).toBe(false);
    expect(f.afterSubmit.share).toBe(false);
  });
});

describe("fetchBootConfig", () => {
  const ok = { status: "ok" };
  let calls: string[];

  beforeEach(() => {
    calls = [];
    (global as any).fetch = jest.fn(async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ok };
    });
  });

  it("asks by web address, with the visitor's languages", async () => {
    await fetchBootConfig("https://api.test/api/3/", { hostname: "a.roundware.app" }, "es-MX,es");
    expect(calls[0]).toBe("https://api.test/api/3/config/?hostname=a.roundware.app&lang=es-MX%2Ces");
  });

  it("asks for a preview with its token", async () => {
    await fetchBootConfig(project.apiUrl, { preview: true, projectId: 7, token: "t k" });
    expect(calls[0]).toBe("https://api.test/api/3/config/?preview=1&token=t+k&project_id=7");
  });

  it("asks by project id", async () => {
    await fetchBootConfig(project.apiUrl, { projectId: 7 });
    expect(calls[0]).toBe("https://api.test/api/3/config/?project_id=7");
  });

  it("asks for a project's test site", async () => {
    await fetchBootConfig(project.apiUrl, { projectId: 7, site: "test" });
    expect(calls[0]).toBe("https://api.test/api/3/config/?project_id=7&site=test");
  });

  it("throws when the server says no", async () => {
    (global as any).fetch = jest.fn(async () => ({ ok: false, status: 404 }));
    await expect(fetchBootConfig(project.apiUrl, { projectId: 7 })).rejects.toThrow("404");
  });
});

describe("resolveLook", () => {
  const { resolveLook, modeFor, colorsFor, contrast } = require("./theme/palette");

  it("is the Roundware default without a theme", () => {
    const look = resolveLook(undefined);
    expect(look.primary).toBe("#5B8ED6");
    expect(look.secondary).toBe("#15233A");
    expect(look.fontFamily).toBe("Inria Sans");
    expect(look.onBackdrop).toBe("#ffffff");
    expect(look.text.primary).toBe("#ffffff");
    expect(look.dark).toBe(true);
    expect(look.buttonRadius).toBe(12);
    expect(look.splashDarkening).toBe(0.55);
  });

  it("takes the project's colors, style and darkening", () => {
    const look = resolveLook({
      palette: { primary: "#ffee00", secondary: "#f4f4f4" },
      style: { buttons: "pill", corners: "square", splashDarkening: "20" },
    });
    expect(look.onPrimary).toBe("#212121");
    expect(look.onBackdrop).toBe("#212121");
    expect(look.dark).toBe(false);
    expect(look.buttonRadius).toBe(999);
    expect(look.cornerRadius).toBe(0);
    expect(look.splashDarkening).toBe(0.2);
  });

  it("uses one rule for automatic text: a mid gray gets white", () => {
    const c = colorsFor({ primary: "#5B8ED6", secondary: "#808080" }, null);
    expect(c.onSecondary).toBe("#ffffff");
    expect(c.dark).toBe(true);
  });

  it("keeps a chosen text color in the project's own colors", () => {
    const c = colorsFor({ primary: "#5B8ED6", secondary: "#15233A", onSecondary: "#f0e6d2", onPrimary: "#15233A" }, null);
    expect(c.onSecondary).toBe("#f0e6d2");
    expect(c.onPrimary).toBe("#15233A");
  });

  it("drops a chosen text color in a worked-out mode where it doesn't read", () => {
    // Light text on the default navy; light mode makes the base near-white.
    const c = colorsFor({ primary: "#5B8ED6", secondary: "#15233A", onSecondary: "#f0e6d2" }, "light");
    expect(c.dark).toBe(false);
    expect(c.onSecondary).toBe("#212121");
  });

  it("uses the accent on the base only where it stands out", () => {
    const reads = colorsFor({ primary: "#5B8ED6", secondary: "#15233A" }, null);
    expect(reads.accentOnBase).toBe("#5B8ED6");
    const vanishes = colorsFor({ primary: "#1d2b45", secondary: "#15233A" }, null);
    expect(vanishes.accentOnBase).toBe("#ffffff");
  });

  it("works out light mode from dark colors, the accent still standing out", () => {
    const look = resolveLook(undefined, "light");
    expect(look.dark).toBe(false);
    expect(contrast(look.primary, look.secondary)).toBeGreaterThanOrEqual(3);
  });

  it("follows the device only when the project says auto", () => {
    expect(modeFor("auto", true)).toBe("dark");
    expect(modeFor("auto", false)).toBe("light");
    expect(modeFor("colors", true)).toBeNull();
    expect(modeFor(undefined, true)).toBeNull();
    expect(modeFor("dark", false)).toBe("dark");
  });
});

describe("role colors", () => {
  const { resolveRole } = require("./theme/roleColors");
  const palette = { primary: "#5B8ED6", secondary: "#15233A" };

  it("turns role names into the colors in use", () => {
    expect(resolveRole("accent", palette)).toBe("#5B8ED6");
    expect(resolveRole("base/25", palette)).toBe("#15233A40");
    expect(resolveRole("text", palette)).toBe("#ffffff");
    expect(resolveRole("text", { ...palette, onSecondary: "#f0e6d2" })).toBe("#f0e6d2");
    expect(resolveRole("#123456", palette)).toBe("#123456");
  });

  it("still reads the names saved before 2026-12-04", () => {
    expect(resolveRole("brand", palette)).toBe("#5B8ED6");
    expect(resolveRole("backdrop", palette)).toBe("#15233A");
    expect(resolveRole("card", palette)).toBe("#ffffff");
  });
});
