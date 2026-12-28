# Making a release

For the maintainer of this catalog. A release is the content of `main` at one moment, with a number, a list of hashes and a signature. It lives on the branch `release`. `main` stays the branch where work is merged.

`release.json` holds the number (`sequence`, always one higher), a hash for each of `connectors/`, `plugins/` and `translations/` (`tree`), and a hash per item (`modules`). `release.json.sig` is an SSH signature over that file, for the namespace `tailr-catalog-release@tailr.nl`.

## Make and publish

```bash
git switch main && git pull
node scripts/release.mjs           # shows what changed, asks, signs, and prepares the local branch release
node scripts/release.mjs --push    # checks the prepared release again and publishes it
```

Read the list of changes before you sign: the signature says that you did. The first command never pushes. If you made a mistake, merge the correction and run it again; the number goes up by one more.

The script stops, without changing anything, when:

- the working folder has uncommitted changes, or the commit is not on `main` at GitHub;
- there is a hidden file, a symlink or a submodule in one of the three folders;
- the signature does not belong to the expected key, or the finished release does not match its files.

**Back to older content:** check out that commit of `main` (`git switch --detach <commit>`) and make a release from it. It gets a new, higher number.

## The two keys

The public keys are in `scripts/release-keys.json`. The private keys are never in this repository or in GitHub.

**The work key** signs every normal release. It stays in 1Password:

1. In 1Password: *New item → SSH Key → Add private key → Generate a new key → Ed25519*.
2. Turn on the SSH agent: *Settings → Developer → Use the SSH agent*. A key outside your personal vault also needs a line in the [agent configuration](https://developer.1password.com/docs/ssh/agent/config/).
3. Copy the public key (`ssh-ed25519 AAAA…`) to `work` in `scripts/release-keys.json`.
4. Point the terminal to that agent before you run the script:

   ```bash
   export SSH_AUTH_SOCK="$HOME/Library/Group Containers/2BUA8C4S2C.com.1password/t/agent.sock"
   ```

**The reserve key** is for the day the work key is lost or must be withdrawn. Make it on a hardware key that you keep somewhere else:

```bash
ssh-keygen -t ed25519-sk -O resident -C tailr-reserve -f ~/.ssh/tailr-reserve
```

The `ssh-keygen` that comes with macOS may not support hardware keys; the one from Homebrew (`brew install openssh`) does. The hardware key must support Ed25519. Copy the content of `~/.ssh/tailr-reserve.pub` to `reserve`. The file `~/.ssh/tailr-reserve` only works together with the hardware key; `ssh-keygen -K` gets it back from the hardware key.

Merge the public keys to `main`. Then make a release with each key once, to see that both work.

## Using the reserve key

```bash
node scripts/release.mjs --reserve --key ~/.ssh/tailr-reserve
```

Try this once a year.

**Withdraw a key.** Only a release signed with the reserve key can do this. Servers that receive it no longer accept the withdrawn key:

```bash
ssh-keygen -lf <file with the public key>      # shows SHA256:…
node scripts/release.mjs --reserve --key ~/.ssh/tailr-reserve --revoke SHA256:…
```

Keep signing with the reserve key until there is a Tailr Core version that knows the new work key and people have it. Every release you sign with the reserve key repeats the withdrawn keys; a release signed with the work key does not.

**Replace a key as planned.** First release a Tailr Core version that knows the new public key next to the old one. When people have it, change `scripts/release-keys.json`. The script no longer recognises the previous release then, so point to it once: `--previous origin/release`.
