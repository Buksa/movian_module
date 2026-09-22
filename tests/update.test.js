'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var ROOT = path.resolve(__dirname, '..');

function loadModule(filename, mocks, globals) {
    var source = fs.readFileSync(filename, 'utf8');
    var module = { exports: {} };
    var sandbox = {
        module: module,
        exports: module.exports,
        require: function (id) {
            if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
            throw new Error('Unexpected require: ' + id);
        },
        console: console,
        Buffer: Buffer,
        Date: Date,
        JSON: JSON,
        setTimeout: setTimeout,
        clearTimeout: clearTimeout,
        Core: { storagePath: '/tmp/test-storage' }
    };
    Object.keys(globals || {}).forEach(function (key) { sandbox[key] = globals[key]; });
    vm.runInNewContext(source, sandbox, { filename: filename });
    return module.exports;
}

function createHarness(options) {
    options = options || {};
    var readFileSyncCalls = [];
    var writeFileSyncCalls = [];
    var messageCalls = [];
    var notifyCalls = [];
    var settingsFields = {};
    var scheduledCallbacks = [];
    var openUrls = [];
    var openSearchUrls = [];
    var remoteCallbacks = [];
    var unlinkCalls = [];

    var constants = {
        id: options.id || 'HDRezka',
        title: options.title || 'HDRezka',
        version: options.version || '1.0.0',
        downloadURL: options.downloadUrl === undefined ?
            'https://example.com/plugin.zip' : options.downloadUrl
    };
    var core = { storagePath: options.storagePath || '/tmp/test-storage' };

    function defaultReadFile(p) {
        if (p.indexOf('remote_plugin') !== -1) {
            return Buffer.from(JSON.stringify(options.remoteManifest || {
                id: constants.id,
                version: constants.version
            }));
        }
        if (p.indexOf('updater_check') !== -1) {
            return Buffer.from(JSON.stringify(options.checkState || { checkEnabled: false }));
        }
        if (p.indexOf('updater_post_install') !== -1) {
            if (!options.postInstallMarker) throw new Error('File not found');
            return Buffer.from(JSON.stringify(options.postInstallMarker));
        }
        return Buffer.from('{}');
    }

    var fsMocks = {
        readFileSync: function (p) {
            readFileSyncCalls.push(p);
            if (options.readFile) return options.readFile(p);
            return defaultReadFile(p);
        },
        writeFileSync: function (p, data) {
            writeFileSyncCalls.push({ path: p, data: data });
        }
    };
    var nativeFsMock = {
        mkdirs: function () {},
        copyfile: function () { return '/tmp/remote_plugin.json'; },
        unlink: function (p) { unlinkCalls.push(p); },
        dirname: path.dirname
    };
    var popupMock = {
        message: function (msg, a, b) {
            messageCalls.push({ msg: msg, a: a, b: b });
            return options.popupResult === true;
        },
        notify: function (text, delay, icon) {
            notifyCalls.push({ text: text, delay: delay, icon: icon });
        }
    };
    var navigationMock = {
        openUrl: function (url) {
            if (url.indexOf('search:') === 0) {
                openSearchUrls.push(url);
            } else {
                openUrls.push(url);
            }
        }
    };
    var propMock = {
        global: { navigators: { nodes: [{ eventSink: {} }] } },
        sendEvent: function (eventSink, event, data) {
            if (event === 'openurl') openSearchUrls.push(data.url);
        }
    };
    var httpMock = {
        request: function (url, requestOptions, callback) {
            if (options.remoteError) {
                callback(new Error(options.remoteError), null);
                return;
            }
            if (options.deferRemote) {
                remoteCallbacks.push(callback);
                return;
            }
            callback(null, { statuscode: 200, bytes: Buffer.from('package') });
        }
    };
    var logMock = { d: function () {}, e: function () {} };
    var settingsMock = {
        createDivider: function (title) {
            settingsFields.divider = title;
        },
        createBool: function (id, title, value, callback) {
            settingsFields[id] = { title: title, value: value, callback: callback };
        },
        createAction: function (id, title, callback) {
            settingsFields[id] = { title: title, callback: callback };
        }
    };
    var pluginMock = {
        manifest: JSON.stringify({
            id: constants.id,
            title: constants.title,
            version: constants.version,
            downloadURL: constants.downloadURL
        })
    };
    var sharedGlobals = {
        Core: core,
        Plugin: pluginMock,
        setTimeout: function (callback) {
            scheduledCallbacks.push(callback);
            return scheduledCallbacks.length;
        }
    };

    var checker = loadModule(path.join(ROOT, 'utils/update/checker.js'), {
        'native/fs': nativeFsMock,
        'fs': fsMocks,
        'movian/http': httpMock,
        './log': logMock
    }, { Core: core });
    var installer = loadModule(path.join(ROOT, 'utils/update/installer.js'), {
        'native/fs': nativeFsMock,
        'fs': fsMocks,
        'native/popup': popupMock,
        './log': logMock,
        './navigation': navigationMock,
        'movian/prop': propMock
    }, sharedGlobals);
    var updater = loadModule(path.join(ROOT, 'utils/update/index.js'), {
        'movian/settings': settingsMock,
        'native/popup': popupMock,
        './navigation': navigationMock,
        './log': logMock,
        './checker': checker,
        './installer': installer
    }, sharedGlobals);

    return {
        updater: updater,
        settingsFields: settingsFields,
        scheduledCallbacks: scheduledCallbacks,
        readFileSyncCalls: readFileSyncCalls,
        writeFileSyncCalls: writeFileSyncCalls,
        messageCalls: messageCalls,
        notifyCalls: notifyCalls,
        openUrls: openUrls,
        openSearchUrls: openSearchUrls,
        remoteCallbacks: remoteCallbacks,
        unlinkCalls: unlinkCalls
    };
}

function initHarness(harness) {
    harness.updater.init();
}

function runManualCheck(harness) {
    harness.settingsFields.check_updates_now.callback();
    flushNextScheduledCheck(harness);
}

function flushNextScheduledCheck(harness) {
    var callback = harness.scheduledCallbacks.shift();
    assert.ok(callback, 'update should schedule a background check');
    callback();
}

function testUpdateCheckSameVersion() {
    var harness = createHarness({
        remoteManifest: { id: 'HDRezka', version: '1.0.0' }
    });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 1);
    assert.ok(harness.messageCalls[0].msg.indexOf('фоновом режиме') !== -1);
    assert.strictEqual(harness.notifyCalls.length, 1);
    assert.ok(harness.notifyCalls[0].text.indexOf('актуальная') !== -1);
    assert.strictEqual(harness.notifyCalls[0].delay, 15);
}

function testUpdateCheckNewerAvailable() {
    var harness = createHarness({
        popupResult: false,
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.ok(harness.messageCalls[0].msg.indexOf('фоновом режиме') !== -1);
    assert.ok(harness.messageCalls[1].msg.indexOf('обновление HDRezka') !== -1);
}

function testUpdateCheckLocalNewer() {
    var harness = createHarness({
        version: '2.0.0',
        remoteManifest: { id: 'HDRezka', version: '1.0.0' }
    });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.ok(harness.messageCalls[0].msg.indexOf('фоновом режиме') !== -1);
    assert.ok(harness.messageCalls[1].msg.indexOf('новее') !== -1);
}

function testUpdateCheckNetworkError() {
    var harness = createHarness({ remoteError: 'Network error' });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.ok(harness.messageCalls[0].msg.indexOf('фоновом режиме') !== -1);
    assert.ok(harness.messageCalls[1].msg.indexOf('Не удалось') !== -1);
}

function testUpdateCheckIdMismatch() {
    var harness = createHarness({
        remoteManifest: { id: 'wrong-plugin', version: '2.0.0' }
    });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.ok(harness.messageCalls[1].msg.indexOf('Не удалось') !== -1);
}

function testUpdateCheckInvalidVersion() {
    var harness = createHarness({
        remoteManifest: { id: 'HDRezka', version: '2.0' }
    });
    initHarness(harness);
    runManualCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.ok(harness.messageCalls[1].msg.indexOf('Не удалось') !== -1);
}

function testManualCheckReturnsHomeAndIgnoresRepeat() {
    var harness = createHarness({
        popupResult: true,
        deferRemote: true
    });
    initHarness(harness);
    var action = harness.settingsFields.check_updates_now.callback;
    action();

    assert.strictEqual(harness.scheduledCallbacks.length, 1);
    assert.strictEqual(harness.openUrls.length, 1);
    assert.strictEqual(harness.openUrls[0], 'page:home');
    assert.strictEqual(harness.messageCalls.length, 1);

    flushNextScheduledCheck(harness);
    assert.strictEqual(harness.remoteCallbacks.length, 1);

    action();
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
    assert.strictEqual(harness.messageCalls.length, 1);

    harness.remoteCallbacks[0](null, { statuscode: 200, bytes: Buffer.from('package') });
    assert.strictEqual(harness.notifyCalls.length, 1);
    assert.ok(harness.notifyCalls[0].text.indexOf('актуальная') !== -1);
}

function testManualCheckInstallsNewer() {
    var harness = createHarness({
        popupResult: true,
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(harness);
    harness.settingsFields.check_updates_now.callback();
    flushNextScheduledCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 2);
    assert.strictEqual(harness.scheduledCallbacks.length, 1);

    harness.settingsFields.check_updates_now.callback();
    assert.strictEqual(harness.scheduledCallbacks.length, 1);

    harness.scheduledCallbacks.shift()();
    assert.strictEqual(harness.openSearchUrls.length, 1);
}

function testSettingsDefaultsAndToggle() {
    var harness = createHarness({ checkState: { checkEnabled: true } });
    initHarness(harness);

    assert.strictEqual(harness.settingsFields.check_updates.value, true);
    harness.settingsFields.check_updates.callback(false);

    assert.ok(harness.writeFileSyncCalls.length > 0);
    var written = JSON.parse(
        harness.writeFileSyncCalls[harness.writeFileSyncCalls.length - 1].data
    );
}

function testOpenCheckRunsOnce() {
    var harness = createHarness({
        checkState: { checkEnabled: true },
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(harness);
    harness.updater.checkOnOpen();
    harness.updater.checkOnOpen();

    assert.strictEqual(harness.scheduledCallbacks.length, 1);
    flushNextScheduledCheck(harness);
    assert.strictEqual(harness.messageCalls.length, 1);
    assert.strictEqual(harness.notifyCalls.length, 0);
    assert.ok(harness.messageCalls[0].msg.indexOf('обновление HDRezka') !== -1);
}

function testOpenAndManualChecksShareGuard() {
    var harness = createHarness({
        checkState: { checkEnabled: true },
        popupResult: true,
        deferRemote: true,
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(harness);
    harness.updater.checkOnOpen();
    flushNextScheduledCheck(harness);
    assert.strictEqual(harness.remoteCallbacks.length, 1);

    harness.settingsFields.check_updates_now.callback();
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
    assert.strictEqual(harness.remoteCallbacks.length, 1);
    assert.strictEqual(harness.messageCalls.length, 0);

    harness.remoteCallbacks[0](null, {
        statuscode: 200,
        bytes: Buffer.from('package')
    });
    assert.strictEqual(harness.messageCalls.length, 1);
    assert.strictEqual(harness.notifyCalls.length, 0);
    assert.strictEqual(harness.scheduledCallbacks.length, 1);

    harness.settingsFields.check_updates_now.callback();
    assert.strictEqual(harness.scheduledCallbacks.length, 1);
    harness.scheduledCallbacks.shift()();
    assert.strictEqual(harness.openSearchUrls.length, 1);
}

function testOpenCheckInstallsNewer() {
    var harness = createHarness({
        checkState: { checkEnabled: true },
        popupResult: true,
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(harness);
    harness.updater.checkOnOpen();
    flushNextScheduledCheck(harness);

    assert.strictEqual(harness.messageCalls.length, 1);
    assert.strictEqual(harness.notifyCalls.length, 0);
    assert.strictEqual(harness.scheduledCallbacks.length, 1);

    harness.scheduledCallbacks.shift()();
    assert.strictEqual(harness.openSearchUrls.length, 1);
}

function testInstallUrlPreservesPlatformStorage() {
    var persistentHarness = createHarness({
        popupResult: true,
        storagePath: 'persistent:///plugins/HDRezka@local',
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(persistentHarness);
    persistentHarness.settingsFields.check_updates_now.callback();
    flushNextScheduledCheck(persistentHarness);
    flushNextScheduledCheck(persistentHarness);
    assert.strictEqual(
        persistentHarness.openSearchUrls[0],
        'search:persistent:///plugins/HDRezka@local/store/updater_package.zip'
    );

    var windowsHarness = createHarness({
        popupResult: true,
        storagePath: 'C:\\Users\\Movian',
        remoteManifest: { id: 'HDRezka', version: '2.0.0' }
    });
    initHarness(windowsHarness);
    windowsHarness.settingsFields.check_updates_now.callback();
    flushNextScheduledCheck(windowsHarness);
    flushNextScheduledCheck(windowsHarness);
    assert.strictEqual(
        windowsHarness.openSearchUrls[0],
        'search:file:///C:/Users/Movian/store/updater_package.zip'
    );
}

function testOpenCheckDisabled() {
    var harness = createHarness({ checkState: { checkEnabled: false } });
    initHarness(harness);
    harness.updater.checkOnOpen();

    assert.strictEqual(harness.scheduledCallbacks.length, 0);
    assert.strictEqual(harness.messageCalls.length, 0);
}

function testMissingDownloadUrlDisablesModule() {
    var harness = createHarness({ downloadUrl: '', checkState: { checkEnabled: true } });
    initHarness(harness);

    assert.strictEqual(Object.keys(harness.settingsFields).length, 0);
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
}

function testInvalidLocalVersionDisablesModule() {
    var harness = createHarness({ version: '1.0', checkState: { checkEnabled: true } });
    initHarness(harness);

    assert.strictEqual(Object.keys(harness.settingsFields).length, 0);
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
}

function testHandlePostInstallRedirect() {
    var harness = createHarness({
        postInstallMarker: {
            target: 'page:home',
            startedAt: Date.now(),
            version: '1.0.0'
        }
    });
    initHarness(harness);

    assert.strictEqual(harness.unlinkCalls.length, 1);
    assert.strictEqual(harness.scheduledCallbacks.length, 1);
    harness.scheduledCallbacks.shift()();
    assert.deepStrictEqual(harness.openUrls, ['page:home']);
}

function testHandlePostInstallRedirectStale() {
    var harness = createHarness({
        postInstallMarker: {
            target: 'page:home',
            startedAt: Date.now() - 10 * 60 * 1000,
            version: '1.0.0'
        }
    });
    initHarness(harness);

    assert.strictEqual(harness.unlinkCalls.length, 1);
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
}

function testHandlePostInstallRedirectNoMarker() {
    var harness = createHarness();
    initHarness(harness);

    assert.strictEqual(harness.unlinkCalls.length, 0);
    assert.strictEqual(harness.scheduledCallbacks.length, 0);
}

// Run tests through the public Update module only.
testUpdateCheckSameVersion();
testUpdateCheckNewerAvailable();
testUpdateCheckLocalNewer();
testUpdateCheckNetworkError();
testUpdateCheckIdMismatch();
testUpdateCheckInvalidVersion();
testManualCheckReturnsHomeAndIgnoresRepeat();
testManualCheckInstallsNewer();
testSettingsDefaultsAndToggle();
testOpenCheckRunsOnce();
testOpenAndManualChecksShareGuard();
testOpenCheckInstallsNewer();
testInstallUrlPreservesPlatformStorage();
testOpenCheckDisabled();
testMissingDownloadUrlDisablesModule();
testInvalidLocalVersionDisablesModule();
testHandlePostInstallRedirect();
testHandlePostInstallRedirectStale();
testHandlePostInstallRedirectNoMarker();
console.log('updater: ok');
