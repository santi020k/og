# Change files

A pull request that changes `@santi020k/og` for its users adds a change file here:

```bash
quality release add minor --message "Print compact JSON reports with --compact."
```

Use `patch` for fixes, `minor` for new features and `major` for breaking changes. After the pull
request merges, the release workflow turns the pending files into the next version and changelog
entry on `release/next`. See [Releases](https://quality.santi020k.com/releases/).
