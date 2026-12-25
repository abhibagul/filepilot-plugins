// MongoDB explorer: MongoDB in FilePilot, drawn the way MongoDB's own tools draw it (LeafyGreen). Atlas or your own
// server, directly or through a saved SSH connection. A side panel lists connections; each opens in a tab with its
// databases and collections: documents (list, JSON, table; edit in place with types; insert, clone, delete, bulk
// update and delete), aggregation pipelines with each stage's output, schema, indexes and validation rules;
// export, import, backups and copies. Workflow blocks back up, restore, export, import, copy, run commands and check.
// Every change is backed up into FilePilot's backups first. Needs FilePilot 0.9.1 (FilePilotAPI.mongo).

import { analyze, buckets, jsonSchemaOf } from './schema.js';
import { codeOf } from './code.js';
import { at, cellText, changesOf, editText, parseQuery, parseShell, same, shellLine, shellOf, show, typeOf, updateFor, valueAs } from './ejson.js';
import { defaultName, specOf, splitUri, uriParts } from './saved.js';
import { findUris, isLocalHost } from './config.js';
import { docOfFields, editFields, stageOf } from './explorer.js';
import { gridOf, tableColumns } from './draw.js';
import { fileName } from './steps.js';
import './side.js';
import './commands.js';

if (typeof module !== 'undefined')
  module.exports = { analyze, buckets, jsonSchemaOf, codeOf, at, cellText, changesOf, editText, parseQuery, parseShell, same, shellLine, shellOf, show, typeOf, updateFor, valueAs, defaultName, specOf, splitUri, uriParts, findUris, isLocalHost, docOfFields, editFields, stageOf, gridOf, tableColumns, fileName };
