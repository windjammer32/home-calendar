# Contributing

Thanks for taking an interest. This is a one-person hobby project, so a bit of patience goes a long way.

## Questions, ideas and bugs

- **Something broken?** Open an issue with the **Bug report** form. The output of `magic-calendar logs` (last
  50 lines or so) usually tells me more than a description does.
- **An idea?** Use the **Feature request** form, and tell me the problem you're trying to solve before the
  solution you have in mind.
- **A security problem?** Not in an issue, please. See [SECURITY.md](SECURITY.md).

Keep real calendar links, PINs and pictures of a real calendar out of anything you post. Calendar links work
like passwords.

## Pull requests

Small and focused beats big and sweeping. Before you open one:

1. Open an issue first for anything beyond a small fix, so we agree on the approach before you put the hours in.
2. Build the image and run the security checks on a PC, not on your TV:

   ```bash
   docker build -t hc-test:dev -f release/docker/Dockerfile release
   python3 tools/security-test.py hc-test:dev
   ```

3. Test on a real Pi if your change touches the display, the kiosk or the installer.
4. Add a line to `release/CHANGELOG.md` under an "Unreleased" heading.

House style: plain JavaScript (no build step), tabs for indentation, comments that explain *why*. MagicMirror²
stays pinned to a tested release; bumping it is its own pull request.

By contributing you agree your work is released under the [MIT licence](LICENSE).
