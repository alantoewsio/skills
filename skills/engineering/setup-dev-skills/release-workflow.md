# Sync statuses in the release workflow

How setup adds the `/sync-shipped` script to a GitHub project's release workflow, so **Ideas** and **Issues** become `done` and `shipped` with every release.

It has to be a step inside the workflow that makes the release. A tag or release made with GitHub's built-in workflow token starts no other workflow, so a separate one triggered by the tag would never run.

## What to change

1. **The script**: copy `../sync-shipped/scripts/sync-shipped.mjs` (the `sync-shipped` skill beside this one) to `.github/scripts/sync-shipped.mjs`, unchanged. It has no dependencies.
2. **The step**, last in the job that makes the release, so that a failed status write can't stop anything else:

   ```yaml
   - name: Mark merged and released work
     run: |
       git fetch origin --tags --force
       node .github/scripts/sync-shipped.mjs
     env:
       GH_TOKEN: ${{ github.token }}
   ```

   When several jobs publish parts of one release, put the step in a job of its own that `needs` them all, with its own checkout.
3. **The checkout** in that job: `fetch-depth: 0`, since the script compares commits with tags and refuses a shallow clone.
4. **The job's permissions**: `issues: write`, plus `contents: read` and `pull-requests: read` unless the job already has more. Adding a `permissions` block to a job that had none takes away every permission it doesn't list, so carry over what the release step needs.

## A private releases repo

When the tracker doc names a **Releases repo** that is private, the built-in token can't read it. Tell the user the step needs a token of their own, saved as a repo secret and passed as `GH_TOKEN`: read access to the releases repo's contents, and read and write access to this repo's issues, with read access to its contents and pull requests. They create it themselves.

## Running setup again

A workflow that already names `sync-shipped.mjs` has the step: don't add a second one. If the copied script differs from the skill's, show that it is out of date and replace it on a yes.
