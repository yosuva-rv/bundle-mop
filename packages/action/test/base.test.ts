import { describe, expect, it } from 'vitest';
import { chooseBase } from '../src/base.js';

const BASE_TIP = 'a'.repeat(40); // base branch tip the merge was built on
const OLD_BASE = 'b'.repeat(40); // base.sha from the event, possibly older
const HEAD = 'c'.repeat(40); // the PR's own head commit
const pr = { base: { sha: OLD_BASE }, head: { sha: HEAD } };

describe('chooseBase (the default when base-ref is empty)', () => {
  it("uses the merge commit's first parent, so other people's changes on main don't show up (the ais-chat case)", () => {
    expect(chooseBase([BASE_TIP, HEAD], pr)).toEqual({ ref: BASE_TIP, reason: expect.stringContaining('HEAD^1') });
  });

  it("falls back to the event's base commit when the job checked out the PR head, not the merge", () => {
    expect(chooseBase([BASE_TIP], pr)?.ref).toBe(OLD_BASE); // HEAD is the PR head: one parent
    expect(chooseBase([BASE_TIP, 'd'.repeat(40)], pr)?.ref).toBe(OLD_BASE); // a merge, but not of this PR
    expect(chooseBase([], pr)?.ref).toBe(OLD_BASE); // parents unreadable
    expect(chooseBase([BASE_TIP, HEAD], { base: { sha: OLD_BASE } })?.ref).toBe(OLD_BASE); // no head sha in the event
  });

  it('has nothing to compare against outside a pull request', () => {
    expect(chooseBase([BASE_TIP, HEAD], undefined)).toBeUndefined();
  });
});
