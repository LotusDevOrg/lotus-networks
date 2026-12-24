<!-- One network per pull request. For a vulnerability, do not open a pull request: see SECURITY.md. -->

## Network

<!-- Its name, the kinds of items, and its issue ("Closes #…"). -->

## Does the site check the name in the link?

<!-- What you tried: the name of a real link replaced by another, and what opened. Without the names. -->

## Checklist

- [ ] Only `networks/<id>/`, `register.json` and `REGISTER.md` change.
- [ ] The hosts are those I saw the network use.
- [ ] The ids are the permanent ones, from the address or with a `page_id`.
- [ ] `claimed` is answered for every entry of `targets`.
- [ ] The examples are invented: no real person's name, handle or id.
- [ ] `npm run check` passes.
- [ ] Every commit is signed off (`git commit -s`).
