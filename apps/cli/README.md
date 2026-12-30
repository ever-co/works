# Ever Works CLI

The command-line interface for Ever Works - Open Work Builder Platform.

## Installation

```bash
npm install -g ever-works-cli
```

Requires Node.js 20 or later. The package installs one program under two names, `works` and `ever-works`. This page writes the short form. `ever works ...` does the same with an [Ever CLI](https://github.com/ever-co/cli) that forwards to product command lines (`ever-cli` 0.0.13 on npm does not yet).

## Usage

```bash
works --help
works auth login --api-url https://api.ever.works
```

Every command and group accepts `--help`, for example `works fleet commands run --help`.

## Commands

- `works auth` - Sign in (browser, pasted token or Ever ID code), check the session, sign out
- `works org` - List your organizations and choose the one you work in
- `works work` - Create, generate, update, deploy and delete works; submit and remove items; register a repository
- `works plugins` - Browse, enable and configure plugins
- `works kb` - List, read, write, upload and lock Knowledge Base documents of a work
- `works fleet` - Your computers: sessions, commands, checkouts, logs, services, Docker, ports, schedules, virtual and cloud computers, usage, Actions runners
- `works completion <bash|zsh|fish>` - Print a shell completion script

Documentation: [docs.ever.works/cli](https://docs.ever.works/cli/)

Website: [ever.works](https://ever.works)
