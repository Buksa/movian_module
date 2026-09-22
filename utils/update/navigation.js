/* utils/update/navigation.js - Movian navigation adapter */
/* eslint-disable no-var */

var prop = require('movian/prop');
var log = require('./log');

function getNavigatorEventSink() {
    try {
        var navigators = prop.global.navigators;
        var nav = navigators && navigators.nodes && navigators.nodes[0];
        if (nav && nav.eventSink) return nav.eventSink;
    } catch (e) { }

    log.e('navigator eventSink not found');
    return null;
}

function openUrl(url) {
    var eventSink = getNavigatorEventSink();
    if (!eventSink) return false;

    try {
        prop.sendEvent(eventSink, 'openurl', { url: url });
        return true;
    } catch (e) {
        log.e('navigation failed: ' + (e && e.message ? e.message : e));
        return false;
    }
}

exports.openUrl = openUrl;
