# Contributing to the Rayo SMS plugin for Medusa

Bug reports, ideas, documentation fixes and pull requests are welcome.

## Setting up

You need Node.js `24` for development (`.tool-versions` pins the exact version for [asdf](https://asdf-vm.com/) and
[mise](https://mise.jdx.dev/)) and npm, which comes with it. The published plugin supports Node.js `22.23.4` or later.

```bash
git clone https://github.com/<your-username>/rayo-sms-medusa-plugin.git
cd rayo-sms-medusa-plugin
npm ci
```

```text
.
├── .github/workflows/
│   ├── ci.yml                  # Every check, on Node.js 22 and 24, for each pull request and each push to main
│   └── release.yml             # Publishes to npm when a GitHub Release is published
├── integration-tests/          # Run the built plugin in Medusa's Notification Module, and in a small store
├── src/
│   ├── admin/                  # Empty: Medusa's build needs the folder
│   ├── api/hooks/rayo-sms/     # Takes the delivery status callbacks
│   ├── modules/rayo-sms/       # Checks the callbacks' signature and stores the statuses
│   └── providers/rayo-sms/
│       ├── index.ts            # Registers the provider with Medusa
│       ├── service.ts          # Options, sending and error handling
│       └── templates.ts        # Checks and fills the SMS templates
└── test/                       # Unit tests, and a local stand-in for the API
```

## Running the checks

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
```

No test sends an SMS: they all use the local stand-in for the API. The integration tests also need a PostgreSQL server,
where they create a database of their own:

```bash
docker run -d --rm --name rayo-sms-test-db -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55432:5432 postgres:17
DB_PORT=55432 DB_USERNAME=postgres DB_PASSWORD=postgres npm run test:integration
docker stop rayo-sms-test-db
```

When you change a model in `src/modules`, generate its migration with the same database and variables:
`npx medusa plugin:db:generate`.

## Trying the plugin in a store

In this folder, publish the plugin to the local registry that Medusa's commands use. Nothing goes to npm:

```bash
npx medusa plugin:publish
```

In the folder of your Medusa application, the one with `medusa-config.ts`:

```bash
npx medusa plugin:add @rayo-sms/medusa-plugin
```

Then set it up as the [README](README.md#setup) shows, with `simulate: true`. `npx medusa plugin:develop`, in this folder,
rebuilds the plugin on every change and sends it to the store.

## Guidelines

1. **Never send an SMS twice.** Do not repeat a failed send: it may have been delivered.
2. **Keep personal data out of errors and logs.** Never put a mobile number, a message text or a value from a
   notification's `data` in them, nor the API key.
3. **Do not trust `to` and `data`.** They often come from a checkout form.
4. **Use dummy values** in code, tests and commits, such as `306900000001` for a mobile number.
5. **Talk to the API only through [`@rayo-sms/sdk`](https://www.npmjs.com/package/@rayo-sms/sdk).**

## Opening a pull request

Branch from `main`, add tests for what you change, and make sure the checks above pass. Update `README.md` when an option
or a behaviour changes, and add an entry under `[Unreleased]` in `CHANGELOG.md` for everything that users can notice.

## Releasing

Maintainers release from `main`, following [Semantic Versioning](https://semver.org/). Until 1.0, a minor version may
change the plugin's options or behaviour, and a patch version only fixes it.

1. **Open a release pull request.** Run `npm version <version> --no-git-tag-version`, and in `CHANGELOG.md` rename
   `[Unreleased]` to `[<version>] - <date>`, with a new empty `[Unreleased]` above it and the links at the bottom updated.
   Merge it once CI passes.
2. **Publish a GitHub Release** from `main` with the tag `v<version>` (for example `v0.2.0`), titled with the version, and
   the changelog's section as its notes. Tick "Set as a pre-release" for a version with a `-`, such as `0.2.0-beta.1`.
3. **The release workflow publishes it.** `.github/workflows/release.yml` checks that the tagged commit is on `main` and
   that the tag matches `package.json`, runs the checks and publishes to npm: under the `latest` tag, or `next` for a
   pre-release. npm trusts the workflow itself (OIDC), so the repository holds no npm token.
4. **Check the result** on <https://www.npmjs.com/package/@rayo-sms/medusa-plugin>: the version, its provenance and the
   README.

If the workflow fails, fix the cause in a new pull request, delete the GitHub Release and its tag, and publish the release
again. A version that is already on npm can never be published again: release the fix as the next patch version.

**The first release is published by hand**, because npm adds a trusted publisher only to a package that exists. From an
up-to-date `main`, run `npm login` and `npm publish`, and only then publish the GitHub Release: its workflow fails at the
last step, because the version is already on npm, and that is fine.

**Trusted publishing** must be set up before the second release. On npmjs.com, in the package's
**Settings → Trusted Publisher**, choose GitHub Actions with the organization `Rayo-SMS`, the repository
`rayo-sms-medusa-plugin` and the workflow file name `release.yml`, with no environment, and allow **npm publish**. Do it
just before the release: a new trusted publisher expires if no publish uses it within 2 days.

## Reporting bugs or security issues

- **Bugs and ideas:** open a GitHub issue with the steps to reproduce, the versions of Medusa, Node.js and the plugin, and
  what you expected. Issues are public, so leave out API keys, mobile numbers and message texts.
- **Security issues:** do not open a public issue. Write to <support@rayosms.com>.
