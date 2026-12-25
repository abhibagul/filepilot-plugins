// Redis explorer: Redis (and Valkey) in FilePilot, built only on FilePilot's general network connections
// (FilePilotAPI.net, the "sockets" permission): the protocol is this plugin's own JavaScript (resp.js), so FilePilot
// has nothing Redis-specific in it. A side panel lists connections (directly, TLS, or through a saved SSH server);
// each opens in a tab: keys by pattern and type, values edited by their type, TTLs, a console, the server's INFO.
// Workflow blocks run a command and delete the keys a pattern finds. Needs FilePilot 0.9.1.

import { encode, parseLine, showReply, isWrite, bulkText } from './resp.js';
import { consoleRefusal, fieldsOf, keyspaceOf, label, parseInfo, ttlText } from './explorer.js';
import { where } from './saved.js';
import './side.js';
import './steps.js';

if (typeof module !== 'undefined') module.exports = { encode, parseLine, showReply, isWrite, bulkText, consoleRefusal, fieldsOf, keyspaceOf, label, parseInfo, ttlText, where };
