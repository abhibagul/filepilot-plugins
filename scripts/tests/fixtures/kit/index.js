// Uses the kit's API (FilePilot 0.9.1) so the harness's stand-ins can be tested.
let adding = false;
const events = [];
FilePilotAPI.registerPanel('main', {
  title: 'Checks',
  async render() {
    const checks = await FilePilotAPI.storage.get('checks', []);
    return {
      html: `<fp-tree data-tree="t"></fp-tree><fp-chart data-chart="rt"></fp-chart>${adding ? '<fp-dialog heading="Add" open data-close="cancel"><input name="url" data-required></fp-dialog>' : ''}`,
      trees: { t: checks.map((c) => ({ id: c.url, label: c.url })) },
      charts: { rt: { type: 'line', x: ['a', 'b'], series: [{ name: 'ms', values: [1, 2] }] } },
    };
  },
  async onAction(action, values, ctx) {
    if (action === 'new') adding = true;
    else if (action === 'add') {
      const checks = await FilePilotAPI.storage.get('checks', []);
      checks.push({ url: values.url });
      await FilePilotAPI.storage.set('checks', checks);
      await FilePilotAPI.panel('main').setBadge(checks.length, 'info');
      await FilePilotAPI.statusBar.set('n', { text: `${checks.length} checks`, panel: 'main' });
      adding = false;
      return { toast: { text: 'Added', tone: 'ok' } };
    } else if (action === 'remove') {
      const { ok } = await FilePilotAPI.ui.confirm({ title: 'Remove all?', danger: true });
      if (ok) await FilePilotAPI.storage.delete('checks');
    } else if (action === 'open') {
      const id = await FilePilotAPI.ui.pick({ items: [{ id: 'a', title: 'A' }] });
      if (id) await ctx.openTab('item', { title: id, state: { id } });
    } else if (action === 'export') {
      return { toast: { text: (await ctx.saveFile('checks.json', JSON.stringify(await FilePilotAPI.storage.get('checks', [])))) ? 'Saved' : 'Not saved' } };
    } else if (action === 'bad') {
      return { html: 'x' };
    }
  },
});
FilePilotAPI.registerPanel('item', { title: 'Check', render: (ctx) => `<p>${ctx.state.id}</p>` });
FilePilotAPI.events.on('theme-changed', (d) => events.push(d.theme));
FilePilotAPI.events.on('folder-changed', (d) => events.push(d.path));
FilePilotAPI.registerDecorations(({ files }) => files.filter((f) => f.name.endsWith('.env')).map((f) => ({ name: f.name, badge: 'secret', tone: 'info' })));
FilePilotAPI.registerStep('pick', async (params, ctx) => {
  await ctx.pickFile();
});
FilePilotAPI.registerCommand('import', async (ctx) => {
  const f = await ctx.pickFile({ extensions: ['json'] });
  if (!f) return 'Nothing picked';
  return `${f.name}: ${(await ctx.readText(f.path)).length} characters; heard ${events.join(', ')}`;
});
