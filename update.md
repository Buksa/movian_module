# Public Update module

Reusable updater module for Movian plugins.

## Что входит

Каталог `utils/update/` — самодостаточный модуль для plugin package:

```text
utils/update/
├── index.js       # public entrypoint
├── checker.js     # internal version/package checker
├── installer.js   # internal install and post-install flow
├── navigation.js  # internal Movian navigator adapter
└── log.js         # internal logger
```

Плагин должен включить весь каталог `utils/update/` в свой ZIP. Внешний код использует только `index.js`.

## Требования к manifest

Модуль читает стандартный Movian `Plugin.manifest`. Обязательны:

- `id` — идентификатор плагина;
- `version` — строгий формат `major.minor.patch`, например `3.2.25`;
- `downloadURL` — URL ZIP-пакета новой версии.

`title` необязателен. Если он указан, он используется в update prompt.

## Подключение

### 1. Entrypoint

В entrypoint плагина импортируйте модуль и вызовите `init()` после создания plugin settings:

```javascript
var updater = require('./utils/update/index');

/* After the plugin's normal settings/globalSettings setup. */
updater.init();
```

`init()` вызывается один раз. Он:

- регистрирует generic update settings;
- обрабатывает post-install return;
- не запускает network check сам по себе.

### 2. Start page

В start page того же плагина вызовите `checkOnOpen()`:

```javascript
var updater = require('../utils/update/index');

exports.show = function (page) {
    page.loading = true;

    // Build the page content here.
    page.loading = false;
    updater.checkOnOpen();
};
```

`checkOnOpen()` запускает отложенную background-проверку с persistent throttle. Одна и та же проверка не повторяется чаще установленного интервала.

## Поведение

- Новая версия при открытии start page показывает modal confirmation.
- `Ok` устанавливает загруженный ZIP-пакет.
- `Cancel` оставляет установленную версию без изменений.
- Manual action `Проверить обновления сейчас` использует тот же modal flow.
- При отсутствии новой версии автоматическая проверка ничего не показывает.
- Package сначала сохраняется в `Core.storagePath/store/updater_package.zip`, затем устанавливается из локального Movian URL.
- Поддерживаются POSIX `file:///`, Windows `file:///C:/...` и Movian `persistent:///` storage URLs.
- После reload модуль возвращает Movian в `page:home`.

Ошибки network, ZIP и manifest не приводят к установке неподходящего пакета. Remote manifest должен иметь тот же `id`, что и текущий plugin.

## Проверка

В этом repository запускаются public behavior tests:

```bash
node tests/update.test.js
```

Тесты загружают только public module и проверяют startup/opening lifecycle, manual install, platform storage URLs, manifest validation и post-install return.
