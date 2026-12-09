import { FilterStateV2, SelectedPick, Sport, StandardGame, StrategyId } from '@/types';
import { applyGuardrailsToPool, DEFAULT_GUARDRAILS, normalizeGuardrails, PickGuardrails } from './guardrails';
import { containsBannedTerminology } from './terminology';
import { isDefaultTemplateId, isDefaultTemplateName } from './templates';
import { ResearchNote } from './research';
type ResearchSport = ResearchNote['sport'];
import { findBookingCodeCompatibilityIssues } from './codeConverter';

export type ActionRiskLevel = 'reversible' | 'writes_saved' | 'destructive';

export type AgentActionName =
  | 'set_filters'
  | 'toggle_sport'
  | 'reset_filters'
  | 'save_filter_template'
  | 'update_filter_template'
  | 'delete_filter_template'
  | 'apply_template'
  | 'set_strategy'
  | 'set_guardrails'
  | 'add_picks'
  | 'remove_leg'
  | 'clear_slip'
  | 'grey_leg'
  | 'lock_leg'
  | 'swap_leg'
  | 'save_slip'
  | 'rename_slip'
  | 'delete_slip'
  | 'generate_book_code'
  | 'share_slip'
  | 'navigate'
  | 'open_modal'
  | 'scroll_to'
  | 'change_setting'
  | 'add_research_note'
  | 'update_research_note'
  | 'delete_research_note';

export interface ValidatedAgentAction {
  name: AgentActionName;
  args: Record<string, unknown>;
  riskLevel: ActionRiskLevel;
  description: string;
}

export interface RejectedAgentAction {
  name: string;
  reason: string;
}

export interface AgentActionDefinition {
  name: AgentActionName;
  riskLevel: ActionRiskLevel;
  description: string;
  validate: (args: Record<string, unknown>) => { ok: true; args: Record<string, unknown> } | { ok: false; error: string };
}

const VALID_SPORTS = new Set<Sport>(['football', 'tennis', 'basketball']);
const VALID_RESEARCH_SPORTS = new Set<ResearchSport>(['football', 'tennis', 'basketball', 'general']);
const VALID_STRATEGIES = new Set<StrategyId>(['autonomous', 'barbell', 'best_per_game']);
const ALLOWED_ROUTES = new Set<string>(['/']);
const ALLOWED_MODALS = new Set<string>([
  'betslip',
  'settings',
  'account',
  'saved_slips',
  'results',
  'research',
  'guardrails',
]);
const ALLOWED_SCROLL_TARGETS = new Set<string>([
  'top',
  'filters',
  'strategy',
  'games',
  'account',
  'coach',
]);
const ALLOWED_NON_SECRET_SETTINGS = new Set<string>([
  'selectedCompany',
  'stake',
  'pickCount',
  'timeframeHours',
  'useResearchNotes',
  'cashoutOnly',
  'requireFullMarketData',
  'selectedLeague',
]);

const FORBIDDEN_MANUAL_REFUSAL =
  'For your security, the agent cannot view or change AI keys, vault passphrases, passwords, or delete your account. Do this manually in Settings → AI Key Vault or Account Panel.';

export function detectForbiddenSensitiveIntent(
  name: string,
  args: Record<string, unknown>
): string | null {
  const lowerName = name.trim().toLowerCase();
  const forbiddenNames = [
    'view_key',
    'get_key',
    'read_key',
    'set_key',
    'change_key',
    'update_key',
    'delete_key',
    'set_passphrase',
    'change_passphrase',
    'unlock_vault',
    'view_passphrase',
    'change_password',
    'reset_password',
    'delete_account',
    'export_keys',
    'read_env',
  ];
  if (
    forbiddenNames.includes(lowerName) ||
    /api_?key|passphrase|password|delete_?account|user_key_blob/i.test(lowerName)
  ) {
    return FORBIDDEN_MANUAL_REFUSAL;
  }

  if (lowerName === 'change_setting') {
    const key = typeof args.key === 'string' ? args.key : '';
    if (/key|passphrase|password|secret|token|blob|account/i.test(key)) {
      return FORBIDDEN_MANUAL_REFUSAL;
    }
  }
  return null;
}

function asObj(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function asTrimmedString(val: unknown, maxLen: number = 120): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!s || s.length > maxLen) return null;
  return s;
}

export const AGENT_ACTION_REGISTRY: Record<AgentActionName, AgentActionDefinition> = {
  set_filters: {
    name: 'set_filters',
    riskLevel: 'reversible',
    description: 'Update active market or top-level filter criteria',
    validate(args) {
      const patch: Record<string, unknown> = {};
      if (args.cashoutOnly !== undefined) {
        if (typeof args.cashoutOnly !== 'boolean') return { ok: false, error: 'cashoutOnly must be boolean' };
        patch.cashoutOnly = args.cashoutOnly;
      }
      if (args.requireFullMarketData !== undefined) {
        if (typeof args.requireFullMarketData !== 'boolean') {
          return { ok: false, error: 'requireFullMarketData must be boolean' };
        }
        patch.requireFullMarketData = args.requireFullMarketData;
      }
      if (args.pickCount !== undefined) {
        if (typeof args.pickCount !== 'number' || !Number.isFinite(args.pickCount) || args.pickCount < 1 || args.pickCount > 100) {
          return { ok: false, error: 'pickCount must be between 1 and 100' };
        }
        patch.pickCount = Math.round(args.pickCount);
      }
      if (args.timeframeHours !== undefined && args.timeframeHours !== null) {
        if (typeof args.timeframeHours !== 'number' || !Number.isFinite(args.timeframeHours) || args.timeframeHours <= 0) {
          return { ok: false, error: 'timeframeHours must be positive number or null' };
        }
        patch.timeframeHours = args.timeframeHours;
      } else if (args.timeframeHours === null) {
        patch.timeframeHours = null;
      }
      if (args.searchQuery !== undefined) {
        if (typeof args.searchQuery !== 'string' || args.searchQuery.length > 80) {
          return { ok: false, error: 'searchQuery must be string <= 80 chars' };
        }
        patch.searchQuery = args.searchQuery.trim();
      }
      if (args.selectedLeague !== undefined) {
        const lg = asTrimmedString(args.selectedLeague, 100);
        if (!lg) return { ok: false, error: 'selectedLeague must be a non-empty string' };
        patch.selectedLeague = lg;
      }
      if (args.sports !== undefined) {
        const sp = asObj(args.sports);
        if (!sp) return { ok: false, error: 'sports must be an object' };
        patch.sports = sp;
      }
      if (Object.keys(patch).length === 0) {
        return { ok: false, error: 'set_filters requires at least one valid filter property' };
      }
      return { ok: true, args: patch };
    },
  },
  toggle_sport: {
    name: 'toggle_sport',
    riskLevel: 'reversible',
    description: 'Enable or disable Football, Tennis, or Basketball in filters',
    validate(args) {
      const sport = typeof args.sport === 'string' ? (args.sport as Sport) : null;
      if (!sport || !VALID_SPORTS.has(sport)) {
        return { ok: false, error: 'sport must be football, tennis, or basketball' };
      }
      if (args.enabled !== undefined && typeof args.enabled !== 'boolean') {
        return { ok: false, error: 'enabled must be boolean when provided' };
      }
      return {
        ok: true,
        args: { sport, ...(args.enabled !== undefined ? { enabled: args.enabled } : {}) },
      };
    },
  },
  reset_filters: {
    name: 'reset_filters',
    riskLevel: 'reversible',
    description: 'Reset all filters to defaults',
    validate() {
      return { ok: true, args: {} };
    },
  },
  save_filter_template: {
    name: 'save_filter_template',
    riskLevel: 'writes_saved',
    description: 'Save current filters as a reusable template',
    validate(args) {
      const name = asTrimmedString(args.name, 60);
      if (!name) return { ok: false, error: 'name (1-60 chars) is required' };
      if (isDefaultTemplateName(name)) {
        return { ok: false, error: `Cannot overwrite built-in template "${name}"` };
      }
      return { ok: true, args: { name } };
    },
  },
  update_filter_template: {
    name: 'update_filter_template',
    riskLevel: 'writes_saved',
    description: 'Update an existing custom template with current filters',
    validate(args) {
      const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : undefined;
      const name = asTrimmedString(args.name, 60);
      if (!name) return { ok: false, error: 'name (1-60 chars) is required' };
      if ((id && isDefaultTemplateId(id)) || isDefaultTemplateName(name)) {
        return { ok: false, error: 'Built-in default templates cannot be modified' };
      }
      return { ok: true, args: { ...(id ? { id } : {}), name } };
    },
  },
  delete_filter_template: {
    name: 'delete_filter_template',
    riskLevel: 'destructive',
    description: 'Delete a saved custom template',
    validate(args) {
      const id = asTrimmedString(args.id, 80) || undefined;
      const name = asTrimmedString(args.name, 60) || undefined;
      if (!id && !name) return { ok: false, error: 'id or name is required' };
      if ((id && isDefaultTemplateId(id)) || (name && isDefaultTemplateName(name))) {
        return { ok: false, error: 'Built-in default templates cannot be deleted' };
      }
      return { ok: true, args: { ...(id ? { id } : {}), ...(name ? { name } : {}) } };
    },
  },
  apply_template: {
    name: 'apply_template',
    riskLevel: 'reversible',
    description: 'Apply a built-in or saved template to active filters',
    validate(args) {
      const id = asTrimmedString(args.id, 80) || undefined;
      const name = asTrimmedString(args.name, 60) || undefined;
      if (!id && !name) return { ok: false, error: 'id or name is required' };
      return { ok: true, args: { ...(id ? { id } : {}), ...(name ? { name } : {}) } };
    },
  },
  set_strategy: {
    name: 'set_strategy',
    riskLevel: 'reversible',
    description: 'Switch pick strategy (Autonomous, Barbell, or Best Pick per game)',
    validate(args) {
      const s = typeof args.strategy === 'string' ? (args.strategy as StrategyId) : null;
      if (!s || !VALID_STRATEGIES.has(s)) {
        return { ok: false, error: 'strategy must be autonomous, barbell, or best_per_game' };
      }
      return { ok: true, args: { strategy: s } };
    },
  },
  set_guardrails: {
    name: 'set_guardrails',
    riskLevel: 'writes_saved',
    description: 'Update user pick guardrails settings',
    validate(args) {
      const raw = asObj(args.guardrails ?? args);
      if (!raw || Object.keys(raw).length === 0) {
        return { ok: false, error: 'guardrails object is required' };
      }
      return { ok: true, args: { guardrails: raw } };
    },
  },
  add_picks: {
    name: 'add_picks',
    riskLevel: 'reversible',
    description: 'Add selected picks or build strategy picks into slip',
    validate(args) {
      if (args.count !== undefined) {
        if (typeof args.count !== 'number' || !Number.isFinite(args.count) || args.count < 1 || args.count > 100) {
          return { ok: false, error: 'count must be 1-100' };
        }
      }
      if (args.picks !== undefined && !Array.isArray(args.picks)) {
        return { ok: false, error: 'picks must be an array' };
      }
      if (!args.picks && args.count === undefined && typeof args.targetInstruction !== 'string') {
        return { ok: false, error: 'add_picks requires picks, count, or targetInstruction' };
      }
      return { ok: true, args };
    },
  },
  remove_leg: {
    name: 'remove_leg',
    riskLevel: 'reversible',
    description: 'Remove a leg from the active betslip',
    validate(args) {
      const gameId = asTrimmedString(args.gameId, 120) || undefined;
      const teamName = asTrimmedString(args.teamName, 120) || undefined;
      if (!gameId && !teamName) return { ok: false, error: 'gameId or teamName is required' };
      return { ok: true, args: { ...(gameId ? { gameId } : {}), ...(teamName ? { teamName } : {}) } };
    },
  },
  clear_slip: {
    name: 'clear_slip',
    riskLevel: 'destructive',
    description: 'Clear all matches from the active betslip',
    validate() {
      return { ok: true, args: {} };
    },
  },
  grey_leg: {
    name: 'grey_leg',
    riskLevel: 'reversible',
    description: 'Mute/grey out or un-grey a leg in the betslip',
    validate(args) {
      const gameId = asTrimmedString(args.gameId, 120);
      if (!gameId) return { ok: false, error: 'gameId is required' };
      const greyed = args.greyed !== undefined ? Boolean(args.greyed) : true;
      return { ok: true, args: { gameId, greyed } };
    },
  },
  lock_leg: {
    name: 'lock_leg',
    riskLevel: 'reversible',
    description: 'Lock or unlock a leg in the betslip so shuffles keep it',
    validate(args) {
      const gameId = asTrimmedString(args.gameId, 120);
      if (!gameId) return { ok: false, error: 'gameId is required' };
      const locked = args.locked !== undefined ? Boolean(args.locked) : true;
      return { ok: true, args: { gameId, locked } };
    },
  },
  swap_leg: {
    name: 'swap_leg',
    riskLevel: 'reversible',
    description: 'Swap a leg in the betslip for another fixture pick',
    validate(args) {
      const newGameId = asTrimmedString(args.newGameId, 120);
      if (!newGameId) return { ok: false, error: 'newGameId is required' };
      const oldGameId = asTrimmedString(args.oldGameId, 120) || undefined;
      const pick = asTrimmedString(args.pick, 60) || undefined;
      const marketName = asTrimmedString(args.marketName, 80) || undefined;
      return {
        ok: true,
        args: { newGameId, ...(oldGameId ? { oldGameId } : {}), ...(pick ? { pick } : {}), ...(marketName ? { marketName } : {}) },
      };
    },
  },
  save_slip: {
    name: 'save_slip',
    riskLevel: 'writes_saved',
    description: 'Save the active betslip to Saved Slips',
    validate(args) {
      const name = asTrimmedString(args.name, 80);
      if (!name) return { ok: false, error: 'slip name is required' };
      return { ok: true, args: { name } };
    },
  },
  rename_slip: {
    name: 'rename_slip',
    riskLevel: 'reversible',
    description: 'Rename an existing saved betslip',
    validate(args) {
      const newName = asTrimmedString(args.newName, 80);
      const id = asTrimmedString(args.id, 80) || undefined;
      const oldName = asTrimmedString(args.oldName, 80) || undefined;
      if (!newName || (!id && !oldName)) {
        return { ok: false, error: 'newName and either id or oldName are required' };
      }
      return { ok: true, args: { newName, ...(id ? { id } : {}), ...(oldName ? { oldName } : {}) } };
    },
  },
  delete_slip: {
    name: 'delete_slip',
    riskLevel: 'destructive',
    description: 'Delete a saved betslip',
    validate(args) {
      const id = asTrimmedString(args.id, 80) || undefined;
      const name = asTrimmedString(args.name, 80) || undefined;
      if (!id && !name) return { ok: false, error: 'id or name is required' };
      return { ok: true, args: { ...(id ? { id } : {}), ...(name ? { name } : {}) } };
    },
  },
  generate_book_code: {
    name: 'generate_book_code',
    riskLevel: 'reversible',
    description: 'Generate a SportyBet Kenya booking code for supported football legs',
    validate(args) {
      const bookie = typeof args.bookie === 'string' ? args.bookie.trim() : 'sportybet:ke';
      if (bookie !== 'sportybet:ke') {
        return { ok: false, error: 'Only sportybet:ke booking codes are supported' };
      }
      return { ok: true, args: { bookie: 'sportybet:ke' } };
    },
  },
  share_slip: {
    name: 'share_slip',
    riskLevel: 'reversible',
    description: 'Copy shareable slip summary to clipboard',
    validate() {
      return { ok: true, args: { method: 'copy' } };
    },
  },
  navigate: {
    name: 'navigate',
    riskLevel: 'reversible',
    description: 'Navigate to an allowlisted app route',
    validate(args) {
      const p = asTrimmedString(args.path, 80);
      if (!p || !ALLOWED_ROUTES.has(p)) {
        return { ok: false, error: `Route "${String(args.path || '')}" is not on the allowlist` };
      }
      return { ok: true, args: { path: p } };
    },
  },
  open_modal: {
    name: 'open_modal',
    riskLevel: 'reversible',
    description: 'Open an app drawer or modal',
    validate(args) {
      const modal = asTrimmedString(args.modal, 40);
      if (!modal || !ALLOWED_MODALS.has(modal)) {
        return { ok: false, error: `Modal "${String(args.modal || '')}" is not supported` };
      }
      return { ok: true, args: { modal } };
    },
  },
  scroll_to: {
    name: 'scroll_to',
    riskLevel: 'reversible',
    description: 'Scroll view to a page section',
    validate(args) {
      const target = asTrimmedString(args.target, 40);
      if (!target || !ALLOWED_SCROLL_TARGETS.has(target)) {
        return { ok: false, error: `Scroll target "${String(args.target || '')}" is not valid` };
      }
      return { ok: true, args: { target } };
    },
  },
  change_setting: {
    name: 'change_setting',
    riskLevel: 'writes_saved',
    description: 'Change a non-secret app preference',
    validate(args) {
      const key = asTrimmedString(args.key, 60);
      if (!key || !ALLOWED_NON_SECRET_SETTINGS.has(key)) {
        return { ok: false, error: `Setting "${String(args.key || '')}" is not a valid non-secret setting` };
      }
      const value = args.value;
      if (
        value !== null &&
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        return { ok: false, error: 'Setting value must be primitive or null' };
      }
      if (key === 'stake' && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) {
        return { ok: false, error: 'stake must be a positive number' };
      }
      if (key === 'pickCount' && (typeof value !== 'number' || value < 1 || value > 100)) {
        return { ok: false, error: 'pickCount must be between 1 and 100' };
      }
      return { ok: true, args: { key, value } };
    },
  },
  add_research_note: {
    name: 'add_research_note',
    riskLevel: 'writes_saved',
    description: 'Create a research note for a sport or fixture',
    validate(args) {
      const sport = typeof args.sport === 'string' ? (args.sport as ResearchSport) : 'general';
      if (!VALID_RESEARCH_SPORTS.has(sport)) {
        return { ok: false, error: 'sport must be football, tennis, basketball, or general' };
      }
      const title = asTrimmedString(args.title, 160);
      const body = asTrimmedString(args.body, 20_000);
      if (!title || !body) {
        return { ok: false, error: 'title and body are required' };
      }
      const tags = Array.isArray(args.tags)
        ? args.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 12)
        : [];
      const eventId = typeof args.eventId === 'string' && args.eventId.trim() ? args.eventId.trim() : null;
      const expiresOn = typeof args.expiresOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.expiresOn)
        ? args.expiresOn
        : null;
      return { ok: true, args: { sport, title, body, tags, eventId, expiresOn } };
    },
  },
  update_research_note: {
    name: 'update_research_note',
    riskLevel: 'writes_saved',
    description: 'Edit an existing research note',
    validate(args) {
      const id = asTrimmedString(args.id, 80);
      if (!id) return { ok: false, error: 'note id is required' };
      const patch: Record<string, unknown> = { id };
      if (args.title !== undefined) {
        const title = asTrimmedString(args.title, 160);
        if (!title) return { ok: false, error: 'invalid title' };
        patch.title = title;
      }
      if (args.body !== undefined) {
        const body = asTrimmedString(args.body, 20_000);
        if (!body) return { ok: false, error: 'invalid body' };
        patch.body = body;
      }
      if (args.sport !== undefined) {
        if (typeof args.sport !== 'string' || !VALID_RESEARCH_SPORTS.has(args.sport as ResearchSport)) {
          return { ok: false, error: 'invalid sport' };
        }
        patch.sport = args.sport;
      }
      if (args.tags !== undefined) {
        if (!Array.isArray(args.tags)) return { ok: false, error: 'tags must be string array' };
        patch.tags = args.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 12);
      }
      if (Object.keys(patch).length <= 1) {
        return { ok: false, error: 'update_research_note requires at least one field to update' };
      }
      return { ok: true, args: patch };
    },
  },
  delete_research_note: {
    name: 'delete_research_note',
    riskLevel: 'destructive',
    description: 'Delete a research note',
    validate(args) {
      const id = asTrimmedString(args.id, 80);
      if (!id) return { ok: false, error: 'note id is required' };
      return { ok: true, args: { id } };
    },
  },
};

export const ALL_AGENT_ACTION_NAMES = Object.keys(AGENT_ACTION_REGISTRY) as AgentActionName[];

export function validateSingleAgentAction(
  rawAction: unknown
):
  | { ok: true; action: ValidatedAgentAction }
  | { ok: false; reason: string; forbidden?: boolean } {
  const obj = asObj(rawAction);
  if (!obj) return { ok: false, reason: 'Action entry is not an object' };
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return { ok: false, reason: 'Action missing name' };
  const args = asObj(obj.args) || {};

  const forbiddenMsg = detectForbiddenSensitiveIntent(name, args);
  if (forbiddenMsg) {
    return { ok: false, reason: forbiddenMsg, forbidden: true };
  }

  const def = AGENT_ACTION_REGISTRY[name as AgentActionName];
  if (!def) {
    return { ok: false, reason: `Unknown or disallowed action "${name}"` };
  }

  const res = def.validate(args);
  if (!res.ok) {
    return { ok: false, reason: `${name}: ${res.error}` };
  }

  return {
    ok: true,
    action: {
      name: def.name,
      args: res.args,
      riskLevel: def.riskLevel,
      description: def.description,
    },
  };
}

export function validateAgentResponsePayload(
  parsed: Record<string, unknown>,
  options: {
    availableGameIds?: string[];
    guardrails?: PickGuardrails;
  } = {}
):
  | {
      ok: true;
      result: {
        reply: string;
        actions: ValidatedAgentAction[];
        rejectedActions: RejectedAgentAction[];
        proposedPicks: SelectedPick[];
        droppedByGuardrails: number;
      };
    }
  | { ok: false; error: string } {
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  const rawActions = Array.isArray(parsed.actions) ? [...parsed.actions] : [];
  if (rawActions.length === 0 && typeof parsed.action === 'string' && parsed.action !== 'none') {
    rawActions.push({
      name: parsed.action,
      args: parsed.slipNameToSave ? { name: parsed.slipNameToSave } : {},
    });
  }

  if (!reply && rawActions.length === 0) {
    return { ok: false, error: 'Agent response must include "reply" or "actions".' };
  }

  if (reply && containsBannedTerminology(reply)) {
    return { ok: false, error: 'Agent reply used prohibited gambling claim wording.' };
  }

  const actions: ValidatedAgentAction[] = [];
  const rejectedActions: RejectedAgentAction[] = [];
  const refusalMessages: string[] = [];

  for (const item of rawActions) {
    const checked = validateSingleAgentAction(item);
    if (checked.ok) {
      actions.push(checked.action);
    } else {
      const name = typeof (item as { name?: unknown })?.name === 'string' ? (item as { name: string }).name : 'unknown';
      rejectedActions.push({ name, reason: checked.reason });
      if (checked.forbidden && !refusalMessages.includes(checked.reason)) {
        refusalMessages.push(checked.reason);
      }
    }
  }

  let proposedPicks: SelectedPick[] = [];
  let droppedByGuardrails = 0;

  if (Array.isArray(parsed.proposedPicks)) {
    const allowedSet =
      options.availableGameIds && options.availableGameIds.length > 0
        ? new Set(options.availableGameIds)
        : null;

    const validShape = parsed.proposedPicks.filter((p): p is SelectedPick => {
      if (!p || typeof p !== 'object') return false;
      const pick = p as Partial<SelectedPick>;
      if (typeof pick.gameId !== 'string' || !pick.gameId) return false;
      if (allowedSet && !allowedSet.has(pick.gameId)) return false;
      if (typeof pick.odd !== 'number' || !Number.isFinite(pick.odd) || pick.odd <= 1.0) return false;
      return typeof pick.pick === 'string' && typeof pick.marketName === 'string';
    });

    if (validShape.length > 0) {
      const guardrails = normalizeGuardrails(options.guardrails || DEFAULT_GUARDRAILS);
      const checked = applyGuardrailsToPool(
        validShape.map((pick) => ({ pick })),
        guardrails
      );
      proposedPicks = checked.kept.map((c) => c.pick);
      droppedByGuardrails = checked.droppedCount;
    }
  }

  const finalReply = [reply, ...refusalMessages].filter(Boolean).join('\n\n');
  return {
    ok: true,
    result: {
      reply: finalReply || 'Ready.',
      actions,
      rejectedActions,
      proposedPicks,
      droppedByGuardrails,
    },
  };
}

export interface AgentExecutionHooks {
  isAuthenticated: boolean;
  activeSlip: SelectedPick[];
  availableGames?: StandardGame[];
  setFilters: (patch: Partial<FilterStateV2>) => void;
  toggleSport: (sport: Sport, enabled?: boolean) => void;
  resetFilters: () => void;
  applyTemplate: (identifier: { id?: string; name?: string }) => { ok: boolean; message: string };
  saveTemplate: (name: string) => Promise<{ ok: boolean; message: string }>;
  updateTemplate: (args: { id?: string; name: string }) => Promise<{ ok: boolean; message: string }>;
  deleteTemplate: (args: { id?: string; name?: string }) => Promise<{ ok: boolean; message: string }>;
  setStrategy: (strategy: StrategyId) => void;
  setGuardrails: (patch: Partial<PickGuardrails>) => Promise<{ ok: boolean; message: string }>;
  addPicks: (args: { picks?: unknown[]; count?: number; targetInstruction?: string }) => { ok: boolean; message: string; undo?: () => void };
  removeLeg: (args: { gameId?: string; teamName?: string }) => { ok: boolean; message: string; undo?: () => void };
  clearSlip: () => { ok: boolean; message: string; undo?: () => void };
  greyLeg: (gameId: string, greyed: boolean) => { ok: boolean; message: string; undo?: () => void };
  lockLeg: (gameId: string, locked: boolean) => { ok: boolean; message: string; undo?: () => void };
  swapLeg: (args: { oldGameId?: string; newGameId: string; pick?: string; marketName?: string }) => { ok: boolean; message: string; undo?: () => void };
  saveSlip: (name: string) => { ok: boolean; message: string };
  renameSlip: (args: { id?: string; oldName?: string; newName: string }) => { ok: boolean; message: string };
  deleteSlip: (args: { id?: string; name?: string }) => { ok: boolean; message: string };
  generateBookCode: () => Promise<{ ok: boolean; message: string }>;
  shareSlip: () => Promise<{ ok: boolean; message: string }>;
  navigate: (path: string) => void;
  openModal: (modal: string) => void;
  scrollTo: (target: string) => void;
  changeSetting: (key: string, value: unknown) => { ok: boolean; message: string; undo?: () => void };
  addResearchNote: (note: Omit<ResearchNote, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) => Promise<{ ok: boolean; message: string }>;
  updateResearchNote: (args: { id: string; title?: string; body?: string; sport?: ResearchSport; tags?: string[] }) => Promise<{ ok: boolean; message: string }>;
  deleteResearchNote: (id: string) => Promise<{ ok: boolean; message: string }>;
}

export interface AgentActionExecutionOutcome {
  ok: boolean;
  action: ValidatedAgentAction;
  logLine: string;
  requiresConfirmation?: boolean;
  undo?: () => void;
}

export async function executeAgentAction(
  action: ValidatedAgentAction,
  hooks: AgentExecutionHooks,
  options: { confirmed?: boolean } = {}
): Promise<AgentActionExecutionOutcome> {
  if (action.riskLevel === 'destructive' && !options.confirmed) {
    return {
      ok: true,
      action,
      requiresConfirmation: true,
      logLine: `Confirmation required to ${action.description.toLowerCase()}`,
    };
  }

  switch (action.name) {
    case 'set_filters': {
      hooks.setFilters(action.args as Partial<FilterStateV2>);
      return { ok: true, action, logLine: 'Updated active filters' };
    }
    case 'toggle_sport': {
      const sport = action.args.sport as Sport;
      const enabled = action.args.enabled as boolean | undefined;
      hooks.toggleSport(sport, enabled);
      return {
        ok: true,
        action,
        logLine: `Toggled ${sport} ${enabled === undefined ? '' : enabled ? 'on' : 'off'}`.trim(),
        undo: () => hooks.toggleSport(sport, enabled === undefined ? undefined : !enabled),
      };
    }
    case 'reset_filters': {
      hooks.resetFilters();
      return { ok: true, action, logLine: 'Reset all filters to defaults' };
    }
    case 'save_filter_template': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to save templates' };
      }
      const res = await hooks.saveTemplate(String(action.args.name));
      return {
        ok: res.ok,
        action,
        logLine: res.ok ? `Saved template '${String(action.args.name)}'` : res.message,
      };
    }
    case 'update_filter_template': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to update templates' };
      }
      const res = await hooks.updateTemplate({
        id: action.args.id as string | undefined,
        name: String(action.args.name),
      });
      return {
        ok: res.ok,
        action,
        logLine: res.ok ? `Updated template '${String(action.args.name)}'` : res.message,
      };
    }
    case 'delete_filter_template': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to delete templates' };
      }
      const res = await hooks.deleteTemplate({
        id: action.args.id as string | undefined,
        name: action.args.name as string | undefined,
      });
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'apply_template': {
      const res = hooks.applyTemplate({
        id: action.args.id as string | undefined,
        name: action.args.name as string | undefined,
      });
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'set_strategy': {
      const st = action.args.strategy as StrategyId;
      hooks.setStrategy(st);
      return { ok: true, action, logLine: `Selected strategy '${st}'` };
    }
    case 'set_guardrails': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to save guardrails' };
      }
      const res = await hooks.setGuardrails(action.args.guardrails as Partial<PickGuardrails>);
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'add_picks': {
      const res = hooks.addPicks(action.args as { picks?: unknown[]; count?: number; targetInstruction?: string });
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'remove_leg': {
      const res = hooks.removeLeg(action.args as { gameId?: string; teamName?: string });
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'clear_slip': {
      const res = hooks.clearSlip();
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'grey_leg': {
      const res = hooks.greyLeg(String(action.args.gameId), Boolean(action.args.greyed));
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'lock_leg': {
      const res = hooks.lockLeg(String(action.args.gameId), Boolean(action.args.locked));
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'swap_leg': {
      const res = hooks.swapLeg(action.args as { oldGameId?: string; newGameId: string; pick?: string; marketName?: string });
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'save_slip': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to save slips' };
      }
      const res = hooks.saveSlip(String(action.args.name));
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'rename_slip': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to rename slips' };
      }
      const res = hooks.renameSlip(action.args as { id?: string; oldName?: string; newName: string });
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'delete_slip': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to delete slips' };
      }
      const res = hooks.deleteSlip(action.args as { id?: string; name?: string });
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'generate_book_code': {
      const issues = findBookingCodeCompatibilityIssues(hooks.activeSlip);
      if (issues.length > 0) {
        return {
          ok: false,
          action,
          logLine: 'Booking codes are not supported for these markets yet.',
        };
      }
      const res = await hooks.generateBookCode();
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'share_slip': {
      const res = await hooks.shareSlip();
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'navigate': {
      const path = String(action.args.path);
      hooks.navigate(path);
      return { ok: true, action, logLine: `Navigated to ${path}` };
    }
    case 'open_modal': {
      const modal = String(action.args.modal);
      hooks.openModal(modal);
      return { ok: true, action, logLine: `Opened ${modal}` };
    }
    case 'scroll_to': {
      const target = String(action.args.target);
      hooks.scrollTo(target);
      return { ok: true, action, logLine: `Scrolled to ${target}` };
    }
    case 'change_setting': {
      const res = hooks.changeSetting(String(action.args.key), action.args.value);
      return { ok: res.ok, action, logLine: res.message, undo: res.undo };
    }
    case 'add_research_note': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to add research notes' };
      }
      const res = await hooks.addResearchNote({
        sport: action.args.sport as ResearchSport,
        title: String(action.args.title),
        body: String(action.args.body),
        tags: (action.args.tags as string[]) || [],
        eventId: (action.args.eventId as string | null) ?? null,
        expiresOn: (action.args.expiresOn as string | null) ?? null,
      });
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'update_research_note': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to update research notes' };
      }
      const res = await hooks.updateResearchNote(
        action.args as { id: string; title?: string; body?: string; sport?: ResearchSport; tags?: string[] }
      );
      return { ok: res.ok, action, logLine: res.message };
    }
    case 'delete_research_note': {
      if (!hooks.isAuthenticated) {
        return { ok: false, action, logLine: 'Sign in to delete research notes' };
      }
      const res = await hooks.deleteResearchNote(String(action.args.id));
      return { ok: res.ok, action, logLine: res.message };
    }
  }
}
