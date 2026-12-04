# RoundwareJS

## Introduction

[Roundware](http://roundware.org/) is a location-based contributory audio platform. This framework provides a JavaScript SDK for interacting with the [Roundware Server API](https://github.com/roundware/roundware-server). The goal is to enable the creation of browser-based contributory audio and audio augmented reality applications. The library is written in ES6 but is built to run in all modern browsers that support HTML5 audio.

<aside class="warning">
This is currently alpha software; the code is in flux!
</aside>

## Working on it with the web app (v3)

The framework is developed beside the web app (`roundware-web-app-v3`),
which depends on it as `link:../roundware-web-framework` — this folder,
built. Keep the two checked out side by side.

```bash
pnpm install
pnpm run build:main        # dist/, which the app's link reads
pnpm run build:main --watch      # rebuild on every change while working
pnpm test
```

The branch is `v3-updates`. The web app's CI checks it out next to the
app and builds it, so **push the framework before an app change that
needs it**. The npm package (`0.13.1-beta.4`) predates v3: don't switch the
app to it (`use-published-framework`) until a v3 version is published.

## What goes where

The framework is used by two apps, the web app (`roundware-web-app-v3`)
and the native app (`roundware-native-app`), each with its own screens
(server docs/042). It has three parts, each with its own entry point:

| Part | Folder | Imported as | What it is |
|---|---|---|---|
| The core | `src/` (all but the two below) | `roundware-web-framework` | How Roundware behaves: the API client, sessions and listen events, the mixer, playlist and track states, speakers and looping, recording and upload |
| Native platform | `src/native` | `roundware-web-framework/dist/native` | The core's audio and location on React Native, from modules the app passes in |
| Shared app code | `src/shared` | `roundware-web-framework/dist/shared` | What both apps agree on: the config (defaults, types, the project merge), the boot config, which screens a project has, listening and speak-tag rules, colors and speaker looks, and the wording in every language |

Each app keeps its own screens: its components, layout and styling.

Two rules keep the parts apart:

- **The core never imports from `src/shared`.** How Roundware plays,
  records and talks to the server doesn't depend on any app's settings.
  (`src/shared` may use the core's types.)
- **`src/shared` has no UI:** no React, no MUI, no `window` or `document`.
  It's plain TypeScript, so the web app and the native app can both use
  it.

Where a change goes:

- **How Roundware behaves** goes in the core. For example, Skip and Replay:
  how the mixer moves between recordings.
- **A setting, a rule or wording both apps share** goes in `src/shared`.
  For example, `ui.mapHeader` and its default, or the label "Skip to next
  recording".
- **How a screen looks** goes in the app. For example, the web app's
  `MapHeader.tsx`.

A new setting for one app's screens still gets its default and type in
`src/shared`, so there's one config for both apps. Push the framework
before the app change that reads it.

(The samples below describe the v2 API and are out of date.)

## Code Samples

```html
<html>
  <body>
    <script type="text/javascript" src="https://unpkg.com/roundware-web-framework@0.9.0-alpha/dist/roundware.umd.min.js"></script>
    <script>
      var roundwareServerUrl = "http://localhost:8888/api/2";
      var roundwareProjectId = 1;

      var roundware = new Roundware({ serverUrl: roundwareServerUrl, projectId: roundwareProjectId });

      function handleListening(streamURL) {
        var streamPlayer = $("#streamplayer");
        var audioSource  = $("#audiosource");
        var pauseButton  = $("#pause");

        console.info("Starting to listen to " + streamURL);
        audioSource.prop("src",streamURL);

        streamPlayer.trigger("load");
        streamPlayer.trigger("play");

        pauseButton.click(function() {
          console.info("pausing");
          streamPlayer.trigger("pause");
        }).show();
      };

      $(function startApp() {
        roundware.start().then(handleListening);
      });
    </script>

    <audio id="streamplayer" style="border: solid 1px black;">
      <source id="audiosource" type="audio/mp3"></source>
    </audio>

    <button id="pause""display: none;">Pause</button>
  </body>
</html>
```

## TypeScript

You can use TypeScript interfaces by prefixing the class name with `I`
Example:

```ts
import { IRoundware } from "roundware-web-framework/types";

const roundware: IRoundware = new Roundware(options);
```

## Installation

> Node

```bash
npm install roundware-web-framework
```

> Browser

- See [Roundware Web Demo](https://github.com/subelsky/roundware_web_demo) for an example of using Roundware inside of an application

## Contributor Workflow

```bash
npm run build
npm run test                                    # execute Jest test
```

See [HOW_TO_CONTRIBUTE.md](HOW_TO_CONTRIBUTE.md) for further details.

## Resources

- [Code of Conduct](https://github.com/roundware/roundware-web-framework/blob/master/CODE_OF_CONDUCT.md)
- [Documentation](https://roundware.github.io/roundware-web-framework/)
- [Demo Site](https://github.com/subelsky/roundware_web_demo/) (and also check out [examples])
- [Roundware Terminology](http://roundware.org/docs/terminology/index.html)
- [Source Code](https://github.com/roundware/roundware-web-framework/)
- [npm package](https://www.npmjs.com/package/roundware-web-framework)
- [CI Build](https://travis-ci.org/roundware/roundware-web-framework)
- TODO figure out how to display code coverage report

## References

- [How to Write an Open Source JavaScript Library](https://github.com/sarbbottam/write-an-open-source-js-lib#creating-the-library-and-adding-dependencies): a lot of the initial project setup was adapted from this tutorial.

## Development

See [HOW_TO_CONTRIBUTE](HOW_TO_CONTRIBUTE.md).

## Pieces of Flair

[![Build Status](https://travis-ci.org/roundware/roundware-web-framework.svg?branch=master)](https://travis-ci.org/roundware/roundware-web-framework)

## Copyright and License

By Mike Subelsky and other authors. See [COPYRIGHT.txt](COPYRIGHT.txt) and [LICENSE.txt](LICENSE.txt) for more details.
