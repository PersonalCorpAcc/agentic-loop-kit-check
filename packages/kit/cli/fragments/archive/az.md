2. **Resolve the repository and find the oldest change with a completed PR**

   ```bash
   # resolve org/project/repo from origin
   ORIGIN="$(git remote get-url origin)"
   # Azure's Clone button gives https://<org>@dev.azure.com/...: drop any user before the host.
   URL="$(printf '%s' "$ORIGIN" | sed -E 's|^https://[^@/]+@|https://|')"
   case "$URL" in
     https://dev.azure.com/*/*/_git/*)
       PARTS="$(printf '%s' "$URL" | sed -E 's|^https://dev\.azure\.com/([^/]+)/([^/]+)/_git/([^/?#]+).*|\1 \2 \3|')" ;;
     https://*.visualstudio.com/*/_git/*)
       PARTS="$(printf '%s' "$URL" | sed -E 's|^https://([^.]+)\.visualstudio\.com/(DefaultCollection/)?([^/]+)/_git/([^/?#]+).*|\1 \3 \4|')" ;;
     git@ssh.dev.azure.com:v3/*/*/* | *@vs-ssh.visualstudio.com:v3/*/*/*)
       PARTS="$(printf '%s' "$URL" | sed -E 's|^[^:]+:v3/([^/]+)/([^/]+)/([^/]+)$|\1 \2 \3|')" ;;
     *) echo "Unrecognised Azure DevOps remote: $ORIGIN"; exit 1 ;;
   esac
   read -r AZ_ORG AZ_PROJECT AZ_REPO <<<"$PARTS"
   # A project or repository name with a space arrives percent-encoded (My%20Project); az wants the name.
   AZ_PROJECT="$(printf '%b' "$(printf '%s' "$AZ_PROJECT" | sed 's/%/\\x/g')")"
   AZ_REPO="$(printf '%b' "$(printf '%s' "$AZ_REPO" | sed 's/%/\\x/g')")"
   AZ_ORG_URL="https://dev.azure.com/$AZ_ORG"
   ```

   List unarchived changes (top-level only, excludes `archive/`):

   ```bash
   find "$REPO_ROOT/openspec/changes" -mindepth 1 -maxdepth 1 -type d -not -name 'archive' | sort
   ```

   If empty, report a blocker and stop.

   List completed PRs:

   ```bash
   az repos pr list --organization "$AZ_ORG_URL" --project "$AZ_PROJECT" --repository "$AZ_REPO" --status completed --query "sort_by(@, &closedDate)[].{name:title,sourceRefName:sourceRefName,closedDate:closedDate,pullRequestId:pullRequestId}"
   ```

   Match each change to a completed PR using its ID and slug as search hints:
   - No match → skip (record as blocked: `no merged PR found`).
   - One match → eligible.
   - Multiple matches → ask the user which PR belongs to that change.

   If nothing is eligible, report a blocker and stop. Otherwise select the eligible change with the **oldest** PR `closedDate` as the candidate.

3. **Confirm the candidate**

   Show the candidate (ID, title, PR ID, merged date) and any blocked changes, then ask:

   ```text
   Oldest unarchived merged change found:
     ID: {change-id}
     Title: {title from resolved PR}
     PR ID: {pullRequestId}
     Merged: {closedDate}

   Proceed with archiving? [yes/no]
   ```

   Stop if the user does not confirm.

4. **Archive the change**

   ```bash
   git checkout -b archive/{change-id}
   ```

   Load `@openspec-archive-change` skill and follow it to archive the change.

5. **Update docs**

   Compare the archived change's specs against `ARCHITECTURE.md` and `DESIGN.md`. If updates are needed, show them and get user approval before applying.

6. **Create the archive PR**

   Stage only what the archive wrote (never the whole tree):

   ```bash
   git add openspec/changes/ ARCHITECTURE.md DESIGN.md
   git commit -m "archive: {title} ({change-id})"
   git push origin archive/{change-id}

   az repos pr create \
     --organization "$AZ_ORG_URL" --project "$AZ_PROJECT" \
     --repository "$AZ_REPO" \
     --source-branch refs/heads/archive/{change-id} \
     --target-branch "refs/heads/$DEFAULT_BRANCH" \
     --title "archive: {title} ({change-id})" \
     --description "Archive SDD artifacts for {change-id} after merge of {sourceRefName}." \
     --auto-complete
   ```

   If work was stashed in step 1, restore it after the PR is created unless the user opts out.

7. **Report**

   Display:

   ```text
   Archive complete

     Change ID: {change-id}
     Title: {title}
     Original PR: {original-pr-link}
     Archive PR: {archive-pr-link}

     Documentation updates:
     - ARCHITECTURE.md: {count} changes applied
     - DESIGN.md: {count} changes applied
   ```

## Rules

- All OpenSpec paths resolve from `git rev-parse --show-toplevel`. Never use `/openspec/...`.
- Only process top-level directories in `$REPO_ROOT/openspec/changes/`; exclude `archive/`.
- Use change ID and slug only as search hints; do not assume the source branch name.
- The oldest eligible merged change is the only candidate: never ask the user which change to archive (but do ask which PR if multiple match one change).
- Never proceed if the selected PR is not completed.
- Never use browser tools or direct web requests for Azure DevOps. Use `az` CLI only, always with `--organization` and `--project`.
- Never invent or guess PR, branch, or merge metadata.
