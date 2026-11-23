# Third-Party Notices

EDU Lab is licensed under the Apache License 2.0 (see [LICENSE](LICENSE)).

This file lists third-party material that is copied into the repository rather than installed as
an npm package. The npm packages bundled into the web app are listed with their license texts in
`licenses.txt`, which the web build generates next to `index.html` (see
`apps/web/vite.config.ts`). That file also includes this one, [NOTICE](NOTICE), and the font
licenses.

All of this material is served from the lab's own origin: the web app loads no fonts, icons,
images, sounds, or scripts from third-party servers.

## Open Roberta Lab

EDU Lab is a reimplementation of the Open Roberta Lab and follows its code base. The
material below is derived from it; the Open Roberta Lab's NOTICE is carried over in
[NOTICE](NOTICE).

- **Copyright:** The Open Roberta Project (Fraunhofer IAIS). The rights to the project are now
  held by Roberta Education gGmbH.
- **Source:** https://github.com/OpenRoberta/openroberta-lab and its Blockly fork
  https://github.com/OpenRoberta/blockly
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:**
  - `packages/platforms/assets/backgrounds/`: simulation backgrounds, from the Open Roberta Lab's
    `simBackgrounds`
  - `packages/platforms/assets/robot_views/`: robot views, from the Open Roberta Lab's robot
    images; `calliope.svg` and `calliope_v3.svg` come from `simBackgrounds/calliopeBackground.svg`
    and `calliopeV3Background.svg`, with touch areas for the pins and an ID for the logo added
  - `packages/i18n/src/locales/`: block texts and their translations, from the Blockly fork's
    `msg/js/<locale>.js` (extracted by `packages/i18n/scripts/extract_legacy_locales.ts`)
  - `packages/platforms/src/manifests/`: the hardware catalogues (connectors, their pins and
    ports, and the connections of each component type), from the Blockly fork's
    `blocks/robConfigDefinitions.js` and `blocks/robBrick.js` and the Open Roberta Lab's
    `configuration.toolbox.xml` files
  - `packages/core_ast/src/__tests__/fixtures/legacy_configurations/`: the default robot
    configurations, from the Open Roberta Lab's `configuration.default.xml` files
  - `packages/core_ast/src/__tests__/fixtures/legacy_programs/`: SPIKE programs, from the Open
    Roberta Lab's cross-compiler tests (`crossCompilerTests/robotSpecific/spikePybricks/`)
  - `packages/platforms/src/ev3_pictures.ts`: the predefined pictures of the EV3 display, from
    the Open Roberta Lab's `Ev3PythonVisitor.java`
  - `packages/platforms/src/predefined_images.ts`: the predefined 5×5 images, from the Open Roberta
    Lab's `PredefinedImage.java` (`RobotSpike`)
  - `packages/core_ast/src/visitors/codegens/pybricks_python.ts`: the Pybricks helper functions,
    from the Open Roberta Lab's `spikePybricks.methods.yml`
  - `packages/core_ast/src/visitors/codegens/python_robots.ts`: the Calliope mini V3 motor, servo
    and ultrasonic helper functions, from the Open Roberta Lab's `calliope.methods.yml`
  - Code throughout the repository that ports the Open Roberta Lab's behavior, such as block
    definitions, code generators, the simulation, and robot protocols. For example, the ev3dev
    Python generator (`packages/core_ast/src/visitors/codegens/ev3dev_python.ts`) ports the
    lab's `Ev3PythonVisitor.java`.
- **Changes:** the assets are adapted (e.g. resized, cleaned up, or given element IDs), the
  texts are partly reworded, and ported code is rewritten in TypeScript.

## Material Symbols Rounded

- **Author:** Google
- **Source:** https://fonts.google.com/icons (repository: https://github.com/google/material-design-icons)
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:** `apps/web/src/icons/icons.ts`, section "Material Symbols Rounded"
- **Changes:** none. The SVG path data is copied unchanged.

## Roboto and Roboto Condensed

- **Copyright:** 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)
- **Source:** Google Fonts (https://fonts.google.com/specimen/Roboto,
  https://fonts.google.com/specimen/Roboto+Condensed), downloaded as served by its stylesheet API
- **License:** SIL Open Font License 1.1, with its full text in
  `apps/web/src/assets/fonts/OFL-roboto.txt` and `OFL-roboto-condensed.txt`
- **Used in:** `apps/web/src/assets/fonts/`, declared in `fonts.css` there
- **Changes:** none. The WOFF2 files are the variable fonts that Google Fonts serves for the
  Latin and Latin Extended subsets.

## Blockly media

- **Author:** Google (Blockly)
- **Source:** the `media` directory of the `blockly` npm package (https://github.com/google/blockly)
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:** `apps/web/public/blockly/media/` (sounds, cursors, and sprites of the program editor)
- **Changes:** none.
