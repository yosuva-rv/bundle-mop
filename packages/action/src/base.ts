// Which commit the PR is compared against when the base-ref input is empty.

export interface PullRequestRefs {
  base?: { sha?: string };
  head?: { sha?: string };
}

export interface BaseChoice {
  ref: string;
  /** Shown in the log, so people can see why this commit. */
  reason: string;
}

/**
 * On `pull_request`, actions/checkout checks out GitHub's merge commit: the PR merged into the base branch. Its first
 * parent is exactly the base the merge was built on, so comparing with it shows only the PR's own changes. The event's
 * `base.sha` is the base branch tip when the event fired; if the base branch moved since (a re-run, or GitHub rebuilt
 * the merge), changes merged by others would show up as this PR's. Teams worked around it with `base-ref: HEAD^1`.
 *
 * `parents` are HEAD's parents. When HEAD isn't that merge (the job checked out the PR head itself), fall back to
 * `base.sha`.
 */
export function chooseBase(parents: string[], pr: PullRequestRefs | undefined): BaseChoice | undefined {
  const head = pr?.head?.sha;
  if (head && parents.length === 2 && parents[1] === head && parents[0]) {
    return { ref: parents[0], reason: 'the base branch this pull request merge commit was built on (HEAD^1)' };
  }
  if (pr?.base?.sha) return { ref: pr.base.sha, reason: "the pull request's base commit" };
  return undefined;
}
