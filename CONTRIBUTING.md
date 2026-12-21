# Contributing

Thanks for helping. PRs are welcome.

## Contract changes go to sdk-effect

This package is a client for the public `/v1` wire. The wire is defined in
[`sdk-effect`](https://github.com/ozdotcomputer/sdk-effect). Any change to an
endpoint, schema, error or header starts as an issue there, not here.

Docs fixes, tests, tooling and changes to the hand-written client do not need
an issue.

## Generated code

`openapi/`, `fixtures/` and `src/generated.ts` come from the spec and
fixtures the Oz runtime publishes. Do not edit them by hand. `src/generated.ts`
is written by `pnpm generate` from `openapi/device.json`, and CI fails when it
is out of date.

To update them from a checkout of the Oz runtime repo:

```sh
pnpm vendor <oz>/packages/api-contract/openapi/device.json <oz>/edge/oz-pi/testdata/contract
pnpm generate
pnpm check
```

`pnpm vendor` keeps only the `/v1` paths and the schemas they use. Once
`sdk-effect` publishes the spec and fixtures as release assets, they come from
there instead.

PRs that edit generated code are closed with thanks and a pointer to
[`sdk-effect`](https://github.com/ozdotcomputer/sdk-effect).

## Sign your commits (DCO)

Every commit needs a `Signed-off-by` line certifying the
[Developer Certificate of Origin](https://developercertificate.org/):

```sh
git commit -s
```

The DCO check blocks merges without it. There is no CLA.

## Local checks

Node 26 and pnpm 11:

```sh
pnpm install
pnpm check   # lint, typecheck, generated code, tests
pnpm build
```

## Questions

Ask in the Discord for preview builders: https://discord.gg/BMjMadg2V2. GitHub issues are
for bugs and feature requests.

## Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
