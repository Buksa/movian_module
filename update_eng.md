# Public Update module

Reusable updater module for Movian plugins.

## Contents

The `utils/update/` directory is a self-contained module shipped inside a plugin package:

```text
utils/update/
├── index.js       # public entrypoint
├── checker.js     # internal version/package checker
├── installer.js   # internal install and post-install flow
├── navigation.js  # internal Movian navigator adapter
└── log.js         # internal logger
```

Copy the complete `utils/update/` directory into the plugin ZIP. Plugin code should use only `index.js`.

## Manifest requirements

The module reads the standard Movian `Plugin.manifest`. Required fields:

- `id` — the plugin identifier;
- `version` — strict `major.minor.patch`, for example `3.2.25`;
- `downloadURL` — the URL of the newer plugin ZIP package.

`title` is optional. When present, it is included in the update prompt.

## Integration

### 1. Entrypoint

Import the module and call `init()` after the plugin has initialized its settings:

```javascript
var updater = require('./utils/update/index');

/* After the plugin's normal settings/globalSettings setup. */
updater.init();
```

Call `init()` once. It:

- registers generic update settings;
- handles the post-install return;
- does not start a network check by itself.

### 2. Start page

Call `checkOnOpen()` from the plugin start page:

```javascript
var updater = require('../utils/update/index');

exports.show = function (page) {
    page.loading = true;

    // Build the page content here.
    page.loading = false;
    updater.checkOnOpen();
};
```

`checkOnOpen()` starts a deferred background check with persistent throttling. The same plugin is not checked more often than the configured interval.

## Behavior

- A newer version found while opening the start page shows a modal confirmation.
- `Ok` installs the downloaded ZIP package.
- `Cancel` leaves the installed version unchanged.
- The manual `Check now` action uses the same modal installation flow.
- An automatic check with no newer version is silent.
- The package is first saved to `Core.storagePath/store/updater_package.zip`, then installed from a local Movian URL.
- POSIX `file:///`, Windows `file:///C:/...`, and Movian `persistent:///` storage URLs are supported.
- After reload, the module returns Movian to `page:home`.

Network, ZIP, and manifest failures do not install an unsuitable package. The remote manifest must have the same `id` as the current plugin.

## Verification

Run the public behavior tests in this repository:

```bash
node tests/update.test.js
```

The tests load only the public module and cover opening/manual lifecycle, modal installation, platform storage URLs, manifest validation, and post-install return.
