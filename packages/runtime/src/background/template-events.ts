/**
 * Events registered through template id-based bindings (lynx-template's
 * setAttribute/addEventListener emit SET_EVENT by raw id — there is no
 * shadow node for the static cell, so removeNode's elementEventSigns walk
 * never sees them).
 *
 * Un-shipped REMOVE_EVENT leaves the cell pinned in the engine's listener
 * registry, which keeps the detached row subtree reachable after the app has
 * dropped it (the web host additionally retains it through DOM parent links).
 * Track here so the batch-scoped teardown (batch-teardown.ts) can ship
 * REMOVE_EVENT + unregister the BG sign at drain, cancelled when a same-batch
 * move re-claims the ids.
 *
 * One element can bind several different events (a slider root binds touch,
 * mouse and cancel handlers on the same view). They are keyed per
 * (type, name); only a rebind of the *same* event supersedes its old sign.
 *
 * Entries leave the store two ways: the whole dying id range at drain
 * (takeTemplateEvents), or one binding whose prop turned into a non-function
 * value (untrackTemplateEvent — the caller ships REMOVE_EVENT right away).
 */

import { unregister } from './event-registry'

export interface TrackedTemplateEvent {
  type: string
  name: string
  sign: string
}

const templateEvents = new Map<number, Map<string, TrackedTemplateEvent>>()

function eventKey(type: string, name: string): string {
  return `${type}\0${name}`
}

/** Called at SET_EVENT emission for a template-internal id. */
export function trackTemplateEvent(id: number, ev: TrackedTemplateEvent): void {
  let events = templateEvents.get(id)
  if (!events) {
    events = new Map()
    templateEvents.set(id, events)
  }
  const key = eventKey(ev.type, ev.name)
  // Rebind: a fresh sign supersedes the stored one — release the old
  // closure now or it leaks in the registry for the session (death only
  // ever reclaims the latest entry).
  const prev = events.get(key)
  if (prev?.sign && prev.sign !== ev.sign)
    unregister(prev.sign)
  events.set(key, ev)
}

/**
 * Drop one tracked binding — a template id whose event prop turned into a
 * non-function value (undefined / null / anything else). Returns the entry so
 * the caller can unregister the sign and ship REMOVE_EVENT; `undefined` when
 * this element never had that event bound.
 */
export function untrackTemplateEvent(id: number, type: string, name: string): TrackedTemplateEvent | undefined {
  const events = templateEvents.get(id)
  if (!events)
    return undefined
  const key = eventKey(type, name)
  const ev = events.get(key)
  if (!ev)
    return undefined
  events.delete(key)
  if (!events.size)
    templateEvents.delete(id)
  return ev
}

/** Collect + forget every tracked event among `ids` (dying id ranges). */
export function takeTemplateEvents(ids: Iterable<number>): Array<{ id: number } & TrackedTemplateEvent> {
  const out: Array<{ id: number } & TrackedTemplateEvent> = []
  for (const id of ids) {
    const events = templateEvents.get(id)
    if (!events)
      continue
    for (const ev of events.values())
      out.push({ id, ...ev })
    templateEvents.delete(id)
  }
  return out
}

/** Reset module state – for testing only. */
export function resetTemplateEvents(): void {
  templateEvents.clear()
}
