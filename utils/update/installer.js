/* utils/update/installer.js - Plugin installation implementation */
/* eslint-disable no-var */

var fs = require('native/fs');
var fs2 = require('fs');
var popup = require('native/popup');
var log = require('./log');
var navigation = require('./navigation');

var POST_INSTALL_REDIRECT = 'page:home';
var POST_INSTALL_MAX_AGE = 2 * 60 * 1000;

function createInstaller(config) {
    var postInstallMarker = config.storagePath + '/store/updater_post_install.json';

    function clearPostInstallMarker() {
        try {
            fs.unlink(postInstallMarker);
        } catch (e) { }
    }

    function readPostInstallMarker() {
        try {
            return JSON.parse(fs2.readFileSync(postInstallMarker).toString());
        } catch (e) {
            return null;
        }
    }

    function markPostInstallRedirect() {
        try {
            fs.mkdirs(fs.dirname(postInstallMarker));
            fs2.writeFileSync(postInstallMarker, JSON.stringify({
                target: POST_INSTALL_REDIRECT,
                startedAt: Date.now(),
                version: config.version
            }));
            log.d('[updater] Post-install redirect marker written');
        } catch (e) {
            log.e('[updater] Failed to write post-install marker: ' +
                (e && e.message ? e.message : e));
        }
    }

    function handlePostInstallRedirect() {
        var marker = readPostInstallMarker();
        if (!marker) return false;

        clearPostInstallMarker();

        var age = Date.now() - (marker.startedAt || 0);
        if (age < 0 || age > POST_INSTALL_MAX_AGE) {
            log.d('[updater] Ignoring stale post-install marker');
            return false;
        }

        setTimeout(function () {
            var target = marker.target || POST_INSTALL_REDIRECT;
            log.d('[updater] Returning to ' + target + ' after plugin install');
            navigation.openUrl(target);
        }, 1000);

        return true;
    }

    function openSearchUrl(url) {
        return navigation.openUrl(url);
    }

    function makePackageSearchUrl(packagePath) {
        if (!packagePath) return 'search:' + config.downloadUrl;

        var url = String(packagePath).replace(/\\/g, '/');
        if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
            url = /^[A-Za-z]:\//.test(url) ? 'file:///' + url : 'file://' + url;
        }

        return 'search:' + url;
    }

    function installFromPackage(packagePath, onComplete) {
        markPostInstallRedirect();
        var searchUrl = makePackageSearchUrl(packagePath);
        setTimeout(function () {
            openSearchUrl(searchUrl);
            if (typeof onComplete === 'function') onComplete();
        }, 500);
    }

    function checkAndOfferInstall(
        silent,
        allowInstall,
        getRemoteVersion,
        semverCompare,
        onComplete
    ) {
        getRemoteVersion(function (remoteVersion, packagePath) {
            function complete(result) {
                if (typeof onComplete === 'function') onComplete(result);
            }

            if (!remoteVersion) {
                if (!silent) popup.message('Не удалось проверить обновления', true, false);
                complete(false);
                return;
            }

            var localVersion = config.version;
            log.d('[updater] Remote: ' + remoteVersion + ' | Local: ' + localVersion);

            var cmp = semverCompare(remoteVersion, localVersion);
            if (cmp === null) {
                if (!silent) popup.message('Не удалось проверить обновления', true, false);
                complete(false);
                return;
            }

            if (cmp === 0) {
                if (!silent) {
                    popup.notify('Установлена актуальная версия (' + localVersion + ')', 15);
                }
                complete(false);
                return;
            }

            if (cmp < 0) {
                if (!silent) {
                    popup.message(
                        'Локальная версия новее удалённой\n(' +
                        localVersion + ' > ' + remoteVersion + ')', true, false);
                }
                complete(false);
                return;
            }

            log.d('[updater] Update available: ' + localVersion + ' -> ' + remoteVersion);

            var title = config.title || config.id || 'плагина';
            if (!allowInstall) {
                popup.notify(
                    'Доступно обновление ' + title + ' (' + remoteVersion + ')',
                    15
                );
                complete(true);
                return;
            }

            var msg =
                'Доступно обновление ' + title + '!\n\n' +
                'Текущая: ' + localVersion + '\n' +
                'Новая: '   + remoteVersion + '\n\n' +
                'Обновить?';

            if (popup.message(msg, true, true)) {
                installFromPackage(packagePath, function () {
                    complete(true);
                });
            } else {
                complete(true);
            }
        });
    }

    return {
        handlePostInstallRedirect: handlePostInstallRedirect,
        checkAndOfferInstall: checkAndOfferInstall
    };
}

module.exports = {
    create: createInstaller
};
