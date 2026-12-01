# Security policy

Home Calendar sits on a home network and holds private calendar links, so I take reports seriously.

## Reporting a problem

**Please don't open a public issue for a security problem.** Use GitHub's private reporting instead:
the **Security** tab of this repository, then **Report a vulnerability**. Only I can see it.

Helpful to include:

- the Home Calendar version (`magic-calendar version`) and your Pi model;
- what you did, what you expected and what happened;
- whether it needs to be on the same network, or needs the PIN.

Please **never send real calendar links, PINs or screenshots of a real calendar**. Made-up data is fine.

I'll acknowledge a report within a week, and keep you posted while I work on a fix. When a fix ships, the
changelog credits you unless you'd rather stay anonymous.

## Supported versions

| Version | Supported |
|---|---|
| 2.2.x | Yes |
| 2.1.x and earlier | No. Upgrade: 2.1.0 and earlier let any device on the network download the data folder |

## Scope

In scope: the four modules, the installer and upgrader, the `magic-calendar` command and the Docker setup in
this repository. Problems in MagicMirror² itself belong upstream, at
[MagicMirrorOrg/MagicMirror](https://github.com/MagicMirrorOrg/MagicMirror/security).

Out of scope: exposing port 8080 to the internet (please don't), and anything that needs someone to already have
a shell on the Pi.
