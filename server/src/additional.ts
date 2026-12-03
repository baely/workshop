import type { AdditionalRepo, AlsoPr } from './api-types.ts';

/**
 * Additional repositories: other repositories a repository's agents get beside their own, to read or to change.
 * Workshop takes no tickets from them through this. One the agents may change gets the ticket's branch and a pull
 * request of its own, which Workshop opens and then leaves to the owner: it doesn't merge it or act on its reviews.
 */

export const MAX_ADDITIONAL = 5;

/** Where the additional repositories are checked out in a run's workspace, beside /work/repo. */
export const ALSO_DIR = '/work/also';

export const additionalOf = (repo: { additional: string }): AdditionalRepo[] => JSON.parse(repo.additional || '[]');
export const alsoPrsOf = (ticket: { also_prs: string }): AlsoPr[] => JSON.parse(ticket.also_prs || '[]');

/** The folder an additional repository is checked out in: its name without the owner. */
export const alsoDir = (fullName: string) => fullName.split('/').pop()!;

/** What the publish step reports for each additional repository the agents may change. */
export interface AlsoPushed {
  also: string;
  /** Commits on the ticket's branch there that its default branch doesn't have. */
  ahead?: number;
  after?: string;
  /** The branch moved there and the agent's commits conflict: the branch they were saved on. */
  rescued?: string;
  failed?: boolean;
}

/**
 * The prepare step with additional repositories: the image's own prepare, then each repository in `$ALSO`
 * (one per line: folder, URL with a read token, clean URL, default branch, 1 when agents may change it).
 * As in the image's prepare, the token is only ever on the command line and the remote is the clean URL.
 * Run as `bash -c <script> prepare`.
 */
export const ALSO_PREPARE = `set -euo pipefail
"\${WORKSHOP_AGENT:-workshop-agent}" prepare
root="\${WORKSHOP_DIR:-/work}/also"
mkdir -p "$root"
while IFS=$'\\t' read -r dir url clean base write; do
  [ -n "$dir" ] || continue
  cd "$root"
  if [ ! -d "$dir/.git" ]; then
    git init -q "$dir"
    git -C "$dir" remote add origin "$clean"
  fi
  cd "$dir"
  git fetch --prune "$url" "+refs/heads/*:refs/remotes/origin/*"
  rm -f .git/FETCH_HEAD
  git config user.name "$GIT_NAME"
  git config user.email "$GIT_EMAIL"
  if [ "$write" != 1 ]; then
    git checkout -q -f --detach "origin/$base"
  elif git rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null; then
    git checkout -q -f -B "$BRANCH" "origin/$BRANCH"
    if [ -n "\${MERGE_BASE:-}" ] && ! git merge -q --no-edit "origin/$base"; then
      git merge --abort
      echo "origin/$base conflicts with $BRANCH in $dir; carrying on without it."
    fi
  else
    git checkout -q -f -B "$BRANCH" "origin/$base"
  fi
  echo "Checked out $dir at $(git rev-parse --short HEAD)"
done <<< "\${ALSO:-}"
`;

/**
 * The publish step with additional repositories: pushes the ticket's branch in each repository in `$ALSO_PUSH`
 * (one per line: folder, full name, URL with a write token, default branch) that has commits of its own, prints
 * one JSON line for each (`AlsoPushed`), then runs the image's own publish. A repository that can't be pushed
 * is reported and never stops the ticket's own push. Run as `bash -c <script> publish`.
 */
export const ALSO_PUBLISH = `set -uo pipefail
root="\${WORKSHOP_DIR:-/work}/also"
# Every step is checked by hand: "set -e" is off inside a function called with "||".
push_also() {
  local name="$1" url="$2" base="$3" ahead seen rescue
  if [ -n "$(git status --porcelain)" ]; then
    git add -A || return 1
    git commit -q -m "Commit changes the agent left uncommitted" || return 1
  fi
  ahead=$(git rev-list --count "origin/$base..HEAD") || return 1
  if [ "$ahead" = 0 ]; then printf '{"also":"%s","ahead":0}\\n' "$name"; return 0; fi
  for _ in 1 2 3; do
    seen=$(git rev-parse -q --verify "refs/remotes/origin/$BRANCH" || true)
    if git push --force-with-lease="refs/heads/$BRANCH:$seen" "$url" "HEAD:refs/heads/$BRANCH"; then
      git update-ref "refs/remotes/origin/$BRANCH" HEAD
      printf '{"also":"%s","ahead":%s,"after":"%s"}\\n' "$name" "$ahead" "$(git rev-parse HEAD)"
      return 0
    fi
    git fetch -q "$url" "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" || return 1
    rm -f .git/FETCH_HEAD
    if ! git merge -q --no-edit "origin/$BRANCH"; then
      git merge --abort
      rescue="$BRANCH-unmerged-$(git rev-parse --short HEAD)"
      git push "$url" "HEAD:refs/heads/$rescue" || return 1
      printf '{"also":"%s","rescued":"%s"}\\n' "$name" "$rescue"
      return 0
    fi
  done
  return 1
}
while IFS=$'\\t' read -r dir name url base; do
  [ -n "$dir" ] && [ -d "$root/$dir/.git" ] || continue
  (cd "$root/$dir" && push_also "$name" "$url" "$base") || printf '{"also":"%s","failed":true}\\n' "$name"
done <<< "\${ALSO_PUSH:-}"
exec "\${WORKSHOP_AGENT:-workshop-agent}" publish
`;
