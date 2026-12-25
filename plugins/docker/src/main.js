// Containers for Docker: the containers, Compose projects, images, volumes
// and networks of the SSH server you are on. The Docker side panel is the
// list of a server's containers (search, filters, Compose groups, memory,
// tools); a tab per server shows an overview, a container (its log, details,
// environment, processes, health checks), a Compose project (its services,
// their log, its compose.yaml), images with volumes, networks and clean-up,
// Run a container, and what happened. A container's own files open in
// FilePilot's file pane (a docker-container connection). Everything runs over
// SSH with the docker command. Workflow blocks restart, update and run commands.

import { esc } from '../../../shared/html.js';
import { b64, bytesB64, checkName, composeCmd, describeEvent, dfOfVerbose, dryRunPlan, envOf, exitCodeOf, explain, fromB64, groupEvents, httpCode, ioPair, jsonLines, jsonValue, levelOf, linesChanged, mountsOf, parseEntries, parseEnvFile, parseLog, parseLs, parseTop, sh, shortPorts, toContainer, toProjects, toStats } from './parse.js';
import { human, parseSize, problemOf, shortState, span } from './words.js';
import { runSpec } from './run.js';
import { parts, toAbout } from './docker.js';
import { spark } from './kit.js';
import './side-panel.js';
import './steps.js';

FilePilotAPI.registerSetting('sudo', {
  label: 'Run docker with sudo',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'When needed (if sudo needs no password)' },
    { value: 'never', label: 'Never' },
    { value: 'always', label: 'Always' },
  ],
  help: 'Users in the docker group need no sudo. "When needed" tries sudo -n only when docker says permission denied.',
});

if (typeof module !== 'undefined')
  module.exports = { esc, sh, jsonLines, jsonValue, toContainer, shortPorts, toProjects, composeCmd, explain, mountsOf, envOf, checkName, exitCodeOf, parseSize, human, span, problemOf, levelOf, parseLog, parseTop, parseLs, toStats, describeEvent, groupEvents, parseEnvFile, runSpec, toAbout, parts, b64, dfOfVerbose, httpCode, ioPair, spark, shortState, dryRunPlan, linesChanged, parseEntries, fromB64, bytesB64 };
