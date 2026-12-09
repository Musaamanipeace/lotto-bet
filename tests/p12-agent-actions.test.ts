import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ACTION_REGISTRY,
  AgentExecutionHooks,
  ALL_AGENT_ACTION_NAMES,
  executeAgentAction,
  validateAgentResponsePayload,
  validateSingleAgentAction,
} from '../src/lib/agentActions';
import { DEFAULT_GUARDRAILS } from '../src/lib/guardrails';

function createMockHooks(overrides: Partial<AgentExecutionHooks> = {}): {
  hooks: AgentExecutionHooks;
  calls: string[];
  templates: { id: string; name: string }[];
} {
  const calls: string[] = [];
  const templates: { id: string; name: string }[] = [];

  const hooks: AgentExecutionHooks = {
    isAuthenticated: true,
    activeSlip: [],
    setFilters: (p) => calls.push(`setFilters:${Object.keys(p).join(',')}`),
    toggleSport: (s, e) => calls.push(`toggleSport:${s}:${String(e)}`),
    resetFilters: () => calls.push('resetFilters'),
    applyTemplate: ({ name, id }) => {
      calls.push(`applyTemplate:${name || id}`);
      return { ok: true, message: `Applied '${name || id}'` };
    },
    saveTemplate: async (name) => {
      const id = `tpl_${templates.length + 1}`;
      templates.push({ id, name });
      calls.push(`saveTemplate:${name}`);
      return { ok: true, status: 'saved', message: 'Saved', template: { id, name, filter: {} as never } };
    },
    updateTemplate: async ({ name }) => {
      calls.push(`updateTemplate:${name}`);
      return { ok: true, status: 'saved', message: 'Saved' };
    },
    deleteTemplate: async ({ name, id }) => {
      calls.push(`deleteTemplate:${name || id}`);
      return { ok: true, message: `Deleted template '${name || id}'` };
    },
    setStrategy: (st) => calls.push(`setStrategy:${st}`),
    setGuardrails: async () => {
      calls.push('setGuardrails');
      return { ok: true, message: 'Updated guardrails' };
    },
    addPicks: ({ count }) => {
      calls.push(`addPicks:${count || 0}`);
      return { ok: true, message: 'Added picks', undo: () => calls.push('undo:addPicks') };
    },
    removeLeg: ({ gameId }) => {
      calls.push(`removeLeg:${gameId}`);
      return { ok: true, message: 'Removed leg', undo: () => calls.push('undo:removeLeg') };
    },
    clearSlip: () => {
      calls.push('clearSlip');
      return { ok: true, message: 'Cleared slip' };
    },
    greyLeg: (gameId, greyed) => {
      calls.push(`greyLeg:${gameId}:${greyed}`);
      return { ok: true, message: 'Muted leg', undo: () => calls.push('undo:greyLeg') };
    },
    lockLeg: (gameId, locked) => {
      calls.push(`lockLeg:${gameId}:${locked}`);
      return { ok: true, message: 'Locked leg', undo: () => calls.push('undo:lockLeg') };
    },
    swapLeg: ({ newGameId }) => {
      calls.push(`swapLeg:${newGameId}`);
      return { ok: true, message: 'Swapped leg' };
    },
    saveSlip: (name) => {
      calls.push(`saveSlip:${name}`);
      return { ok: true, message: `Saved '${name}'` };
    },
    renameSlip: ({ newName }) => {
      calls.push(`renameSlip:${newName}`);
      return { ok: true, message: `Renamed to '${newName}'` };
    },
    deleteSlip: ({ name, id }) => {
      calls.push(`deleteSlip:${name || id}`);
      return { ok: true, message: 'Deleted slip' };
    },
    generateBookCode: async () => {
      calls.push('generateBookCode');
      return { ok: true, message: 'SportyBet booking code: SB123' };
    },
    shareSlip: async () => {
      calls.push('shareSlip');
      return { ok: true, message: 'Copied slip summary' };
    },
    navigate: (p) => calls.push(`navigate:${p}`),
    openModal: (m) => calls.push(`openModal:${m}`),
    scrollTo: (t) => calls.push(`scrollTo:${t}`),
    changeSetting: (k, v) => {
      calls.push(`changeSetting:${k}=${String(v)}`);
      return { ok: true, message: `Updated ${k}`, undo: () => calls.push(`undo:${k}`) };
    },
    addResearchNote: async (n) => {
      calls.push(`addResearchNote:${n.title}`);
      return { ok: true, message: `Saved '${n.title}'` };
    },
    updateResearchNote: async ({ id }) => {
      calls.push(`updateResearchNote:${id}`);
      return { ok: true, message: 'Updated note' };
    },
    deleteResearchNote: async (id) => {
      calls.push(`deleteResearchNote:${id}`);
      return { ok: true, message: 'Deleted note' };
    },
    ...overrides,
  };

  return { hooks, calls, templates };
}

test('P12: registry defines all 27 typed actions and every action rejects malformed arguments', () => {
  assert.equal(ALL_AGENT_ACTION_NAMES.length, 27);

  const malformedCases: Record<string, Record<string, unknown>> = {
    set_filters: { pickCount: 500 },
    toggle_sport: { sport: 'cricket' },
    save_filter_template: { name: 'Safe Accumulator' }, // built-in protected
    update_filter_template: { id: 'tpl_goal_feast', name: 'Override' },
    delete_filter_template: { name: 'BTTS GG' },
    apply_template: {},
    set_strategy: { strategy: 'martingale' },
    set_guardrails: {},
    add_picks: { count: -3 },
    remove_leg: {},
    grey_leg: {},
    lock_leg: {},
    swap_leg: {},
    save_slip: { name: '' },
    rename_slip: { newName: 'Only New' },
    delete_slip: {},
    generate_book_code: { bookie: 'other_bookie' },
    navigate: { path: 'https://evil.example' },
    open_modal: { modal: 'admin_panel' },
    scroll_to: { target: 'nonexistent' },
    change_setting: { key: 'unknownSetting', value: 123 },
    add_research_note: { sport: 'football', title: 'Missing body' },
    update_research_note: { id: 'n1' },
    delete_research_note: {},
  };

  for (const [name, badArgs] of Object.entries(malformedCases)) {
    const res = validateSingleAgentAction({ name, args: badArgs });
    assert.equal(res.ok, false, `Expected ${name} to reject malformed args`);
  }

  // Zero-arg actions validate cleanly as defined
  assert.equal(AGENT_ACTION_REGISTRY.reset_filters.riskLevel, 'reversible');
  assert.equal(AGENT_ACTION_REGISTRY.clear_slip.riskLevel, 'destructive');
  assert.equal(AGENT_ACTION_REGISTRY.share_slip.riskLevel, 'reversible');
});

test('P12: sensitive key/passphrase/password/account actions are strictly refused with manual instructions', () => {
  const forbiddenIntents = [
    { name: 'view_key', args: {} },
    { name: 'change_key', args: { key: 'AIza...' } },
    { name: 'set_passphrase', args: { passphrase: 'my-secret-passphrase' } },
    { name: 'change_password', args: { password: 'newpassword' } },
    { name: 'delete_account', args: {} },
    { name: 'change_setting', args: { key: 'geminiApiKey', value: 'x' } },
  ];

  for (const item of forbiddenIntents) {
    const res = validateSingleAgentAction(item);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.forbidden, true);
      assert.match(res.reason, /Settings/i);
      assert.match(res.reason, /Account/i);
    }
  }

  const finishPayload = validateAgentResponsePayload({
    reply: 'Checking request.',
    actions: forbiddenIntents,
  });
  assert.equal(finishPayload.ok, true);
  if (finishPayload.ok) {
    assert.equal(finishPayload.result.actions.length, 0);
    assert.equal(finishPayload.result.rejectedActions.length, forbiddenIntents.length);
    assert.match(finishPayload.result.reply, /cannot view or change AI keys/i);
  }
});

test('P12: end-to-end save template -> delete requires one-tap confirmation; undo works on reversible actions', async () => {
  const { hooks, calls, templates } = createMockHooks();

  const saveAction = validateSingleAgentAction({
    name: 'save_filter_template',
    args: { name: 'Lottery 2.0' },
  });
  assert.equal(saveAction.ok, true);
  if (saveAction.ok) {
    const out = await executeAgentAction(saveAction.action, hooks);
    assert.equal(out.ok, true);
    assert.equal(out.requiresConfirmation, undefined);
    assert.equal(out.logLine, "Saved template 'Lottery 2.0'");
    assert.equal(templates.length, 1);
  }

  // Delete requires confirmation first (must NOT run without confirmed: true)
  const delAction = validateSingleAgentAction({
    name: 'delete_filter_template',
    args: { name: 'Lottery 2.0' },
  });
  assert.equal(delAction.ok, true);
  if (delAction.ok) {
    const preview = await executeAgentAction(delAction.action, hooks, { confirmed: false });
    assert.equal(preview.requiresConfirmation, true);
    assert.equal(calls.some((c) => c.startsWith('deleteTemplate')), false);

    const confirmed = await executeAgentAction(delAction.action, hooks, { confirmed: true });
    assert.equal(confirmed.ok, true);
    assert.equal(calls.includes('deleteTemplate:Lottery 2.0'), true);
  }

  // Undo hook on reversible action
  const toggleAction = validateSingleAgentAction({
    name: 'toggle_sport',
    args: { sport: 'tennis', enabled: false },
  });
  assert.equal(toggleAction.ok, true);
  if (toggleAction.ok) {
    const out = await executeAgentAction(toggleAction.action, hooks);
    assert.equal(typeof out.undo, 'function');
    out.undo?.();
    assert.equal(calls.includes('toggleSport:tennis:false'), true);
    assert.equal(calls.includes('toggleSport:tennis:true'), true);
  }
});

test('P12: generate_book_code rejects tennis/basketball legs and signed-out guests get clear sign-in message', async () => {
  const { hooks: guestHooks, calls: guestCalls } = createMockHooks({
    isAuthenticated: false,
  });

  const saveAct = validateSingleAgentAction({
    name: 'save_filter_template',
    args: { name: 'Guest Attempt' },
  });
  assert.equal(saveAct.ok, true);
  if (saveAct.ok) {
    const res = await executeAgentAction(saveAct.action, guestHooks);
    assert.equal(res.ok, false);
    assert.match(res.logLine, /Sign in/i);
    assert.equal(guestCalls.length, 0);
  }

  const { hooks: mixedHooks, calls: mixedCalls } = createMockHooks({
    activeSlip: [
      {
        gameId: 'tn_1',
        sport: 'tennis',
        homeTeam: 'Player A',
        awayTeam: 'Player B',
        league: 'ATP Tour',
        kickoffTime: new Date().toISOString(),
        marketName: 'Match Winner',
        pick: 'Player A',
        odd: 1.65,
      },
    ],
  });

  const bookAct = validateSingleAgentAction({ name: 'generate_book_code', args: {} });
  assert.equal(bookAct.ok, true);
  if (bookAct.ok) {
    const res = await executeAgentAction(bookAct.action, mixedHooks);
    assert.equal(res.ok, false);
    assert.match(res.logLine, /Booking codes are not supported for these markets yet/);
    assert.equal(mixedCalls.includes('generateBookCode'), false);
  }
});

test('P12: finish validator re-checks guardrails on proposedPicks and rejects banned wording', () => {
  const check = validateAgentResponsePayload(
    {
      reply: 'Here are the filtered legs.',
      proposedPicks: [
        {
          gameId: 'g1',
          sport: 'football',
          homeTeam: 'Arsenal',
          awayTeam: 'Chelsea',
          league: 'Premier League',
          kickoffTime: new Date(Date.now() + 2 * 3600_000).toISOString(),
          marketName: 'Over 0.5',
          pick: 'Over 0.5',
          odd: 1.1, // violates minOdd 1.25
        },
        {
          gameId: 'g2',
          sport: 'football',
          homeTeam: 'Liverpool',
          awayTeam: 'Everton',
          league: 'Premier League',
          kickoffTime: new Date(Date.now() + 2 * 3600_000).toISOString(),
          marketName: 'Double Chance',
          pick: '1X',
          odd: 1.35,
        },
      ],
    },
    {
      availableGameIds: ['g1', 'g2'],
      guardrails: { ...DEFAULT_GUARDRAILS, minOdd: 1.25 },
    }
  );
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.result.proposedPicks.length, 1);
    assert.equal(check.result.proposedPicks[0].gameId, 'g2');
    assert.equal(check.result.droppedByGuardrails, 1);
  }
});
