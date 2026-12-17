// Slack, Teams and Discord: formatted messages from workflows.
// A webhook address in a step wins; otherwise the one in Settings is used.

FilePilotAPI.registerSetting('slack', { label: 'Slack webhook address (default)', type: 'password' });
FilePilotAPI.registerSetting('teams', { label: 'Teams webhook address (default)', type: 'password' });
FilePilotAPI.registerSetting('discord', { label: 'Discord webhook address (default)', type: 'password' });

const COLOURS = {
  info: { hex: '#2f81f7', teams: 'accent', int: 0x2f81f7, emoji: 'ℹ️' },
  success: { hex: '#00b857', teams: 'good', int: 0x00b857, emoji: '✅' },
  warning: { hex: '#e3a008', teams: 'warning', int: 0xe3a008, emoji: '⚠️' },
  error: { hex: '#e5484d', teams: 'attention', int: 0xe5484d, emoji: '❌' },
};

/** The JSON each service wants. */
function payload(service, title, message, look) {
  const c = COLOURS[look] || COLOURS.info;
  if (service === 'slack') {
    return {
      text: `${c.emoji} ${title}: ${message}`.slice(0, 3000),
      attachments: [
        {
          color: c.hex,
          blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `*${title}*\n${message}`.slice(0, 3000) } }],
        },
      ],
    };
  }
  if (service === 'discord') {
    return { embeds: [{ title: title.slice(0, 256), description: message.slice(0, 4000), color: c.int }] };
  }
  // Teams "Workflows" webhooks take an Adaptive Card.
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            { type: 'TextBlock', text: title, weight: 'Bolder', size: 'Medium', color: c.teams, wrap: true },
            { type: 'TextBlock', text: message, wrap: true },
          ],
        },
      },
    ],
  };
}

/** Catch a webhook of another service before posting to it. */
function checkWebhook(service, url) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch (_) {
    throw new Error('The webhook address is not a web address');
  }
  const ok =
    service === 'slack'
      ? host === 'hooks.slack.com'
      : service === 'discord'
        ? /(^|\.)discord(app)?\.com$/.test(host)
        : /logic\.azure\.com$|webhook\.office\.com$|powerautomate|powerplatform/.test(host);
  if (!ok) throw new Error(`That doesn't look like a ${service === 'teams' ? 'Teams' : service === 'slack' ? 'Slack' : 'Discord'} webhook (${host})`);
}

async function post(service, params, ctx) {
  const url = (params.webhook || '').trim() || ((await FilePilotAPI.getSetting(service)) || '').trim();
  if (!url) throw new Error(`Give a webhook address in the step, or a default in Settings → Plugins`);
  checkWebhook(service, url);
  const title = String(params.title || 'FilePilot');
  const message = String(params.message || '');
  const res = await FilePilotAPI.http(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload(service, title, message, params.look || 'info')),
  });
  if (!res.ok) throw new Error(`The webhook answered ${res.status}${res.body ? `: ${res.body.slice(0, 200)}` : ''}`);
  await ctx.log(`Posted “${title}”`);
  return 'Posted';
}

FilePilotAPI.registerStep('slack', (params, ctx) => post('slack', params, ctx));
FilePilotAPI.registerStep('teams', (params, ctx) => post('teams', params, ctx));
FilePilotAPI.registerStep('discord', (params, ctx) => post('discord', params, ctx));

if (typeof module !== 'undefined') module.exports = { payload, checkWebhook };
