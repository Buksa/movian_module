/* utils/update/index.js - Public Update module */
/* eslint-disable no-var */

var settings = require('movian/settings');
var popup = require('native/popup');
var navigation = require('./navigation');
var log = require('./log');
var checkerModule = require('./checker');
var installerModule = require('./installer');

var manifest = readManifest();
var config = {
    id: manifest.id || '',
    title: manifest.title || manifest.id || '',
    version: manifest.version || '',
    downloadUrl: manifest.downloadURL || '',
    storagePath: Core.storagePath
};
var checker = checkerModule.create(config);
var installer = installerModule.create(config);
var initialized = false;
var openCheckStartedThisRun = false;
var updateCheckInProgress = false;
var MANUAL_CHECK_MESSAGE = 'Проверка обновлений выполняется в фоновом режиме.';

function readManifest() {
    try {
        return typeof Plugin.manifest === 'string' ?
            JSON.parse(Plugin.manifest) : (Plugin.manifest || {});
    } catch (e) {
        log.e('[updater] Failed to parse plugin manifest: ' +
            (e && e.message ? e.message : e));
        return {};
    }
}

function isReady() {
    if (!config.id) {
        log.e('[updater] Plugin manifest id is empty');
        return false;
    }
    if (!checkerModule.isValidVersion(config.version)) {
        log.e('[updater] Plugin manifest version is invalid: ' + config.version);
        return false;
    }
    if (!config.downloadUrl) {
        log.d('[updater] Update disabled: downloadURL is empty');
        return false;
    }
    return true;
}

function runUpdateCheck(silent, allowInstall) {
    installer.checkAndOfferInstall(
        silent,
        allowInstall,
        checker.getRemoteVersion,
        checker.semverCompare,
        function () {
            updateCheckInProgress = false;
        }
    );
}

function startManualCheck() {
    if (updateCheckInProgress) return;
    updateCheckInProgress = true;

    setTimeout(function () {
        try {
            runUpdateCheck(false, true);
        } catch (e) {
            updateCheckInProgress = false;
            throw e;
        }
    }, 0);

    if (popup.message(MANUAL_CHECK_MESSAGE, true, false)) {
        navigation.openUrl('page:home');
    }
}

function createUI() {
    settings.createDivider('Обновления');
    settings.createBool(
        'check_updates',
        'Автоматически проверять обновления',
        checker.isAutoCheckEnabled(),
        function (value) {
            checker.setAutoCheckEnabled(value);
        }
    );
    settings.createAction(
        'check_updates_now',
        'Проверить обновления сейчас',
        function () {
            startManualCheck();
        }
    );
}

function checkOnOpen() {
    if (!initialized || openCheckStartedThisRun || !isReady()) return;
    openCheckStartedThisRun = true;

    if (!checker.isAutoCheckEnabled()) {
        log.d('[updater] Auto-check disabled by user preference');
        return;
    }

    if (!checker.shouldRunUpdateCheck()) return;

    checker.recordUpdateCheck();
    setTimeout(function () {
        if (updateCheckInProgress) return;
        updateCheckInProgress = true;
        try {
            runUpdateCheck(true, true);
        } catch (e) {
            updateCheckInProgress = false;
            throw e;
        }
    }, 1000);
}

/**
 * Connect the generic Update lifecycle to the current Movian plugin.
 * The module owns settings and post-install return. Update discovery starts
 * when the plugin start page is opened.
 */
function init() {
    if (initialized) return;
    initialized = true;

    installer.handlePostInstallRedirect();
    if (!isReady()) return;

    createUI();
}

module.exports = {
    init: init,
    checkOnOpen: checkOnOpen
};
