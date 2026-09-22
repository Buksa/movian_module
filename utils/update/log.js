/* utils/update/log.js - Small logger for the public Update module */
/* eslint-disable no-var */

var debugEnabled = false;

function format(value) {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    return typeof value === 'string' ? value : String(value);
}

exports.setDebug = function (enabled) {
    debugEnabled = !!enabled;
};

exports.d = function (message) {
    if (debugEnabled && typeof console !== 'undefined' && console.log) {
        console.log('[updater] ' + format(message));
    }
};

exports.e = function (message) {
    if (typeof console !== 'undefined' && console.error) {
        console.error('[updater] ' + format(message));
    }
};
