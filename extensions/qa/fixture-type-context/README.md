# QA fixture prerequisite contracts

Run `pnpm --filter @razzia/extensions qa:typecheck` for the explicit QA project.
This is a new reproducible command; it does not replace or silently expand any
existing CI job. It first prepares the three ignored locale JSON inputs from
the original ordered 36 locale source files, then runs the unchanged QA compiler
options and file inclusion. Generated locale JSON is not committed.

`application-renderer.d.mts` describes the digest-bound renderer's actual exported
`mount` function. The adjacent contract requires assignability in both directions
against its actual source export. Runtime artifact admission remains separate.

The three exact `@qa-source` names bind the 6aea3009 frozen contract snapshot.
The original four consumers and two server source-revision guards are unchanged.
The snapshot manifest pins every original Git blob and every relative import
rewrite; current application aliases do not enter that historical closure.
The provider facade preserves its original explicit return type. The public
source facade preserves the original nullable source/show/assets projection;
show data uses the original schema, with no opaque replacement type.

The immutable `catalog-admission-20261204/initial-fixture.tsx` is still compiled.
Its original TS2352 Audio-constructor diagnostic remains an explicit unresolved
historical negative. This proposal adds no ignore, exclusion, global DOM type
widening, or passing full-QA claim. Any future negative-fixture test architecture
requires independent admission and must retain the original compiler failure.

## Derived historical source

The complete historical type closure contains 44 original source files from the exact pinned revision. The manifest records original Git blobs, the 21 dependency import literal rebindings, and separate projected source hashes. Two single-return brace insertions and four blank-line changes are proposed as explicit mechanical edits. Original formatting and semantic preservation verification remain required before these derived bytes are qualified. No lint ignore or compiler exclusion is added.
