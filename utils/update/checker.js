/* utils/update/checker.js - Update check implementation */
/* eslint-disable no-var */

var fs = require('native/fs');
var fs2 = require('fs');
var log = require('./log');
var http = require('movian/http');

var UPDATE_CHECK_INTERVAL = 7 * 24 * 60 * 60 * 1000;
var VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

function parseVersion(version) {
    if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
        return null;
    }

    return version.split('.').map(Number);
}

function isValidVersion(version) {
    return !!parseVersion(version);
}

function createChecker(config) {
    var checkStatePath = config.storagePath + '/store/updater_check.json';
    var remotePackagePath = config.storagePath + '/store/updater_package.zip';

    function semverCompare(a, b) {
        var pa = parseVersion(a);
        var pb = parseVersion(b);

        if (!pa || !pb) return null;

        for (var i = 0; i < 3; i++) {
            if (pa[i] > pb[i]) return 1;
            if (pa[i] < pb[i]) return -1;
        }

        return 0;
    }

    function readCheckState() {
        try {
            return JSON.parse(fs2.readFileSync(checkStatePath).toString());
        } catch (e) {
            return null;
        }
    }

    function writeCheckState(state) {
        try {
            fs.mkdirs(fs.dirname(checkStatePath));
            fs2.writeFileSync(checkStatePath, JSON.stringify(state));
        } catch (e) {
            log.e('[updater] Failed to write check state: ' +
                (e && e.message ? e.message : e));
        }
    }

    function isAutoCheckEnabled() {
        var state = readCheckState();
        return !state || state.checkEnabled !== false;
    }

    function setAutoCheckEnabled(enabled) {
        var state = readCheckState() || {};
        state.checkEnabled = enabled;
        writeCheckState(state);
        log.d('[updater] Auto-check ' + (enabled ? 'enabled' : 'disabled') + ' by user');
    }

    function shouldRunUpdateCheck() {
        var state = readCheckState();
        if (!state || !state.checkedAt) return true;

        if (state.localVersion && state.localVersion !== config.version) return true;

        var age = Date.now() - state.checkedAt;
        if (age < 0 || age >= UPDATE_CHECK_INTERVAL) return true;

        log.d('[updater] Skipping update check, last check was ' +
            Math.floor(age / (24 * 60 * 60 * 1000)) + ' day(s) ago');
        return false;
    }

    function recordUpdateCheck() {
        var state = readCheckState() || {};
        state.checkedAt = Date.now();
        state.localVersion = config.version;
        writeCheckState(state);
    }

    function getRemoteManifest(callback) {
        if (!config.downloadUrl) {
            log.e('[updater] downloadURL is empty');
            callback(null);
            return;
        }

        try {
            http.request(config.downloadUrl, { noFail: true }, function (err, res) {
                if (err || !res || (res.statuscode !== 200 && res.statuscode !== 0)) {
                    log.e('[updater] getRemoteManifest failed: ' +
                        (err || ('HTTP ' + (res && res.statuscode))));
                    callback(null);
                    return;
                }

                try {
                    fs.mkdirs(fs.dirname(remotePackagePath));
                    fs2.writeFileSync(remotePackagePath, res.bytes);

                    var tmpPath = fs.copyfile(
                        'zip://' + remotePackagePath + '/plugin.json',
                        'remote_plugin.json'
                    );
                    var manifest = JSON.parse(fs2.readFileSync(tmpPath).toString());

                    if (!manifest || manifest.id !== config.id) {
                        log.e('[updater] remote plugin id mismatch: ' +
                            (manifest && manifest.id ? manifest.id : 'missing') +
                            ' != ' + config.id);
                        callback(null);
                        return;
                    }

                    if (!isValidVersion(manifest.version)) {
                        log.e('[updater] remote plugin version is invalid: ' +
                            manifest.version);
                        callback(null);
                        return;
                    }

                    callback(manifest);
                } catch (e) {
                    log.e('[updater] getRemoteManifest failed: ' +
                        (e && e.message ? e.message : e));
                    callback(null);
                }
            });
        } catch (e2) {
            log.e('[updater] getRemoteManifest failed: ' +
                (e2 && e2.message ? e2.message : e2));
            callback(null);
        }
    }

    function getRemoteVersion(callback) {
        getRemoteManifest(function (manifest) {
            callback(
                manifest && manifest.version ? manifest.version : null,
                manifest ? remotePackagePath : null
            );
        });
    }

    return {
        semverCompare: semverCompare,
        getRemoteVersion: getRemoteVersion,
        isAutoCheckEnabled: isAutoCheckEnabled,
        setAutoCheckEnabled: setAutoCheckEnabled,
        shouldRunUpdateCheck: shouldRunUpdateCheck,
        recordUpdateCheck: recordUpdateCheck
    };
}

module.exports = {
    create: createChecker,
    isValidVersion: isValidVersion
};
