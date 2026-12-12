# Security policy

Ink6128 is a static site: the emulator runs entirely in the visitor's browser, with no
server code, no account and no data sent anywhere. What it reads comes from the visitor
(discs, tapes, snapshots, BASIC listings) or from the site itself, and what it keeps stays
in the browser (IndexedDB and localStorage).

## Supported versions

Only the latest version is supported: the site at <https://ink6128.com/>, deployed from
`main`, and the latest release on GitHub. A fix goes into `main` and is deployed once CI
passes; older releases are not patched.

| Version                | Supported |
| ---------------------- | --------- |
| ink6128.com and `main` | Yes       |
| Latest release         | Yes       |
| Earlier releases       | No        |

## What counts as a vulnerability

For example:

- a disc, tape, snapshot or listing that runs script in the page, reads another site's
  data, or reaches past the page's Content-Security-Policy;
- a crafted file that freezes or crashes the browser tab rather than being refused (the
  readers cap what a file may ask for: tape pulses, file sizes);
- a weakness of the service worker that serves another site's content or stale code
  after a fix;
- a supply chain issue: a dependency, a GitHub Actions workflow, the deployment.

A game that misbehaves in the emulator, or software that does not run, is a bug: open an
ordinary issue for it.

## Reporting a vulnerability

Please report it privately, through GitHub's private vulnerability reporting:
[Report a vulnerability](https://github.com/ltoinel/ink6128/security/advisories/new)
(the **Security** tab of the repository, then **Report a vulnerability**). Do not open a
public issue or pull request for it.

Say what is affected, how to reproduce it (a small file or the steps), and what an
attacker gains. Never attach commercial disc images: describe them, or build a minimal file
that shows the problem.

What to expect:

- an acknowledgement within 7 days;
- an assessment, and whether the report is accepted or declined with the reason, within
  30 days;
- for an accepted report, a fix in `main` and on the site as soon as it is ready, a
  security advisory published with it, and credit to the reporter unless they prefer
  otherwise.

This is a project maintained in spare time: there is no bug bounty.
