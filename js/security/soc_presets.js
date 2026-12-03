// SOC rules v2, B5 - what the builder does with a preset (pure: no DOM, no network).
// The presets themselves are DATA in soc_presets.json; nothing here is specific to one preset.
import { fromTree, toTree, conditionOf, firstBreach, cloneModel, newGroup } from "./soc_boom.js";

const isGroup = (n) => n && typeof n === "object" && "operator" in n;

/** Every condition type a preset needs, in order. */
export function typesOf(preset) {
  const out = [];
  const walk = (n) => { if (isGroup(n)) n.conditions.forEach(walk); else if (!out.includes(n.type)) out.push(n.type); };
  walk(preset.conditions);
  return out;
}

/** Can this server use the preset? A preset with a condition the registry does not carry yet is not offered (it would do nothing). */
export function presetAvailable(preset, registry) {
  const eventOk = ((registry && registry.events) || []).some((e) => e.value === preset.event_type);
  const missing = typesOf(preset).filter((t) => !conditionOf(registry, t) || !(((registry.event_condition_map || {})[preset.event_type] || []).includes(t)));
  const missingActions = (preset.actions || []).filter((a) => !((registry.event_action_map || {})[preset.event_type] || []).includes(a.action)).map((a) => a.action);
  return { ok: eventOk && !missing.length && !missingActions.length, missing, missingActions };
}

/**
 * Add the preset's conditions to a rule (model root). The preset's top group is ANDed in: when it is itself
 * an ALL group its conditions are merged into the top group (the same meaning, one level less), otherwise it
 * goes in as a group. Returns `{root}` (a new model, the old one is untouched) or `{root: null, breach}`.
 */
export function addPresetTo(root, preset, registry, limits) {
  const copy = cloneModel(root);
  const parsed = fromTree(preset.conditions, registry).root;
  if (parsed.operator === "AND" && !parsed.not) copy.children.push(...parsed.children);
  else copy.children.push(parsed);
  const breach = firstBreach(toTree(copy, registry).tree, limits);
  return breach ? { root: null, breach } : { root: copy, breach: null };
}

/** The model of a preset's conditions on their own (for "replace" and for showing it). */
export function presetModel(preset, registry) {
  const { root } = fromTree(preset.conditions, registry);
  return root.kind === "group" ? root : newGroup("AND");
}

/** Is there anything in the rule that a replace would throw away? */
export function ruleHasContent({ root, actions }) {
  const leaves = (n) => (n.kind === "group" ? n.children.some(leaves) : !!(n.type || n.legacy));
  return leaves(root) || (actions || []).length > 0;
}
